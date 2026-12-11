import { createClient } from '@supabase/supabase-js'
import { addDays, today } from '../utils/format'
import {
  DEFAULT_ISSUER,
  clientToDb,
  dbToQuote,
  escapeLikePattern,
  issuerToDb,
  itemToDb,
  mapClient,
  mapIssuer,
  mapOrganization,
  quoteToDb,
  summarizeNestedItems,
} from './quoteMappers'

export { TAX_MODES, dbToItem, dbToQuote, itemToDb, quoteToDb } from './quoteMappers'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = createClient(supabaseUrl, supabaseKey)

function getAuthRedirectUrl() {
  const configuredRedirect = import.meta.env.VITE_AUTH_REDIRECT_URL?.trim()
  if (configuredRedirect) return configuredRedirect

  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin
  }

  return undefined
}

function normalizeAuthEmailError(error, actionLabel) {
  const message = error?.message ?? 'Error desconocido'
  const isRateLimit = error?.status === 429 || message.includes('over_email_send_rate_limit') || message.includes('email rate limit exceeded')

  if (isRateLimit) {
    return new Error(`Límite de correos alcanzado para ${actionLabel}. Espera unos minutos e inténtalo nuevamente.`)
  }

  return new Error(`No se pudo ${actionLabel}: ${message}`)
}

function createEphemeralAuthClient() {
  return createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `cotizador-admin-create-user-${crypto.randomUUID()}`,
    },
  })
}

function mapProfile(row) {
  if (!row) return null

  return {
    id: row.id,
    email: row.email ?? '',
    fullName: row.full_name ?? '',
    role: row.role,
    isActive: row.is_active ?? true,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? null,
  }
}

async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser()
  if (error) throw error
  return data.user
}

async function getCurrentUserId() {
  const user = await getCurrentUser()
  return user?.id ?? null
}

export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data
}

export async function resendSignupVerification(email) {
  const redirectTo = getAuthRedirectUrl()
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  })

  if (error) throw normalizeAuthEmailError(error, 'reenviar la verificación')

  return { ok: true }
}

export async function sendPasswordRecovery(email) {
  const redirectTo = getAuthRedirectUrl()
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    ...(redirectTo ? { redirectTo } : {}),
  })

  if (error) throw normalizeAuthEmailError(error, 'enviar el correo de recuperación')

  return { ok: true }
}

export async function sendMagicLink(email, redirectTo = getAuthRedirectUrl()) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: false,
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  })

  if (error) throw normalizeAuthEmailError(error, 'enviar el magic link')

  return { ok: true }
}

export async function updatePassword(newPassword) {
  const { error } = await supabase.auth.updateUser({ password: newPassword })
  if (error) throw error
  return { ok: true }
}

export async function signOut() {
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  return data.session ?? null
}

export function onAuthStateChange(callback) {
  return supabase.auth.onAuthStateChange((event, session) => callback(event, session ?? null))
}

export async function fetchMyProfile() {
  const user = await getCurrentUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle()

  if (error) throw error
  return mapProfile(data)
}

export async function fetchProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []).map(mapProfile)
}

export async function updateProfile(id, updates) {
  const payload = {}

  if (Object.prototype.hasOwnProperty.call(updates, 'fullName')) payload.full_name = updates.fullName ?? ''
  if (Object.prototype.hasOwnProperty.call(updates, 'role')) payload.role = updates.role
  if (Object.prototype.hasOwnProperty.call(updates, 'isActive')) payload.is_active = Boolean(updates.isActive)

  const { data, error } = await supabase
    .from('profiles')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single()

  if (error) throw error
  return mapProfile(data)
}

