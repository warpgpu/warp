import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/lib/db";
import { liveBoard, status } from "@/lib/stats";
import { credit } from "@/lib/billing/ledger";
import { addMachine, newWallet } from "./fixtures";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

const t0 = new Date("2026-12-15T12:00:00Z");
const s = (sec: number) => new Date(t0.getTime() + sec * 1000);

describe("live board", () => {
  it("counts by card, never shows wallets, and keeps dry and real apart", async () => {
    const w = await newWallet(sql);
    // $3.60/h = 1000 micro per second
    await addMachine(sql, w, { status: "running", createdAt: t0, readyAt: s(10), spent: 30_000n });
    await addMachine(sql, w, { status: "running", createdAt: t0, readyAt: s(10), spent: 0n });
    await addMachine(sql, w, { model: "h100", status: "stopped", createdAt: t0, readyAt: s(10), stoppedAt: s(52.5), spent: 42_500n });
    await addMachine(sql, w, { model: "h100", status: "stopped", createdAt: t0, readyAt: s(10), stoppedAt: s(400), spent: 390_000n });
    await addMachine(sql, w, { status: "failed", createdAt: t0, stoppedAt: s(200) });
    await addMachine(sql, w, { status: "running", dry: true, createdAt: t0, readyAt: s(6), spent: 7_000n });

    const b = await liveBoard(sql, s(1000));
    expect(JSON.stringify(b)).not.toContain(w);
    expect(b.real.runningNow).toEqual([{ card: "a100/80Gi", count: 2 }]);
    expect(b.real.runningTotal).toBe(2);
    expect(b.real.gpuSecondsBilled).toBe(30 + 42 + 390); // 42.5 floored in the total
    expect(b.real.rentals).toBe(4);
    expect(b.real.shortestFinishedSeconds).toBe(42.5);
    expect(b.dry).toMatchObject({ runningTotal: 1, gpuSecondsBilled: 7, rentals: 1, shortestFinishedSeconds: null });
    expect(b.real.label).toMatch(/Real/);
    expect(b.dry.label).toMatch(/Dry/);
  });
});

describe("status", () => {
  it("reports the newest charge and price point, and whether the Akash feed answers", async () => {
    const w = await newWallet(sql);
    await sql.begin((tx) => credit(tx, w, 1_000_000n, "grant", `g:${w}`));
    await sql`INSERT INTO ledger (wallet, delta_micro, kind, ref, at) VALUES (${w}, -5, 'charge', ${`c:${w}`}, ${s(30)})`;
    await sql`INSERT INTO price_points (gpu_key, at, list_micro, available, total) VALUES ('a100/80Gi', ${t0}, 1, 1, 1)`;
    const up = await status(sql, s(60), async () => ({}));
    expect(up.lastChargeAt?.toISOString()).toBe(s(30).toISOString());
    expect(up.lastPricePointAt?.toISOString()).toBe(t0.toISOString());
    expect(up.akashFeed).toEqual({ reachable: true, error: null });
    expect(["off", "dry", "live"]).toContain(up.mode);
    const down = await status(sql, s(60), async () => {
      throw new Error("The Akash price feed answered 502.");
    });
    expect(down.akashFeed).toEqual({ reachable: false, error: "The Akash price feed answered 502." });
  });
});
