import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { warpClient, warpMcpServer, type WarpClient } from "@/mcp/tools";

const TOOLS = ["list_gpus", "estimate_job", "get_account", "rent_gpu", "check_machine", "stop_machine", "place_limit_order", "list_orders", "cancel_order", "extend_limit"];

function fakeClient() {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const client: WarpClient = {
    async call(method, path, body) {
      calls.push({ method, path, body });
      if (path === "/api/gpus") return { cards: [{ key: "a100/80Gi", memoryGb: 80, available: 0 }, { key: "t4/16Gi", memoryGb: 16, available: 2 }], totals: {} };
      if (path === "/api/machines/m_gone") throw new Error("No such machine on this account.");
      return { ok: true };
    },
  };
  return { client, calls };
}

async function connect(client: WarpClient) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await warpMcpServer(client).connect(a);
  const c = new Client({ name: "test", version: "1" });
  await c.connect(b);
  return c;
}

const text = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;

describe("MCP tools", () => {
  it("has exactly the ten tools, each saying what it costs", async () => {
    const c = await connect(fakeClient().client);
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...TOOLS].sort());
    for (const t of tools) expect(t.description).toMatch(/costs nothing|COSTS CREDIT|Free/);
  });

  it("maps each tool to the right REST call", async () => {
    const f = fakeClient();
    const c = await connect(f.client);
    const r = await c.callTool({ name: "list_gpus", arguments: { onlyFree: true } });
    expect(JSON.parse(text(r)).cards.map((x: { key: string }) => x.key)).toEqual(["t4/16Gi"]);
    await c.callTool({ name: "estimate_job", arguments: { job: "audio", amount: 2.5, card: "a100/80Gi" } });
    await c.callTool({ name: "rent_gpu", arguments: { card: "a100/80Gi", setup: "jupyter", capMinutes: 10 } });
    await c.callTool({ name: "check_machine", arguments: { id: "m_abc123" } });
    await c.callTool({ name: "stop_machine", arguments: { id: "m_abc123" } });
    await c.callTool({ name: "place_limit_order", arguments: { card: "a100/80Gi", maxUsdPerHour: 1.5, setup: "jupyter", capMinutes: 30 } });
    await c.callTool({ name: "list_orders", arguments: {} });
    await c.callTool({ name: "cancel_order", arguments: { id: "o_abc123" } });
    await c.callTool({ name: "extend_limit", arguments: { id: "o_abc123", hours: 12 } });
    await c.callTool({ name: "get_account", arguments: {} });
    expect(f.calls.map((x) => `${x.method} ${x.path}`)).toEqual([
      "GET /api/gpus",
      "GET /api/estimate?job=audio&amount=2.5&card=a100%2F80Gi",
      "POST /api/machines",
      "GET /api/machines/m_abc123",
      "POST /api/machines/m_abc123/stop",
      "POST /api/orders",
      "GET /api/orders",
      "DELETE /api/orders/o_abc123",
      "POST /api/orders/o_abc123/extend",
      "GET /api/account",
    ]);
    expect(f.calls[2].body).toEqual({ card: "a100/80Gi", setup: "jupyter", capMinutes: 10 });
    expect(f.calls[5].body).toMatchObject({ kind: "limit", maxUsdPerHour: 1.5 });
    expect(f.calls[8].body).toEqual({ hours: 12 });
  });

  it("rent_gpu refuses to start without a limit, and API errors come back as plain tool errors", async () => {
    const f = fakeClient();
    const c = await connect(f.client);
    const r = await c.callTool({ name: "rent_gpu", arguments: { card: "a100/80Gi", setup: "jupyter" } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/capMinutes or capUsd/);
    expect(f.calls).toHaveLength(0);
    const g = await c.callTool({ name: "check_machine", arguments: { id: "m_gone" } });
    expect(g.isError).toBe(true);
    expect(text(g)).toBe("No such machine on this account.");
  });
});

// A stand-in for the Warp REST API, to test the real HTTP client and the remote MCP route.
let rest: Server;
let base = "";
const seen: { path: string; auth: string | undefined }[] = [];
beforeAll(async () => {
  rest = createServer((req, res) => {
    seen.push({ path: req.url ?? "", auth: req.headers.authorization });
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/account" && req.headers.authorization !== "Bearer warp_good") {
      res.statusCode = 401;
      return res.end(JSON.stringify({ error: "Connect your wallet and sign in first." }));
    }
    res.end(JSON.stringify({ wallet: "W", balanceMicro: "5000000", holder: false, machines: [] }));
  });
  await new Promise<void>((r) => rest.listen(0, "127.0.0.1", r));
  const addr = rest.address();
  base = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
});
afterAll(() => new Promise<void>((r) => rest.close(() => r())));

describe("REST client", () => {
  it("sends the key and turns a 401 into a plain message", async () => {
    expect(await warpClient(base, "warp_good").call("GET", "/api/account")).toMatchObject({ wallet: "W" });
    await expect(warpClient(base, "warp_bad").call("GET", "/api/account")).rejects.toThrow(/sign in first\. Set WARP_API_KEY/);
    await expect(warpClient("http://127.0.0.1:1", "warp_x").call("GET", "/api/gpus")).rejects.toThrow(/did not answer/);
  });
});

describe("remote MCP route", () => {
  const rpc = (body: unknown, auth?: string) =>
    new Request("http://warp.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(auth ? { authorization: auth } : {}) },
      body: JSON.stringify(body),
    });

  it("needs a warp_ key", async () => {
    const { POST } = await import("@/app/api/mcp/route");
    const r = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
    expect(r.status).toBe(401);
  });

  it("lists the tools and calls one with the caller's key passed through", async () => {
    process.env.WARP_INTERNAL_URL = base;
    const { POST } = await import("@/app/api/mcp/route");
    const init = await POST(rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }, "Bearer warp_good"));
    expect(init.status).toBe(200);
    const list = await POST(rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }, "Bearer warp_good"));
    const lj = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(lj.result.tools).toHaveLength(10);
    const call = await POST(rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_account", arguments: {} } }, "Bearer warp_good"));
    const cj = (await call.json()) as { result: { content: { text: string }[]; isError?: boolean } };
    expect(cj.result.isError).toBeFalsy();
    expect(JSON.parse(cj.result.content[0].text)).toMatchObject({ wallet: "W" });
    expect(seen.at(-1)).toEqual({ path: "/api/account", auth: "Bearer warp_good" });
  });
});
