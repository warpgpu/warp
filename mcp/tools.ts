// The Warp MCP tools. Each tool is a thin call to the Warp REST API with the
// caller's API key, so an agent can do exactly what the key's wallet can do in
// the browser, and nothing more. Used by the stdio server (mcp/server.ts) and
// the remote HTTP endpoint (app/api/mcp/route.ts).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export interface WarpClient {
  call(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<unknown>;
}

/** A small REST client. Errors carry the API's own plain message. */
export function warpClient(baseUrl: string, apiKey: string | undefined, fetcher: typeof fetch = fetch): WarpClient {
  const base = baseUrl.replace(/\/+$/, "");
  return {
    async call(method, path, body) {
      const headers: Record<string, string> = { accept: "application/json" };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;
      if (body !== undefined) headers["content-type"] = "application/json";
      let r: Response;
      try {
        r = await fetcher(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
      } catch {
        throw new Error(`Warp at ${base} did not answer.`);
      }
      const text = await r.text();
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      if (!r.ok) {
        const msg = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : `Warp answered ${r.status}.`;
        throw new Error(r.status === 401 ? `${msg} Set WARP_API_KEY to a key from your Warp account page.` : msg);
      }
      return data;
    },
  };
}

const SETUP = z.enum(["jupyter", "desktop", "comfyui", "openwebui", "ssh", "custom"]);
const CARD = z.string().regex(/^[a-z0-9]+\/\d+Gi$/, "A card key such as a100/80Gi").describe("Card key from list_gpus, e.g. a100/80Gi");
const ID = (what: string) => z.string().min(3).max(40).regex(/^[A-Za-z0-9_-]+$/).describe(what);
const q = encodeURIComponent;

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };

async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    const data = await fn();
    return { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] };
  } catch (e) {
    return { content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }], isError: true };
  }
}

