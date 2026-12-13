// Endpoint MCP: https://<tu-dominio>/api/mcp
import { handleMcpRequest } from "../server/mcp/handler.js";

export const maxDuration = 30;

export const GET = handleMcpRequest;
export const POST = handleMcpRequest;
export const DELETE = handleMcpRequest;
export const OPTIONS = handleMcpRequest;
