/* Servidor MCP sin estado sobre Streamable HTTP (estándar Web Request/Response).
   Cada petición se autentica, crea su propio servidor con el cliente de
   Supabase del usuario y se responde en JSON. */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authorizationServerUrl, bearerToken, verifyAccessToken } from "./auth.js";
import { registerTools } from "./tools.js";

export const MCP_PATH = "/api/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

const SERVER_INFO = { name: "cotizador-tecnico", title: "Cotizador Servicio Técnico", version: "1.0.0" };
const INSTRUCTIONS =
  "Servidor del Cotizador Servicio Técnico. Permite buscar clientes, listar y ver cotizaciones, " +
  "crear cotizaciones nuevas, cambiar su estado y obtener su PDF. Responde al usuario en español. " +
  "Antes de crear una cotización, confirma siempre con el usuario el estado, la fecha de emisión y la validez.";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, WWW-Authenticate",
};

function withCors(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(CORS)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function publicOrigin(request) {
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
  return withCors(
    Response.json(
      {
        resource: `${origin}${MCP_PATH}`,
        authorization_servers: [authorizationServerUrl()],
        bearer_methods_supported: ["header"],
        resource_name: SERVER_INFO.title,
        resource_documentation: origin,
      },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    ),
  );
}

function unauthorized(request, description = "Se requiere iniciar sesión") {
  const metadataUrl = `${publicOrigin(request)}${RESOURCE_METADATA_PATH}`;
  return withCors(
    Response.json(
      { error: "invalid_token", error_description: description },
      {
        status: 401,
        headers: {
          "WWW-Authenticate": `Bearer error="invalid_token", error_description="${description}", resource_metadata="${metadataUrl}"`,
        },
      },
    ),
  );
}

export async function handleMcpRequest(request) {
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));

  // Sin sesiones: GET (stream SSE) y DELETE no aplican.
  if (request.method !== "POST") {
    return withCors(
      Response.json(
        { jsonrpc: "2.0", error: { code: -32000, message: "Método no permitido: este servidor no usa sesiones." }, id: null },
        { status: 405, headers: { Allow: "POST, OPTIONS" } },
      ),
    );
  }

  const token = bearerToken(request);
  if (!token) return unauthorized(request);

  let auth;
  try {
    auth = await verifyAccessToken(token);
  } catch (err) {
    console.error("[mcp] no se pudo validar el token", err);
    return withCors(Response.json({ error: "server_error" }, { status: 500 }));
  }
  if (!auth) return unauthorized(request, "Token inválido o vencido");

  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  registerTools(server, { supabase: auth.supabase, userId: auth.user.id, appUrl: publicOrigin(request) });

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, { authInfo: auth.authInfo });
    return withCors(response);
  } finally {
    // La respuesta JSON ya está armada; se liberan recursos de esta petición.
    queueMicrotask(() => server.close().catch(() => {}));
  }
}