export function warpMcpServer(client: WarpClient): McpServer {
  const server = new McpServer({ name: "warp", version: "0.1.0" });

  server.registerTool(
    "list_gpus",
    {
      description:
        "List the GPUs on the Akash market now: card key, memory, free count, your price per hour and per second, and each card's start record. Free: costs nothing.",
      inputSchema: {
        minMemoryGb: z.number().int().min(1).max(1024).optional().describe("Only cards with at least this much GPU memory"),
        onlyFree: z.boolean().optional().describe("Only cards with at least one free GPU"),
      },
      annotations: { readOnlyHint: true },
    },
    ({ minMemoryGb, onlyFree }) =>
      run(async () => {
        const r = (await client.call("GET", "/api/gpus")) as { cards: { memoryGb: number; available: number }[]; totals: unknown };
        const cards = r.cards.filter((c) => (!minMemoryGb || c.memoryGb >= minMemoryGb) && (!onlyFree || c.available > 0));
        return { cards, totals: r.totals };
      }),
  );

  server.registerTool(
    "estimate_job",
    {
      description:
        "Rough estimate of time and cost for a job: images (SDXL 1024px), audio (hours transcribed with Whisper large-v3), tokens (millions of output tokens from an 8B model) or finetune (SDXL LoRA steps). Give a card for one card, or none to compare every card, cheapest that fits first. Free: costs nothing. Numbers are rough.",
      inputSchema: {
        job: z.enum(["images", "audio", "tokens", "finetune"]).describe("The kind of job"),
        amount: z.number().positive().describe("How many images, hours of audio, million tokens, or LoRA steps"),
        card: CARD.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ job, amount, card }) => run(() => client.call("GET", `/api/estimate?job=${q(job)}&amount=${q(String(amount))}${card ? `&card=${q(card)}` : ""}`)),
  );

  server.registerTool(
    "get_account",
    {
      description: "Show the account behind the API key: wallet, credit balance (micro-dollars, 1 USD = 1,000,000), holder status and recent machines. Free: costs nothing.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => run(() => client.call("GET", "/api/account")),
  );

  server.registerTool(
    "rent_gpu",
    {
      description:
        "Rent a GPU machine. COSTS CREDIT: charged by the second at the card's price from the moment the machine answers, until it stops. Nothing is charged if it never starts. You must set a time limit (capMinutes) or a spending limit (capUsd), or both; the machine stops by itself at the limit. Returns the machine id: poll check_machine until status is running, then use its url.",
      inputSchema: {
        card: CARD,
        setup: SETUP.describe("What runs on the machine: jupyter, desktop, comfyui, openwebui, ssh (needs sshKey) or custom (needs image and port)"),
        capMinutes: z.number().min(1).max(10080).optional().describe("Stop after this many minutes of running"),
        capUsd: z.number().positive().max(1000).optional().describe("Stop after this many dollars are spent"),
        image: z.string().max(200).optional().describe("Public Docker image, for setup custom"),
        port: z.number().int().min(1).max(65535).optional().describe("Port the image serves, for setup custom"),
        sshKey: z.string().max(1000).optional().describe("Public SSH key, for setup ssh"),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    (a) =>
      run(async () => {
        if (a.capMinutes == null && a.capUsd == null) throw new Error("Set capMinutes or capUsd, so the machine can't run past what you meant to spend.");
        return client.call("POST", "/api/machines", a);
      }),
  );

  server.registerTool(
    "check_machine",
    {
      description: "Show one machine: status (starting, running, stopped, failed), its url once running, and what it has cost so far. Free: checking costs nothing, but a running machine keeps costing until stopped.",
      inputSchema: { id: ID("Machine id from rent_gpu, e.g. m_ab12cd34ef56") },
      annotations: { readOnlyHint: true },
    },
    ({ id }) => run(() => client.call("GET", `/api/machines/${q(id)}`)),
  );

  server.registerTool(
    "stop_machine",
    {
      description: "Stop a machine now. Bills it to this second and ends the charge; the rest of the credit stays on the account. Free: stopping costs nothing.",
      inputSchema: { id: ID("Machine id") },
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    ({ id }) => run(() => client.call("POST", `/api/machines/${q(id)}/stop`)),
  );

  server.registerTool(
    "place_limit_order",
    {
      description:
        "Place a limit order: when your price for a card drops to maxUsdPerHour or below, Warp rents it for you with the setup and time limit given. COSTS CREDIT once it fills, by the second like rent_gpu, up to capMinutes. With kind alert, Warp only marks the order filled (and posts to your https webhook): an alert costs nothing. Placing an order is free. Orders stay open 24 hours unless you set hours (at most 7 days).",
      inputSchema: {
        card: CARD,
        maxUsdPerHour: z.number().positive().max(1000).describe("Your price per hour, at or under which the order fills"),
        kind: z.enum(["limit", "alert"]).default("limit").describe("limit rents the card; alert only tells you"),
        setup: z.enum(["jupyter", "desktop", "comfyui", "openwebui"]).optional().describe("Required for limit orders"),
        capMinutes: z.number().min(1).max(10080).optional().describe("Required for limit orders: how long the rented machine may run"),
        hours: z.number().positive().max(168).optional().describe("How long the order stays open, default 24"),
        webhook: z.string().url().optional().describe("https URL that gets a JSON POST when the order fills"),
      },
    },
    (a) => run(() => client.call("POST", "/api/orders", a)),
  );

  server.registerTool(
    "list_orders",
    {
      description: "List your limit orders and price alerts with their status (open, filled, cancelled, expired) and the machine a filled order started. Free: costs nothing.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    () => run(() => client.call("GET", "/api/orders")),
  );

  server.registerTool(
    "cancel_order",
    {
      description: "Cancel an open limit order or alert. Free: costs nothing. A machine that a filled order already started is not stopped; use stop_machine for that.",
      inputSchema: { id: ID("Order id, e.g. o_ab12cd34ef56") },
      annotations: { destructiveHint: true, idempotentHint: true },
    },
    ({ id }) => run(() => client.call("DELETE", `/api/orders/${q(id)}`)),
  );

  server.registerTool(
    "extend_limit",
    {
      description: "Keep an open limit order or alert open longer, by hours (default 24). It can never be open more than 7 days from now. Free: costs nothing.",
      inputSchema: {
        id: ID("Order id"),
        hours: z.number().positive().max(168).optional().describe("Hours to add, default 24"),
      },
    },
    ({ id, hours }) => run(() => client.call("POST", `/api/orders/${q(id)}/extend`, { hours: hours ?? 24 })),
  );

  return server;
}
