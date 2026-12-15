// Warp MCP server over stdio. Run: WARP_API_KEY=warp_... npx tsx mcp/server.ts
// Env: WARP_URL (default http://localhost:3210), WARP_API_KEY (from your account page).
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { warpClient, warpMcpServer } from "./tools";

const url = process.env.WARP_URL ?? "http://localhost:3210";
const key = process.env.WARP_API_KEY;
if (!key) console.error("warp-mcp: WARP_API_KEY is not set. Only the free public tools (list_gpus, estimate_job) will work.");

const server = warpMcpServer(warpClient(url, key));
await server.connect(new StdioServerTransport());
console.error(`warp-mcp: ready, talking to ${url}`);
