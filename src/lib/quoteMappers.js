/* Conversión entre filas de Supabase y objetos de la app.
   Sin dependencias del navegador: lo usan la app (src/lib/supabase.js) y el servidor MCP (api/). */

export const DEFAULT_ISSUER = {
  name: '',
  title: '',
  email: '',
  phone: '',
  website: '',
  bank: '',
  accountName: '',
  accountNumber: '',
  accountType: '',
  logoDataUrl: null,
}

export function pickNumber(row, keys) {
  for (const key of keys) {
    const value = row?.[key]
    if (value != null) return Number(value) || 0
  }
  return null
}

export function getQuoteSummary(row) {
  const sub = pickNumber(row, ['subtotal', 'sub_total', 'items_subtotal'])
  const shp = pickNumber(row, ['shipping_total', 'shipping', 'shipping_cost'])
  const total = pickNumber(row, ['total', 'grand_total', 'total_amount'])

  if (sub == null && shp == null && total == null) return null

  return {
    sub: sub ?? Math.max((total ?? 0) - (shp ?? 0), 0),
    shp: shp ?? 0,
    total: total ?? (sub ?? 0) + (shp ?? 0),
  }
}

export function summarizeNestedItems(items = []) {
  const sub = items.reduce(
    (sum, item) => sum + (Number(item.subtotal) || (Number(item.qty) || 0) * (Number(item.unit_price) || 0)),
    0,
  )
  const shp = items.reduce((sum, item) => sum + (Number(item.shipping) || 0), 0)

  return { sub, shp, total: sub + shp }
}

export function mapIssuer(row) {
  if (!row) return { ...DEFAULT_ISSUER }

  return {
    name: row.name ?? '',
    title: row.title ?? '',
    email: row.email ?? '',
    phone: row.phone ?? '',
    website: row.website ?? '',
    bank: row.bank ?? '',
    accountName: row.account_name ?? '',
    accountNumber: row.account_number ?? '',
    accountType: row.account_type ?? '',
    logoDataUrl: row.logo_data_url ?? null,
  }
}

export function issuerToDb(issuer) {
  return {
    name: issuer.name ?? '',
    title: issuer.title ?? '',
    email: issuer.email ?? '',
    phone: issuer.phone ?? '',
    website: issuer.website ?? '',
    bank: issuer.bank ?? '',
    account_name: issuer.accountName ?? '',
    account_number: issuer.accountNumber ?? '',
    account_type: issuer.accountType ?? '',
    logo_data_url: issuer.logoDataUrl ?? null,
  }
}

export function dbToQuote(row, items = []) {
  return {
    id: row.id,
    orgId: row.org_id ?? null,
    userId: row.user_id ?? null,
    number: row.number,
    status: row.status,
    currency: row.currency,
    issueDate: row.issue_date,
    validUntil: row.valid_until,
    notes: row.notes ?? '',
    issuer: row.issuer_snapshot ?? {},
    client: {
      name: row.client_name ?? '',
      contact: row.client_contact ?? '',
      rut: row.client_rut ?? '',
      phone: row.client_phone ?? '',
      website: row.client_website ?? '',
    },
    equipment: {
      enabled: row.equipment_enabled ?? false,
      brand: row.equipment_brand ?? '',
      model: row.equipment_model ?? '',
      serial: row.equipment_serial ?? '',
      year: row.equipment_year ?? '',
      extra: row.equipment_extra ?? '',
    },
    items: items.map(dbToItem),
    summary: getQuoteSummary(row),
  }
}

export function dbToItem(row) {
  return {
    id: row.id,
    description: row.description ?? '',
    link: row.link ?? '',
    qty: row.qty ?? 1,
    unitPrice: row.unit_price ?? '',
    shipping: row.shipping ?? '',
  }
}

export function quoteToDb(q) {
  return {
    ...(q.userId ? { user_id: q.userId } : {}),
    ...(q.orgId ? { org_id: q.orgId } : {}),
    status: q.status,
    currency: q.currency,
    issue_date: q.issueDate,
    valid_until: q.validUntil,
    notes: q.notes ?? '',
    issuer_snapshot: q.issuer ?? {},
    client_name: q.client?.name ?? '',
    client_contact: q.client?.contact ?? '',
    client_rut: q.client?.rut ?? '',
    client_phone: q.client?.phone ?? '',
    client_website: q.client?.website ?? '',
    equipment_enabled: q.equipment?.enabled ?? false,
    equipment_brand: q.equipment?.brand ?? '',
    equipment_model: q.equipment?.model ?? '',
    equipment_serial: q.equipment?.serial ?? '',
    equipment_year: q.equipment?.year ?? '',
    equipment_extra: q.equipment?.extra ?? '',
  }
}

export function itemToDb(item, quoteId, index) {
  return {
    quote_id: quoteId,
    sort_order: index,
    description: item.description ?? '',
    link: item.link ?? '',
    qty: parseFloat(item.qty) || 1,
    unit_price: parseFloat(item.unitPrice) || 0,
    shipping: parseFloat(item.shipping) || 0,
  }
}

export const TAX_MODES = ['iva', 'exenta', 'honorarios']

export function mapOrganization(row, role) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name ?? '',
    taxMode: row.tax_mode ?? 'iva',
    quotePrefix: row.quote_prefix ?? '',
    nextQuoteNumber: row.next_quote_number ?? 1,
    role: role ?? null,
  }
}

export function mapClient(client) {
  return {
    id: client.id,
    orgId: client.org_id ?? null,
    userId: client.user_id ?? null,
    name: client.name ?? '',
    contact: client.contact ?? '',
    rut: client.rut ?? '',
    website: client.website ?? '',
    client_phone: client.client_phone ?? client.phone ?? '',
  }
}

export function clientToDb(client) {
  return {
    name: client.name ?? '',
    contact: client.contact ?? '',
    rut: client.rut ?? '',
    website: client.website ?? '',
    client_phone: client.client_phone ?? client.phone ?? '',
  }
}

// En ILIKE, % y _ son comodines: se escapan para comparar el nombre literal.
export function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`)
}
