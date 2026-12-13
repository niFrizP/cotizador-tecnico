/* Autenticación del servidor MCP.
   Los clientes (Claude, ChatGPT…) obtienen un token con el servidor OAuth 2.1
   de Supabase Auth. Ese token es un JWT normal de Supabase del usuario, así que
   se usa tal cual contra la base de datos y las políticas RLS por negocio
   siguen decidiendo qué puede leer o escribir. */

import { createClient } from "@supabase/supabase-js";

export function supabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Faltan SUPABASE_URL / SUPABASE_ANON_KEY (o sus versiones VITE_) en el entorno.");
  }
  return { url: url.replace(/\/+$/, ""), anonKey };
}

/** Cliente de Supabase que actúa como el usuario dueño del token. */
export function userClient(token) {
  const { url, anonKey } = supabaseEnv();
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** URL del servidor de autorización (Supabase Auth) para los metadatos OAuth. */
export function authorizationServerUrl() {
  return `${supabaseEnv().url}/auth/v1`;
}

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1];
    return JSON.parse(Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  } catch {
    return {};
  }
}

export function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Valida el token con Supabase Auth (también detecta sesiones cerradas o usuarios borrados).
 * @returns {Promise<null | { supabase, user, authInfo }>}
 */
export async function verifyAccessToken(token) {
  if (!token) return null;
  const supabase = userClient(token);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;

  const claims = decodeJwtPayload(token);
  return {
    supabase,
    user: data.user,
    authInfo: {
      token,
      clientId: claims.client_id || "",
      scopes: typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : [],
      expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
      extra: { userId: data.user.id, email: data.user.email },
    },
  };
}
