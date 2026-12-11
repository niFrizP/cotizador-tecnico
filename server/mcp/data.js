/* Acceso a datos para el MCP. Todas las funciones reciben el cliente de
   Supabase del usuario: los permisos los aplica RLS (dueño/editor escriben,
   lector solo lee, usuario desactivado no ve nada). */

import { randomUUID } from "node:crypto";
import {
  dbToQuote,
  escapeLikePattern,
  itemToDb,
  mapClient,
  mapIssuer,
  mapOrganization,
  quoteToDb,
  summarizeNestedItems,
} from "../../src/lib/quoteMappers.js";
import { calcTotals } from "../../src/utils/format.js";

export class UserFacingError extends Error {}

function fail(error, fallback) {
  if (!error) return;
  if (error.code === "PGRST202") {
    throw new UserFacingError("La base de datos no tiene las migraciones de supabase/migrations aplicadas.");
  }
  if (error.code === "42501" || /permission|permiso|row-level security/i.test(error.message || "")) {
    throw new UserFacingError("Tu usuario no tiene permiso para esta acción en este negocio (¿rol de solo lectura?).");
  }
  throw new UserFacingError(`${fallback}: ${error.message}`);
}

/* ─── Negocios ──────────────────────────────────────────────────────────── */

export async function listOrganizations(sb, userId) {
  const { data, error } = await sb
    .from("organization_members")
    .select("role, created_at, organizations(id, name, tax_mode, quote_prefix, next_quote_number)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  fail(error, "No se pudieron leer tus negocios");
  return (data ?? []).filter((r) => r.organizations).map((r) => mapOrganization(r.organizations, r.role));
}

/** Negocio a usar: el indicado, o el único que tiene el usuario. */
export async function resolveOrganization(sb, userId, orgId) {
  const orgs = await listOrganizations(sb, userId);
  if (orgs.length === 0) {
    throw new UserFacingError("Tu usuario no pertenece a ningún negocio. Créalo primero en la app.");
  }
  if (orgId) {
    const org = orgs.find((o) => o.id === orgId);
    if (!org) throw new UserFacingError("No perteneces a ese negocio. Usa listar_negocios para ver los tuyos.");
    return org;
  }
  if (orgs.length > 1) {
    const names = orgs.map((o) => `"${o.name}" (${o.id})`).join(", ");
    throw new UserFacingError(`Tienes varios negocios: ${names}. Pregunta al usuario cuál usar y pásalo en negocio_id.`);
  }
  return orgs[0];
}

export async function fetchIssuer(sb, orgId) {
  const { data, error } = await sb.from("issuer").select("*").eq("org_id", orgId).limit(1);
  fail(error, "No se pudieron leer los datos del emisor");
  return mapIssuer(data?.[0]);
}

/* ─── Clientes ──────────────────────────────────────────────────────────── */

export async function searchClients(sb, orgId, text = "", limit = 20) {
  let query = sb.from("clients").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit);
  const term = text.trim();
  if (term) {
    const like = `%${escapeLikePattern(term)}%`;
    // Coma y paréntesis rompen la sintaxis de or(): se quitan del término.
    const safe = like.replace(/[,()]/g, " ");
    query = query.or(`name.ilike.${safe},rut.ilike.${safe},contact.ilike.${safe}`);
  }
  const { data, error } = await query;
  fail(error, "No se pudieron buscar clientes");
  return (data ?? []).map(mapClient).map(({ id, name, contact, rut, website, client_phone }) => ({
    id,
    name,
    contact,
    rut,
    phone: client_phone,
    website,
  }));
}

async function upsertClient(sb, orgId, client) {
  const name = client?.name?.trim();
  if (!name) return;
  const { data: existing } = await sb
    .from("clients")
    .select("id")
    .eq("org_id", orgId)
    .ilike("name", escapeLikePattern(name))
    .limit(1);
  if (existing?.length) return;
  await sb.from("clients").insert({
    org_id: orgId,
    name,
    contact: client.contact ?? "",
    rut: client.rut ?? "",
    website: client.website ?? "",
    client_phone: client.phone ?? "",
  });
}

