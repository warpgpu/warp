// The Warp MCP tools over Streamable HTTP, for remote agents. Stateless: every
// POST gets a fresh server and transport. The caller's Authorization header
// (Bearer warp_...) is passed through to the REST API, so tools act as that
// key's wallet and nothing more.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { config } from "@/lib/config";
import { warpClient, warpMcpServer } from "@/mcp/tools";

export const dynamic = "force-dynamic";

const rpcError = (status: number, message: string) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), {
    status,
    headers: { "content-type": "application/json" },
  });

export async function POST(req: Request): Promise<Response> {
  const auth = req.headers.get("authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!key.startsWith("warp_")) return rpcError(401, "Send Authorization: Bearer warp_... with an API key from your Warp account page.");
  // Tools call the REST API of this same app. WARP_INTERNAL_URL skips the public proxy when set.
  const base = process.env.WARP_INTERNAL_URL || config.siteUrl;
  const server = warpMcpServer(warpClient(base, key));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // JSON mode answers in full before returning, so the pair can close now.
    void server.close().catch(() => {});
  }
}

export async function GET(): Promise<Response> {
  return rpcError(405, "This MCP endpoint is stateless: send JSON-RPC with POST.");
}

export async function DELETE(): Promise<Response> {
  return rpcError(405, "This MCP endpoint is stateless: there is no session to end.");
}
