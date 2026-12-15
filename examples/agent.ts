// A small agent that rents a GPU through the Warp REST API. No LLM needed.
// Lists GPUs, estimates a job, rents the cheapest card that fits with a
// 10-minute cap, waits until it runs, prints the URL, keeps it 60 s, stops it.
//
// Run: WARP_API_KEY=warp_... npx tsx examples/agent.ts
// Env: WARP_URL (default http://localhost:3210)

const BASE = (process.env.WARP_URL ?? "http://localhost:3210").replace(/\/+$/, "");
const KEY = process.env.WARP_API_KEY;
if (!KEY) throw new Error("Set WARP_API_KEY to a key from your Warp account page.");

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(BASE + path, {
    method,
    headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path}: ${(j as { error?: string }).error ?? r.status}`);
  return j as T;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Card = { key: string; name: string; available: number; usdPerHour: number };
type Est = { card: Card; estimate: { seconds: number; usd: number; fits: boolean } };
type Machine = { status: string; url?: string | null; note?: string | null; spentMicro?: string | number };

// 1. The market.
const { cards } = await api<{ cards: Card[] }>("GET", "/api/gpus");
console.log(`${cards.length} cards on the market, ${cards.filter((c) => c.available > 0).length} with a free GPU.`);

// 2. Estimate the job on every card: 200 SDXL images.
const job = { job: "images", amount: 200 };
const { estimates } = await api<{ estimates: Est[] }>("GET", `/api/estimate?job=${job.job}&amount=${job.amount}`);

// 3. The cheapest card that fits and has a free GPU.
const pick = estimates.filter((e) => e.estimate.fits && e.card.available > 0).sort((a, b) => a.estimate.usd - b.estimate.usd)[0];
if (!pick) throw new Error("No free card fits this job right now. Try again later or place a limit order.");
console.log(`Pick: ${pick.card.name} at $${pick.card.usdPerHour.toFixed(2)}/h. Rough estimate: ${pick.estimate.seconds} s, $${pick.estimate.usd.toFixed(4)}.`);

// 4. Rent it with a 10-minute cap, so it can never run longer by mistake.
const { id } = await api<{ id: string }>("POST", "/api/machines", { card: pick.card.key, setup: "jupyter", capMinutes: 10 });
console.log(`Rented ${id}. Waiting for it to answer (billing starts then)...`);

// 5. Poll until it runs (or fails).
let m: Machine;
for (;;) {
  m = (await api<{ machine: Machine }>("GET", `/api/machines/${id}`)).machine;
  if (m.status === "running") break;
  if (m.status === "failed" || m.status === "stopped") throw new Error(`The machine did not start: ${m.note ?? m.status}`);
  await sleep(5000);
}
console.log(`Running at ${m.url}`);

// 6. Use it for 60 seconds, then stop it.
await sleep(60_000);
const stop = await api<{ spentMicro: string; balanceMicro: string }>("POST", `/api/machines/${id}/stop`);
console.log(`Stopped. Spent $${(Number(stop.spentMicro) / 1e6).toFixed(6)}. Credit left: $${(Number(stop.balanceMicro) / 1e6).toFixed(2)}.`);

export {};