/* ─── Cotizaciones ──────────────────────────────────────────────────────── */

const LIST_COLUMNS =
  "id, number, status, currency, issue_date, valid_until, client_name, client_rut, quote_items(qty, unit_price, shipping, subtotal)";

export async function listQuotes(sb, orgId, { status, client, limit = 20 } = {}) {
  let query = sb.from("quotes").select(LIST_COLUMNS).eq("org_id", orgId).order("number", { ascending: false }).limit(limit);
  if (status) query = query.eq("status", status);
  if (client?.trim()) query = query.ilike("client_name", `%${escapeLikePattern(client.trim())}%`);
  const { data, error } = await query;
  fail(error, "No se pudieron listar las cotizaciones");
  return (data ?? []).map((row) => ({
    id: row.id,
    number: row.number,
    status: row.status,
    currency: row.currency,
    issueDate: row.issue_date,
    validUntil: row.valid_until,
    client: row.client_name,
    clientRut: row.client_rut,
    total: summarizeNestedItems(row.quote_items).total,
  }));
}

export async function getQuote(sb, orgId, { id, number }) {
  let query = sb.from("quotes").select("*").eq("org_id", orgId);
  query = id ? query.eq("id", id) : query.eq("number", number);
  const { data: row, error } = await query.maybeSingle();
  fail(error, "No se pudo leer la cotización");
  if (!row) throw new UserFacingError("No encontré esa cotización en este negocio.");

  const { data: items, error: itemsError } = await sb
    .from("quote_items")
    .select("*")
    .eq("quote_id", row.id)
    .order("sort_order");
  fail(itemsError, "No se pudieron leer los ítems");
  return dbToQuote(row, items ?? []);
}

/**
 * Crea una cotización con save_quote (misma transacción y numeración que la app).
 * @param {object} input  ya validado por el esquema de la herramienta
 */
export async function createQuote(sb, org, input) {
  const issuer = await fetchIssuer(sb, org.id);
  const quote = {
    id: randomUUID(),
    orgId: org.id,
    status: input.status,
    currency: input.currency,
    issueDate: input.issueDate,
    validUntil: input.validUntil,
    notes: input.notes ?? "",
    // Igual que la app: se guarda una copia del emisor al momento de cotizar.
    issuer,
    client: {
      name: input.client.name,
      contact: input.client.contact ?? "",
      rut: input.client.rut ?? "",
      phone: input.client.phone ?? "",
      website: input.client.website ?? "",
    },
    equipment: input.equipment
      ? { enabled: true, brand: "", model: "", serial: "", year: "", extra: "", ...input.equipment }
      : { enabled: false, brand: "", model: "", serial: "", year: "", extra: "" },
    items: input.items.map((item) => ({
      description: item.description,
      qty: item.qty,
      unitPrice: item.unitPrice,
      shipping: item.shipping ?? 0,
      link: item.link ?? "",
    })),
  };

  const { data, error } = await sb.rpc("save_quote", {
    p_quote: { ...quoteToDb(quote), id: quote.id },
    p_items: quote.items.map((item, index) => {
      const { quote_id: _ignored, ...row } = itemToDb(item, quote.id, index);
      return row;
    }),
  });
  fail(error, "No se pudo guardar la cotización");

  await upsertClient(sb, org.id, quote.client).catch(() => {});

  return {
    ...quote,
    id: data?.id ?? quote.id,
    number: data?.number ?? null,
    totals: calcTotals(quote.items),
  };
}

export async function updateQuoteStatus(sb, orgId, quoteId, status) {
  const { data, error } = await sb
    .from("quotes")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", quoteId)
    .eq("org_id", orgId)
    .select("id, number, status");
  fail(error, "No se pudo cambiar el estado");
  if (!data?.length) {
    throw new UserFacingError("No encontré la cotización o no tienes permiso para editarla.");
  }
  return data[0];
}
