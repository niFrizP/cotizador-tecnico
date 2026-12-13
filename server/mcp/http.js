/* Utilidades HTTP livianas (sin el SDK de MCP ni pdfmake), para que la ruta de
   metadatos OAuth cargue rápido y no falle si falla algo más pesado. */

import { authorizationServerUrl } from "./auth.js";

export const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";
export const SERVER_TITLE = "Cotizador Servicio Técnico";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

export function withCors(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function publicOrigin(request) {
  const configured = process.env.MCP_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") || url.host;
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

/** RFC 9728: dónde está el servidor de autorización para este recurso. */
export function protectedResourceMetadata(request) {
  const origin = publicOrigin(request);
  let authServer;
  try {
    authServer = authorizationServerUrl();
  } catch (err) {
    return configError(err);
  }
  return withCors(
    Response.json(
      {
        resource: `${origin}${MCP_PATH}`,
        authorization_servers: [authServer],
        bearer_methods_supported: ["header"],
        resource_name: SERVER_TITLE,
        resource_documentation: origin,
      },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    ),
  );
}


/** Error de configuración legible (p. ej. faltan variables de entorno en Vercel). */
export function configError(err) {
  console.error("[mcp] error de configuración", err);
  return withCors(
    Response.json(
      { error: "server_error", error_description: err?.message || "Error de configuración del servidor" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    ),
  );
}
