// Metadatos OAuth del recurso MCP (RFC 9728). vercel.json lo publica en
// /.well-known/oauth-protected-resource y /.well-known/oauth-protected-resource/api/mcp
import { configError, protectedResourceMetadata } from "../server/mcp/http.js";

function handle(request) {
  try {
    return protectedResourceMetadata(request);
  } catch (err) {
    return configError(err);
  }
}

export const GET = handle;
export const OPTIONS = handle;
