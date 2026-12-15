// Tests from the adversarial money review (review/MONEY-REVIEW.md). Each one
// was red before its fix.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sql } from "@/lib/db";
import { fakeCard, newWallet } from "./fixtures";
import { testDb } from "./helpers";

// A100 80GB at $2.88 list: renter $3.60/h (1000 micro a second), holder $3.312/h.
const card = fakeCard("a100", "80Gi", 2.88);
let holder = false;
vi.mock("@/lib/market/gpus", () => ({ cardByKey: async (k: string) => (k === card.key ? card : null), cardName: () => "A100 80GB", market: async () => ({ cards: [card] }) }));
vi.mock("@/lib/holders", () => ({ isHolder: async () => holder }));
vi.mock("@/lib/akash/chain", () => ({
  ProviderRefused: class extends Error {},
  actBalance: vi.fn(async () => 100),
  place: vi.fn(async () => ({ dseq: "123", stage: "placed", placedAt: Date.now() })),
  step: vi.fn(),
  close: vi.fn(async () => {}),
  isOpen: vi.fn(async () => true),
}));

const { config } = await import("@/lib/config");
const { credit, balanceOf } = await import("@/lib/billing/ledger");
const { startMachine, grantDryCredit, sweep, SWEEP_HORIZON_S } = await import("@/lib/machines");
const chain = await import("@/lib/akash/chain");

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());
afterEach(() => {
  config.mode = "dry";
  holder = false;
});

async function fund(w: string, micro: bigint) {
  await sql.begin((tx) => credit(tx, w, micro, "adjust", `fund:${w}:${micro}`));
}

describe("dry-mode test credit", () => {
  it("cannot pay for a live rental after the switch to live", async () => {
    config.mode = "dry";
    const w = await newWallet(sql);
    expect(await grantDryCredit(sql, w)).toBe(true); // $5 of test credit
    config.mode = "live";
    await expect(startMachine(sql, w, { card: card.key, setup: "jupyter" })).rejects.toThrow(/Add credit/);
    expect(chain.place).not.toHaveBeenCalled();
    expect(await balanceOf(sql, w)).toBe(0n);
  });

  it("keeps real credit added on top of the test credit", async () => {
    config.mode = "dry";
    const w = await newWallet(sql);
    await grantDryCredit(sql, w);
    await fund(w, 2_000_000n); // a real $2 top-up
    config.mode = "live";
    await startMachine(sql, w, { card: card.key, setup: "jupyter" });
    expect(await balanceOf(sql, w)).toBe(2_000_000n);
  });
});

describe("starting machines", () => {
  it("parallel starts cannot pass the live limit or start more than the credit covers", async () => {
    const w = await newWallet(sql);
    // Credit for the sweep horizon of one machine and a bit, not two.
    await fund(w, BigInt(SWEEP_HORIZON_S) * 1000n + 10_000n);
    const r = await Promise.allSettled([1, 2, 3, 4, 5, 6].map(() => startMachine(sql, w, { card: card.key, setup: "jupyter" })));
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM machines WHERE wallet = ${w} AND status IN ('starting','running')`;
    expect(n).toBe(1);
  });

  it("a holder's provider ceiling is never above what the holder pays", async () => {
    holder = true;
    const w = await newWallet(sql);
    await fund(w, 5_000_000n);
    const { id } = await startMachine(sql, w, { card: card.key, setup: "jupyter" });
    const [m] = await sql<{ micro_per_hour: bigint; akash: { spec: { maxUsdPerHour: number } } }[]>`SELECT micro_per_hour, akash FROM machines WHERE id = ${id}`;
    expect(m.micro_per_hour).toBe(card.holderMicroPerHour);
    expect(m.akash.spec.maxUsdPerHour * 1e6).toBeLessThan(Number(m.micro_per_hour));
  });

  it("a custom image is billed from when its container runs, not from when it chooses to answer", async () => {
    const { needsHttpProbe } = await import("@/lib/setups");
    expect(needsHttpProbe("custom")).toBe(false);
    expect(needsHttpProbe("jupyter")).toBe(true);
  });
});

describe("the sweep stops a machine at the exact second its limit or credit ends", () => {
  const settle = () => new Promise((r) => setTimeout(r, 400));
  const t0 = new Date("2026-12-15T12:00:00Z");
  const at = (s: number) => new Date(t0.getTime() + s * 1000);
  async function running(w: string, capSeconds: number | null = null) {
    const id = `m_${Math.random().toString(16).slice(2, 10)}`;
    await sql`INSERT INTO machines (id, wallet, gpu_model, setup, status, dry, micro_per_hour, list_micro_per_hour, ready_at, cap_seconds)
      VALUES (${id}, ${w}, 'a100', 'jupyter', 'running', true, 3600000, 2880000, ${t0}, ${capSeconds})`;
    return id;
  }
  const row = async (id: string) =>
    (await sql<{ status: string; note: string; spent_micro: bigint }[]>`SELECT status, note, spent_micro FROM machines WHERE id = ${id}`)[0];

  it("when the time limit ends before the next sweep", async () => {
    const w = await newWallet(sql);
    await fund(w, 5_000_000n);
    const id = await running(w, 60);
    await sweep(sql, at(30));
    await settle();
    // The renter gets the full 60 s they set, billed to the second, and no more.
    expect(await row(id)).toMatchObject({ status: "stopped", note: "Stopped at the time limit you set.", spent_micro: 60_000n });
  });

  it("when the credit runs out before the next sweep", async () => {
    const w = await newWallet(sql);
    await fund(w, 40_000n); // 40 seconds
    const id = await running(w);
    await sweep(sql, at(10));
    await settle();
    expect(await row(id)).toMatchObject({ status: "stopped", note: "Stopped because your credit ran out.", spent_micro: 40_000n });
    expect(await balanceOf(sql, w)).toBe(0n);
  });

  it("leaves a machine with enough credit and time running", async () => {
    const w = await newWallet(sql);
    await fund(w, 5_000_000n);
    const id = await running(w, 3600);
    await sweep(sql, at(30));
    expect((await row(id)).status).toBe("running");
  });
});

describe("SOL price at the block", () => {
  it("does not take a Pyth price published long after the block", async () => {
    const { solUsdAt } = await import("@/lib/pay/solprice");
    const blockTime = 1_797_330_000;
    const b = new Uint8Array(134);
    const v = new DataView(b.buffer);
    b[40] = 1;
    b.set(Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex"), 41);
    v.setBigInt64(73, 6_000_000_000n, true); // $60: the price 100 s later
    v.setInt32(89, -8, true);
    v.setBigInt64(93, BigInt(blockTime + 100), true);
    const fetcher = (async (url: string) => {
      if (String(url).includes("coinbase")) return new Response(JSON.stringify([[blockTime - (blockTime % 60), 49, 51, 50, 50, 1]]));
      return new Response(JSON.stringify({ result: { value: { data: [Buffer.from(b).toString("base64"), "base64"] } } }));
    }) as typeof fetch;
    expect(await solUsdAt(blockTime, "rpc", fetcher)).toMatchObject({ price: 50 });
  });
});
