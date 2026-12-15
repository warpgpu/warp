import { NextResponse } from "next/server";
import { config } from "@/lib/config";

// The browser's Solana connection goes through here: public RPCs refuse
// browser origins. Only the read and send methods a top-up needs are allowed.
const ALLOWED = new Set([
  "getLatestBlockhash", "simulateTransaction", "sendTransaction", "getAccountInfo", "getMultipleAccounts", "getBalance",
  "getSignatureStatuses", "getBlockHeight", "getSlot", "getEpochInfo", "getFeeForMessage", "getMinimumBalanceForRentExemption",
  "getTokenAccountsByOwner", "getTokenAccountBalance", "getGenesisHash", "getVersion", "isBlockhashValid",
]);
const hits = new Map<string, { n: number; at: number }>();

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const h = hits.get(ip);
  const now = Date.now();
  if (!h || now - h.at > 60_000) hits.set(ip, { n: 1, at: now });
  else if (++h.n > 240) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: 429, message: "Too many requests" } }, { status: 429 });

  const text = await req.text();
  if (text.length > 64_000) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Send JSON-RPC" }, { status: 400 });
  }
  const calls = Array.isArray(parsed) ? parsed : [parsed];
  if (calls.length > 10 || calls.some((c) => !ALLOWED.has((c as { method?: string })?.method ?? ""))) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "Method not allowed here" } }, { status: 403 });
  }
  const r = await fetch(config.solanaRpc, { method: "POST", headers: { "content-type": "application/json" }, body: text, signal: AbortSignal.timeout(20_000) });
  return new NextResponse(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
