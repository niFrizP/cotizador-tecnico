/* Herramientas que el servidor MCP expone a Claude, ChatGPT y otros clientes. */

import { z } from "zod";
import { SL } from "../../src/constants/ui.js";
import { calcTotals, fmtNum, quoteLabel } from "../../src/utils/format.js";
import {
  UserFacingError,
  createQuote,
  fetchIssuer,
  getQuote,
  listOrganizations,
  listQuotes,
  resolveOrganization,
  searchClients,
  updateQuoteStatus,
} from "./data.js";

const STATUS = ["draft", "sent", "accepted", "rejected"];
const STATUS_HELP = "draft = Borrador, sent = Enviada, accepted = Aceptada, rejected = Rechazada";
const CURRENCY = ["CLP", "USD", "UF"];

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Usa el formato AAAA-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Fecha inválida");

const orgIdField = z
  .string()
  .uuid()
  .optional()
  .describe("ID del negocio. Solo hace falta si el usuario tiene más de uno (ver listar_negocios).");

const quoteRef = {
  negocio_id: orgIdField,
  id: z.string().uuid().optional().describe("ID de la cotización."),
  numero: z.number().int().positive().optional().describe("Número correlativo de la cotización (sin prefijo), p. ej. 12 para COT-012."),
};

const json = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const text = (value) => ({ content: [{ type: "text", text: value }] });
const errorResult = (message) => ({ isError: true, content: [{ type: "text", text: message }] });

/** Envuelve cada herramienta para devolver errores legibles en vez de excepciones. */
function safe(fn) {
  return async (args, extra) => {
    try {
      return await fn(args, extra);
    } catch (err) {
      if (err instanceof UserFacingError) return errorResult(err.message);
      console.error("[mcp] error en herramienta", err);
      // El detalle técnico ayuda a diagnosticar; no incluye datos sensibles.
      const detail = String(err?.message || err).split("\n")[0].slice(0, 300);
      return errorResult(`Ocurrió un error inesperado en el servidor del cotizador: ${detail}`);
    }
  };
}

function refOrThrow({ id, numero }) {
  if (!id && !numero) throw new UserFacingError("Indica el id o el número de la cotización.");
  return { id, number: numero };
}

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {{ supabase: any, userId: string, appUrl: string }} ctx
 */
