import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/lib/db";
import { historyFor, hourOf, recordPrices, startRecord } from "@/lib/history";
import { addMachine, fakeCard, newWallet } from "./fixtures";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

const t0 = new Date("2026-12-15T12:00:00Z");
const s = (sec: number) => new Date(t0.getTime() + sec * 1000);

describe("price history", () => {
  it("writes one row per card per hour, truncated to the hour", async () => {
    let list = 1.0;
    const m = async () => ({ cards: [fakeCard("a100", "80Gi", list), fakeCard("h100", "80Gi", 2)] });
    expect(await recordPrices(sql, s(17 * 60), m)).toBe(2);
    list = 0.5;
    expect(await recordPrices(sql, s(50 * 60), m)).toBe(0); // same hour: nothing new
    expect(await recordPrices(sql, s(61 * 60), m)).toBe(2); // next hour
    const pts = await historyFor(sql, "a100/80Gi", 7, s(3600 * 2));
    expect(pts.map((p) => p.at.toISOString())).toEqual(["2026-12-15T12:00:00.000Z", "2026-12-15T13:00:00.000Z"]);
    expect(pts.map((p) => p.listMicro)).toEqual([1_000_000n, 500_000n]);
    expect(pts[0]).toMatchObject({ available: 3, total: 5 });
  });

  it("returns only the asked days, oldest first", async () => {
    const m = async () => ({ cards: [fakeCard("t4", "16Gi", 0.1)] });
    await recordPrices(sql, new Date("2026-12-01T05:30:00Z"), m);
    await recordPrices(sql, new Date("2026-12-14T05:30:00Z"), m);
    const now = new Date("2026-12-15T06:00:00Z");
    expect(await historyFor(sql, "t4/16Gi", 7, now)).toHaveLength(1);
    expect(await historyFor(sql, "t4/16Gi", 30, now)).toHaveLength(2);
    expect(hourOf(new Date("2026-12-14T05:59:59.999Z")).toISOString()).toBe("2026-12-14T05:00:00.000Z");
  });
});

describe("start record", () => {
  it("counts starts, readies and the median time to ready, real and dry apart", async () => {
    const w = await newWallet(sql);
    const card = { model: "rtx4090", ram: "24Gi" };
    // Real: ready in 60 s, 120 s, 300 s; one failed; one still starting (not counted).
    await addMachine(sql, w, { ...card, status: "running", createdAt: t0, readyAt: s(60) });
    await addMachine(sql, w, { ...card, status: "stopped", createdAt: t0, readyAt: s(120), stoppedAt: s(500) });
    await addMachine(sql, w, { ...card, status: "stopped", createdAt: t0, readyAt: s(300), stoppedAt: s(900) });
    await addMachine(sql, w, { ...card, status: "failed", createdAt: t0, stoppedAt: s(180) });
    await addMachine(sql, w, { ...card, status: "starting", createdAt: t0 });
    // Dry: one ready in 6 s.
    await addMachine(sql, w, { ...card, status: "stopped", dry: true, createdAt: t0, readyAt: s(6), stoppedAt: s(60) });
    const r = (await startRecord(sql))["rtx4090/24Gi"];
    expect(r.real).toEqual({ starts: 4, ready: 3, medianSecondsToReady: 120 });
    expect(r.dry).toEqual({ starts: 1, ready: 1, medianSecondsToReady: 6 });
  });
});