export async function createManagedUser({ email, password, fullName, role }) {
  const redirectTo = getAuthRedirectUrl()
  const ephemeralClient = createEphemeralAuthClient()
  const { data: signUpData, error: signUpError } = await ephemeralClient.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName ?? '',
      },
      ...(redirectTo ? { emailRedirectTo: redirectTo } : {}),
    },
  })

  await ephemeralClient.auth.signOut().catch(() => { })

  if (signUpError) throw signUpError

  const createdUser = signUpData.user
  if (!createdUser?.id) {
    throw new Error('No se pudo crear el usuario en Auth. Revisa la configuración de registro por email en Supabase.')
  }

  const adminId = await getCurrentUserId()
  const { data, error } = await supabase
    .from('profiles')
    .insert({
      id: createdUser.id,
      email,
      full_name: fullName ?? '',
      role,
      is_active: true,
      created_by: adminId,
    })
    .select('*')
    .single()

  if (error) {
    throw new Error(`El usuario de Auth fue creado, pero falló la creación del perfil: ${error.message}`)
  }

  return mapProfile(data)
}

/* ─── Negocios ("Mi negocio") ─────────────────────────────────────────── */

/** Negocios a los que pertenece el usuario actual, con su rol en cada uno. */
export async function fetchMyOrganizations() {
  const userId = await getCurrentUserId()
  if (!userId) return []

  const { data, error } = await supabase
    .from('organization_members')
    .select('role, created_at, organizations(id, name, tax_mode, quote_prefix, next_quote_number)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })

  if (error) throw error
  return (data ?? [])
    .filter((row) => row.organizations)
    .map((row) => mapOrganization(row.organizations, row.role))
}

export async function createOrganization({ name, taxMode = 'iva' }) {
  const { data, error } = await supabase.rpc('create_organization', {
    p_name: name,
    p_tax_mode: taxMode,
  })
  if (error) throw error
  return data
}

export async function updateOrganization(orgId, { name, taxMode, quotePrefix }) {
  const payload = {}
  if (name !== undefined) payload.name = name.trim()
  if (taxMode !== undefined) payload.tax_mode = taxMode
  if (quotePrefix !== undefined) payload.quote_prefix = quotePrefix.trim().toUpperCase()

  const { data, error } = await supabase
    .from('organizations')
    .update(payload)
    .eq('id', orgId)
    .select('id, name, tax_mode, quote_prefix, next_quote_number')
    .single()

  if (error) throw error
  return mapOrganization(data)
}

function requireOrg(orgId) {
  if (!orgId) throw new Error('No hay un negocio seleccionado.')
}

/* ─── Emisor (uno por negocio) ──────────────────────────────────────────── */

export async function fetchIssuer(orgId) {
  requireOrg(orgId)
  const { data, error } = await supabase
    .from('issuer')
    .select('*')
    .eq('org_id', orgId)
    .limit(1)

  if (error) throw error
  return mapIssuer(data?.[0])
}

export async function saveIssuer(orgId, issuer) {
  requireOrg(orgId)

  const { data: existing, error: findError } = await supabase
    .from('issuer')
    .select('id')
    .eq('org_id', orgId)
    .limit(1)

  if (findError) throw findError

  const row = issuerToDb(issuer)
  const { error } = existing?.length
    ? await supabase.from('issuer').update(row).eq('id', existing[0].id)
    : await supabase.from('issuer').insert({ ...row, org_id: orgId })

  if (error) throw error
}

/* ─── Clientes (agenda del negocio) ─────────────────────────────────────── */


export async function fetchClients(orgId) {
  requireOrg(orgId)
  const { data, error } = await supabase
    .from('clients')
    .select('*')
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return (data ?? []).map(mapClient)
}

/** Agrega el cliente a la agenda si no existe uno con el mismo nombre. */
export async function upsertClient(orgId, client) {
  requireOrg(orgId)

  const { data: existing, error: existingError } = await supabase
    .from('clients')
    .select('id')
    .eq('org_id', orgId)
    .ilike('name', escapeLikePattern(client.name ?? ''))
    .order('created_at', { ascending: false })
    .limit(1)

  if (existingError) throw existingError
  if (existing?.length > 0) return existing[0].id

  const { data, error } = await supabase
    .from('clients')
    .insert({ ...clientToDb(client), org_id: orgId })
    .select('id')
    .single()

  if (error) throw error
  return data.id
}

export async function saveClient(orgId, client) {
  if (client.id) {
    const { error } = await supabase
      .from('clients')
      .update(clientToDb(client))
      .eq('id', client.id)

    if (error) throw error
    return client.id
  }

  requireOrg(orgId)
  const { data, error } = await supabase
    .from('clients')
    .insert({ ...clientToDb(client), org_id: orgId })
    .select('id')
    .single()

  if (error) throw error
  return data.id
}

export async function deleteClient(id) {
  const { error } = await supabase
    .from('clients')
    .delete()
    .eq('id', id)

  if (error) throw error
}

/* ─── Cotizaciones ──────────────────────────────────────────────────────── */

// El listado no trae issuer_snapshot: incluye el logo en base64 de cada
// cotización y hacía que la lista pesara megas. El detalle sí lo trae (fetchQuote).
const QUOTE_LIST_COLUMNS = [
  'id', 'org_id', 'user_id', 'number', 'status', 'currency', 'issue_date', 'valid_until', 'notes',
  'client_name', 'client_contact', 'client_rut', 'client_phone', 'client_website',
  'equipment_enabled', 'equipment_brand', 'equipment_model', 'equipment_serial', 'equipment_year', 'equipment_extra',
].join(', ')

export async function fetchQuotes(orgId) {
  requireOrg(orgId)
  const { data, error } = await supabase
    .from('quotes')
    .select(`${QUOTE_LIST_COLUMNS}, quote_items(subtotal, qty, unit_price, shipping)`)
    .eq('org_id', orgId)
    .order('number', { ascending: false })

  if (error) throw error

  return (data ?? []).map((row) => {
    const quote = dbToQuote(row, [])
    quote.summary = summarizeNestedItems(row.quote_items)
    return quote
  })
}

export async function fetchQuote(id) {
  const [quoteRes, itemsRes] = await Promise.all([
    supabase.from('quotes').select('*').eq('id', id).single(),
    supabase.from('quote_items').select('*').eq('quote_id', id).order('sort_order'),
  ])

  if (quoteRes.error) throw quoteRes.error
  if (itemsRes.error) throw itemsRes.error

  return dbToQuote(quoteRes.data, itemsRes.data)
}

// Guarda cotización + ítems en UNA transacción (función SQL save_quote).
// El número se asigna en el servidor, por negocio, solo al crear.
export async function saveQuote(q) {
  requireOrg(q.orgId)

  const { data, error } = await supabase.rpc('save_quote', {
    p_quote: { ...quoteToDb(q), id: q.id },
    p_items: (q.items ?? []).map((item, index) => {
      const { quote_id: _ignored, ...row } = itemToDb(item, q.id, index)
      return row
    }),
  })

  if (error) {
    if (error.code === 'PGRST202') {
      throw new Error('Falta ejecutar las migraciones de supabase/migrations en la base de datos.')
    }
    throw error
  }

  if (q.client?.name?.trim()) {
    await upsertClient(data?.org_id ?? q.orgId, q.client).catch(() => { })
  }

  return {
    ...q,
    id: data?.id ?? q.id,
    number: data?.number ?? q.number,
    userId: data?.user_id ?? q.userId,
    orgId: data?.org_id ?? q.orgId,
  }
}

export async function deleteQuote(id) {
  const { error } = await supabase
    .from('quotes')
    .delete()
    .eq('id', id)

  if (error) throw error
}

export async function duplicateQuote(q) {
  const newQuote = {
    ...q,
    id: crypto.randomUUID(),
    number: null,
    userId: null,
    status: 'draft',
    issueDate: today(),
    validUntil: addDays(today(), 30),
    items: q.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
  }

  return saveQuote(newQuote)
}

/* ─── Autorización OAuth (conectar Claude, ChatGPT u otros clientes MCP) ─── */

export async function getOAuthAuthorization(authorizationId) {
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
  if (error) throw error
  return data
}

export async function approveOAuthAuthorization(authorizationId) {
  const { data, error } = await supabase.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
  if (error) throw error
  return data
}

export async function denyOAuthAuthorization(authorizationId) {
  const { data, error } = await supabase.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
  if (error) throw error
  return data
}