export function registerTools(server, { supabase: sb, userId, appUrl }) {
  const label = (org, number) => quoteLabel(number, org.quotePrefix) || "(sin número)";

  server.registerTool(
    "listar_negocios",
    {
      title: "Listar negocios",
      description: "Lista los negocios (emisores de cotizaciones) a los que pertenece el usuario y su rol en cada uno.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async () => {
      const orgs = await listOrganizations(sb, userId);
      return json(
        orgs.map((o) => ({
          id: o.id,
          nombre: o.name,
          rol: o.role,
          prefijo: o.quotePrefix || null,
          impuesto: o.taxMode,
          puede_crear: o.role === "owner" || o.role === "editor",
        })),
      );
    }),
  );

  server.registerTool(
    "buscar_clientes",
    {
      title: "Buscar clientes",
      description: "Busca en la agenda de clientes del negocio por nombre, RUT o contacto. Úsala antes de crear una cotización para reutilizar los datos del cliente.",
      inputSchema: {
        negocio_id: orgIdField,
        texto: z.string().max(100).optional().describe("Parte del nombre, RUT o contacto. Vacío = últimos clientes."),
        limite: z.number().int().min(1).max(50).optional().describe("Máximo de resultados (por defecto 20)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async ({ negocio_id, texto, limite }) => {
      const org = await resolveOrganization(sb, userId, negocio_id);
      const found = await searchClients(sb, org.id, texto ?? "", limite ?? 20);
      return json(found.map((c) => ({ id: c.id, nombre: c.name, contacto: c.contact, rut: c.rut, telefono: c.phone, web: c.website })));
    }),
  );

  server.registerTool(
    "listar_cotizaciones",
    {
      title: "Listar cotizaciones",
      description: `Lista las cotizaciones del negocio, de la más nueva a la más antigua. Estados: ${STATUS_HELP}.`,
      inputSchema: {
        negocio_id: orgIdField,
        estado: z.enum(STATUS).optional().describe("Filtrar por estado."),
        cliente: z.string().max(100).optional().describe("Filtrar por parte del nombre del cliente."),
        limite: z.number().int().min(1).max(50).optional().describe("Máximo de resultados (por defecto 20)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async ({ negocio_id, estado, cliente, limite }) => {
      const org = await resolveOrganization(sb, userId, negocio_id);
      const rows = await listQuotes(sb, org.id, { status: estado, client: cliente, limit: limite ?? 20 });
      return json(
        rows.map((r) => ({
          id: r.id,
          numero: label(org, r.number),
          estado: SL[r.status] ?? r.status,
          cliente: r.client,
          emision: r.issueDate,
          valida_hasta: r.validUntil,
          total: fmtNum(r.total, r.currency),
        })),
      );
    }),
  );

  server.registerTool(
    "ver_cotizacion",
    {
      title: "Ver cotización",
      description: "Muestra el detalle completo de una cotización: cliente, equipo, ítems, totales y notas.",
      inputSchema: quoteRef,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async (args) => {
      const org = await resolveOrganization(sb, userId, args.negocio_id);
      const q = await getQuote(sb, org.id, refOrThrow(args));
      const t = calcTotals(q.items);
      return json({
        id: q.id,
        numero: label(org, q.number),
        estado: SL[q.status] ?? q.status,
        moneda: q.currency,
        emision: q.issueDate,
        valida_hasta: q.validUntil,
        cliente: {
          nombre: q.client.name,
          contacto: q.client.contact,
          rut: q.client.rut,
          telefono: q.client.phone,
          web: q.client.website,
        },
        equipo: q.equipment.enabled
          ? {
              marca: q.equipment.brand,
              modelo: q.equipment.model,
              serie: q.equipment.serial,
              anio: q.equipment.year,
              observaciones: q.equipment.extra,
            }
          : null,
        items: q.items.map((i) => ({
          descripcion: i.description,
          cantidad: Number(i.qty),
          precio_unitario: Number(i.unitPrice),
          envio: Number(i.shipping) || 0,
          link: i.link || undefined,
        })),
        subtotal: fmtNum(t.sub, q.currency),
        envio: fmtNum(t.shp, q.currency),
        total: fmtNum(t.total, q.currency),
        notas: q.notes,
      });
    }),
  );

  server.registerTool(
    "crear_cotizacion",
    {
      title: "Crear cotización",
      description: [
        "Crea y guarda una cotización nueva en el negocio; el número se asigna automáticamente.",
        "ANTES de llamarla, pregunta al usuario y confirma explícitamente:",
        `(1) el estado (${STATUS_HELP});`,
        "(2) la fecha de emisión;",
        "(3) hasta cuándo es válida.",
        "No elijas estos tres datos por tu cuenta ni asumas valores por defecto.",
        "Tampoco inventes precios: si faltan, pregúntalos.",
        "Muestra un resumen (cliente, ítems, total) y espera la confirmación antes de crearla.",
        "Usa buscar_clientes para completar los datos de un cliente existente.",
        "Elegir el estado no le envía nada al cliente: solo es la etiqueta de la cotización.",
      ].join(" "),
      inputSchema: {
        negocio_id: orgIdField,
        estado: z.enum(STATUS).describe(`Estado confirmado por el usuario: ${STATUS_HELP}.`),
        fecha_emision: date.describe("Fecha de emisión confirmada por el usuario (AAAA-MM-DD)."),
        valida_hasta: date.describe("Fecha de vencimiento confirmada por el usuario (AAAA-MM-DD)."),
        moneda: z.enum(CURRENCY).optional().describe("CLP (por defecto), USD o UF."),
        cliente: z.object({
          nombre: z.string().min(1).max(200),
          contacto: z.string().max(200).optional(),
          rut: z.string().max(20).optional(),
          telefono: z.string().max(50).optional(),
          web: z.string().max(200).optional(),
        }),
        equipo: z
          .object({
            marca: z.string().max(100).optional(),
            modelo: z.string().max(100).optional(),
            serie: z.string().max(100).optional(),
            anio: z.string().max(10).optional(),
            observaciones: z.string().max(300).optional(),
          })
          .optional()
          .describe("Datos del equipo a reparar o mantener, si aplica."),
        items: z
          .array(
            z.object({
              descripcion: z.string().min(1).max(500),
              cantidad: z.number().positive(),
              precio_unitario: z.number().min(0).describe("Precio por unidad en la moneda de la cotización."),
              envio: z.number().min(0).optional().describe("Costo de envío de este ítem, si aplica."),
              link: z.string().url().optional(),
            }),
          )
          .min(1)
          .max(100),
        notas: z.string().max(4000).optional().describe("Notas y condiciones (garantía, plazos, forma de pago…)."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    safe(async (args) => {
      if (args.valida_hasta < args.fecha_emision) {
        throw new UserFacingError("La fecha de validez no puede ser anterior a la fecha de emisión.");
      }
      const org = await resolveOrganization(sb, userId, args.negocio_id);
      const currency = args.moneda ?? "CLP";
      const saved = await createQuote(sb, org, {
        status: args.estado,
        issueDate: args.fecha_emision,
        validUntil: args.valida_hasta,
        currency,
        notes: args.notas,
        client: {
          name: args.cliente.nombre,
          contact: args.cliente.contacto,
          rut: args.cliente.rut,
          phone: args.cliente.telefono,
          website: args.cliente.web,
        },
        equipment: args.equipo && {
          brand: args.equipo.marca ?? "",
          model: args.equipo.modelo ?? "",
          serial: args.equipo.serie ?? "",
          year: args.equipo.anio ?? "",
          extra: args.equipo.observaciones ?? "",
        },
        items: args.items.map((i) => ({
          description: i.descripcion,
          qty: i.cantidad,
          unitPrice: i.precio_unitario,
          shipping: i.envio,
          link: i.link,
        })),
      });
      return json({
        mensaje: `Cotización ${label(org, saved.number)} creada como ${SL[saved.status]}.`,
        id: saved.id,
        numero: label(org, saved.number),
        negocio: org.name,
        estado: SL[saved.status],
        cliente: saved.client.name,
        emision: saved.issueDate,
        valida_hasta: saved.validUntil,
        total: fmtNum(saved.totals.total, currency),
        ver_en_la_app: appUrl,
      });
    }),
  );

  server.registerTool(
    "cambiar_estado",
    {
      title: "Cambiar estado de una cotización",
      description: `Cambia el estado de una cotización existente (${STATUS_HELP}). Confirma con el usuario antes de hacerlo. No envía nada al cliente.`,
      inputSchema: { ...quoteRef, estado: z.enum(STATUS).describe("Nuevo estado.") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    safe(async (args) => {
      const org = await resolveOrganization(sb, userId, args.negocio_id);
      const ref = refOrThrow(args);
      const id = ref.id ?? (await getQuote(sb, org.id, ref)).id;
      const row = await updateQuoteStatus(sb, org.id, id, args.estado);
      return text(`Cotización ${label(org, row.number)} ahora está ${SL[row.status]}.`);
    }),
  );

  server.registerTool(
    "obtener_pdf",
    {
      title: "Obtener PDF de una cotización",
      description: "Genera el PDF de una cotización con el mismo diseño de la app y lo devuelve como archivo adjunto.",
      inputSchema: quoteRef,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async (args) => {
      const org = await resolveOrganization(sb, userId, args.negocio_id);
      const q = await getQuote(sb, org.id, refOrThrow(args));
      // Como en la app: datos del emisor guardados en la cotización sobre los actuales.
      const current = await fetchIssuer(sb, org.id);
      const issuer = { ...current, ...q.issuer, quotePrefix: org.quotePrefix };
      // pdfmake se carga solo aquí: si fallara, el resto de las herramientas sigue funcionando.
      const { renderQuotePdf } = await import("./pdf.js");
      const { buffer, filename } = await renderQuotePdf(q, issuer);
      return {
        content: [
          { type: "text", text: `PDF de la cotización ${label(org, q.number)}: ${filename}` },
          {
            type: "resource",
            resource: {
              uri: `cotizacion://${q.id}/${encodeURIComponent(filename)}`,
              mimeType: "application/pdf",
              blob: Buffer.from(buffer).toString("base64"),
            },
          },
        ],
      };
    }),
  );
}
