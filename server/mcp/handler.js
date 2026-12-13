/* Servidor MCP sin estado sobre Streamable HTTP (estándar Web Request/Response).
   Cada petición se autentica, crea su propio servidor con el cliente de
   Supabase del usuario y se responde en JSON. */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { bearerToken, verifyAccessToken } from "./auth.js";
import { MCP_PATH, RESOURCE_METADATA_PATH, SERVER_TITLE, publicOrigin, withCors } from "./http.js";
import { registerTools } from "./tools.js";

export { protectedResourceMetadata } from "./http.js";

const SERVER_INFO = { name: "cotizador-tecnico", title: SERVER_TITLE, version: "1.0.0" };
const INSTRUCTIONS =
  "Servidor del Cotizador Servicio Técnico. Permite buscar clientes, listar y ver cotizaciones, " +
  "crear cotizaciones nuevas, cambiar su estado y obtener su PDF. Responde al usuario en español. " +
  "Antes de crear una cotización, confirma siempre con el usuario el estado, la fecha de emisión y la validez.";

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
