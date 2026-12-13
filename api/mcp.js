// Endpoint MCP: https://<tu-dominio>/api/mcp
// El servidor se carga bajo demanda: si algo falla al cargarlo o al responder,
// se devuelve un JSON con el motivo (y queda en los logs de Vercel) en vez de
// la página genérica FUNCTION_INVOCATION_FAILED.
import { configError } from "../server/mcp/http.js";

export const maxDuration = 30;

async function handle(request) {
  try {
    const { handleMcpRequest } = await import("../server/mcp/handler.js");
    return await handleMcpRequest(request);
  } catch (err) {
    return configError(err);
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
export const OPTIONS = handle;
