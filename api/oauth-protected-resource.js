// Metadatos OAuth del recurso MCP (RFC 9728). vercel.json lo publica en
// /.well-known/oauth-protected-resource y /.well-known/oauth-protected-resource/api/mcp
import { protectedResourceMetadata } from "../server/mcp/handler.js";

export function GET(request) {
  return protectedResourceMetadata(request);
}

export function OPTIONS(request) {
  return protectedResourceMetadata(request);
}
