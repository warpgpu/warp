import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import type { Sql } from "@/lib/db";
import { balanceOf, credit } from "@/lib/billing/ledger";
import { bill, due, stopBilling, type MachineRow } from "@/lib/billing/meter";
import { sweep, stopMachine } from "@/lib/machines";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

const t0 = new Date("2026-12-15T12:00:00Z");
const at = (s: number) => new Date(t0.getTime() + s * 1000);
const PER_HOUR = 3_600_000n; // $3.60 an hour = 1000 micro a second

async function wallet(usd: number) {
  const w = Keypair.generate().publicKey.toBase58();
  await sql`INSERT INTO accounts (wallet) VALUES (${w})`;
  if (usd > 0) await sql.begin((tx) => credit(tx, w, BigInt(usd * 1e6), "grant", `g:${w}`));
  return w;
}
async function running(w: string, opts: { capSeconds?: number; capMicro?: bigint; readyAt?: Date } = {}) {
  const id = `m_${Math.random().toString(16).slice(2, 10)}`;
  await sql`INSERT INTO machines (id, wallet, gpu_model, setup, status, dry, micro_per_hour, list_micro_per_hour, ready_at, cap_seconds, cap_micro)
    VALUES (${id}, ${w}, 'a100', 'jupyter', 'running', true, ${PER_HOUR.toString()}, 2880000, ${opts.readyAt ?? t0}, ${opts.capSeconds ?? null}, ${opts.capMicro?.toString() ?? null})`;
  return id;
}

describe("due()", () => {
  const m: MachineRow = { id: "x", wallet: "w", status: "running", micro_per_hour: PER_HOUR, ready_at: t0, stopped_at: null, cap_seconds: null, cap_micro: null, spent_micro: 0n };
  it("owes nothing before the machine is ready", () => {
    expect(due({ ...m, ready_at: null }, at(100)).due).toBe(0n);
  });
  it("owes exactly the seconds run, minus what was taken", () => {
    expect(due(m, at(90)).due).toBe(90_000n);
    expect(due({ ...m, spent_micro: 30_000n }, at(90)).due).toBe(60_000n);
  });
  it("stops counting at the time limit and the spend limit", () => {
    expect(due({ ...m, cap_seconds: 60 }, at(600))).toMatchObject({ due: 60_000n, stop: "time" });
    expect(due({ ...m, cap_micro: 45_000n }, at(600))).toMatchObject({ due: 45_000n, stop: "spend" });
  });
});

describe("billing against the ledger", () => {
  it("charges by the second and never twice for the same time", async () => {
    const w = await wallet(1);
    const id = await running(w);
    await bill(sql, id, at(10));
    await bill(sql, id, at(10));
    await Promise.all([bill(sql, id, at(25)), bill(sql, id, at(25)), bill(sql, id, at(25))]);
    expect(await balanceOf(sql, w)).toBe(1_000_000n - 25_000n);
    const [m] = await sql<{ spent_micro: bigint }[]>`SELECT spent_micro FROM machines WHERE id = ${id}`;
    expect(m.spent_micro).toBe(25_000n);
  });

  it("stops a machine when credit runs out and takes only what is there", async () => {
    const w = await wallet(0.05); // 50 seconds of credit
    const id = await running(w);
    const r = await bill(sql, id, at(80));
    expect(r).toMatchObject({ charged: 50_000n, stopReason: "credit" });
    expect(await balanceOf(sql, w)).toBe(0n);
  });

  it("final bill on stop, and the rest of the credit stays", async () => {
    const w = await wallet(2);
    const id = await running(w);
    const r = await stopBilling(sql, id, "Stopped by you.", at(42));
    expect(r?.spent).toBe(42_000n);
    expect(await balanceOf(sql, w)).toBe(2_000_000n - 42_000n);
    // Billing after stop does nothing.
    expect(await bill(sql, id, at(500))).toBeNull();
    expect(await balanceOf(sql, w)).toBe(2_000_000n - 42_000n);
    // Stopping twice does nothing.
    expect(await stopMachine(sql, id, "again", undefined, at(600))).toBeNull();
  });

  it("only the owner can stop a machine", async () => {
    const w = await wallet(1);
    const other = await wallet(1);
    const id = await running(w);
    expect(await stopBilling(sql, id, null, at(5), other)).toBeNull();
    expect((await stopBilling(sql, id, null, at(5), w))?.spent).toBe(5_000n);
  });

  it("a time limit ends the bill at the limit even if the stop comes late", async () => {
    const w = await wallet(5);
    const id = await running(w, { capSeconds: 120 });
    await stopBilling(sql, id, null, at(900));
    expect(await balanceOf(sql, w)).toBe(5_000_000n - 120_000n);
    const [m] = await sql<{ stopped_at: Date }[]>`SELECT stopped_at FROM machines WHERE id = ${id}`;
    expect(m.stopped_at.getTime()).toBe(at(120).getTime());
  });

  it("the sweep bills every running machine and stops the ones at a limit", async () => {
    const a = await wallet(5);
    const b = await wallet(0.01);
    const c = await wallet(5);
    const keep = await running(a);
    const broke = await running(b);
    const capped = await running(c, { capMicro: 30_000n });
    const r = await sweep(sql, at(60));
    // Earlier tests in this file leave machines running too, so count at least ours.
    expect("skipped" in r).toBe(false);
    if ("billed" in r) expect(r.billed).toBeGreaterThanOrEqual(3);
    const rows = await sql<{ id: string; status: string; note: string | null }[]>`SELECT id, status, note FROM machines WHERE id IN (${keep}, ${broke}, ${capped})`;
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by[keep].status).toBe("running");
    expect(by[broke]).toMatchObject({ status: "stopped", note: "Stopped because your credit ran out." });
    expect(by[capped]).toMatchObject({ status: "stopped", note: "Stopped at the spending limit you set." });
    expect(await balanceOf(sql, a)).toBe(5_000_000n - 60_000n);
    expect(await balanceOf(sql, c)).toBe(5_000_000n - 30_000n);
    // A second sweep at the same moment changes nothing.
    await sweep(sql, at(60));
    expect(await balanceOf(sql, a)).toBe(5_000_000n - 60_000n);
  });
});
