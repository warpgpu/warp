import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sql } from "@/lib/db";
import { cancelOrder, extendOrder, fillOrders, listOrders, placeOrder, safeWebhook, type FillDeps } from "@/lib/orders";
import { UserError } from "@/lib/machines";
import { fakeCard, newWallet } from "./fixtures";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

const t0 = new Date("2026-12-15T12:00:00Z");
const hours = (h: number) => new Date(t0.getTime() + h * 3_600_000);
// A100 at $1.60 list = $2.00 renter price.
const market = (listUsd: number) => async () => ({ cards: [fakeCard("a100", "80Gi", listUsd)] });
const deps = (over: Partial<FillDeps>): FillDeps => ({ holder: async () => false, post: vi.fn() as never, ...over });

async function status(id: string) {
  const [o] = await sql<{ status: string; machine_id: string | null; filled_at: Date | null }[]>`SELECT status, machine_id, filled_at FROM orders WHERE id = ${id}`;
  return o;
}

describe("placing orders", () => {
  it("refuses bad input with plain messages", async () => {
    const w = await newWallet(sql);
    const base = { kind: "limit" as const, card: "a100/80Gi", maxUsdPerHour: 2, setup: "jupyter", capMinutes: 30 };
    await expect(placeOrder(sql, w, { ...base, card: "A100" }, t0)).rejects.toThrow(/Pick a card/);
    await expect(placeOrder(sql, w, { ...base, setup: null }, t0)).rejects.toThrow(/Pick a setup/);
    await expect(placeOrder(sql, w, { ...base, setup: "ssh" }, t0)).rejects.toThrow(/Pick a setup/);
    await expect(placeOrder(sql, w, { ...base, capMinutes: null }, t0)).rejects.toThrow(/time limit/);
    await expect(placeOrder(sql, w, { ...base, maxUsdPerHour: -1 }, t0)).rejects.toThrow(/price per hour/);
    await expect(placeOrder(sql, w, { ...base, hours: 24 * 8 }, t0)).rejects.toThrow(/7 days/);
    await expect(placeOrder(sql, w, { ...base, kind: "alert", webhook: "http://example.com/x" }, t0)).rejects.toThrow(/https/);
    expect(await listOrders(sql, w)).toHaveLength(0);
  });

  it("accepts only public https webhooks", () => {
    expect(safeWebhook("https://hooks.example.com/a")).toBe(true);
    for (const bad of ["http://a.com", "https://localhost/x", "https://127.0.0.1/x", "https://10.0.0.2/", "https://192.168.1.1/", "https://[::1]/", "https://u:p@a.com/", "nope"])
      expect(safeWebhook(bad)).toBe(false);
  });

  it("an alert needs no setup and is open 24 hours by default", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 1.5 }, t0);
    expect(o).toMatchObject({ status: "open", setup: null, max_micro_per_hour: 1_500_000n });
    expect(o.expires_at.getTime()).toBe(hours(24).getTime());
  });
});

describe("cancel and extend", () => {
  it("only the owner can cancel, and only an open order", async () => {
    const w = await newWallet(sql);
    const other = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 1 }, t0);
    await expect(cancelOrder(sql, other, o.id)).rejects.toThrow(UserError);
    expect((await cancelOrder(sql, w, o.id)).status).toBe("cancelled");
    await expect(cancelOrder(sql, w, o.id)).rejects.toThrow(/isn't an open order/);
  });

  it("extends, but never past 7 days from now", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 1, hours: 24 }, t0);
    expect((await extendOrder(sql, w, o.id, 12, t0)).expires_at.getTime()).toBe(hours(36).getTime());
    expect((await extendOrder(sql, w, o.id, 168, t0)).expires_at.getTime()).toBe(hours(168).getTime());
    await expect(extendOrder(sql, w, o.id, 0, t0)).rejects.toThrow(/Extend by/);
  });
});

describe("fillOrders", () => {
  it("expires orders past their time and never fills them", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 100, hours: 1 }, t0);
    const r = await fillOrders(sql, hours(2), deps({ market: market(1) }));
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await status(o.id)).status).toBe("expired");
  });

  it("an alert fills when the price drops to the limit and posts the webhook once", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 2, webhook: "https://hooks.example.com/w" }, t0);
    const post = vi.fn(async () => new Response("ok"));
    await fillOrders(sql, hours(0.1), deps({ market: market(1.7), post: post as never })); // $2.125 > $2
    expect((await status(o.id)).status).toBe("open");
    expect(post).not.toHaveBeenCalled();
    await fillOrders(sql, hours(0.2), deps({ market: market(1.6), post: post as never })); // $2.00 = $2
    expect((await status(o.id)).status).toBe("filled");
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://hooks.example.com/w");
    expect(JSON.parse(String(init.body))).toMatchObject({ type: "price_alert", orderId: o.id, card: "a100/80Gi", usdPerHour: 2 });
    await fillOrders(sql, hours(0.3), deps({ market: market(1.0), post: post as never }));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("a failing webhook does not stop the alert from filling", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 5, webhook: "https://down.example.com/" }, t0);
    await fillOrders(sql, hours(0.1), deps({ market: market(1), post: (async () => { throw new Error("down"); }) as never }));
    expect((await status(o.id)).status).toBe("filled");
  });

  it("a limit order starts a machine with its setup and cap, and records it", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "limit", card: "a100/80Gi", maxUsdPerHour: 2, setup: "comfyui", capMinutes: 45 }, t0);
    const start = vi.fn(async () => ({ id: "m_fromorder" }));
    await fillOrders(sql, hours(0.1), deps({ market: market(1.6), start }));
    expect(start).toHaveBeenCalledWith(sql, w, { card: "a100/80Gi", setup: "comfyui", capMinutes: 45 });
    expect(await status(o.id)).toMatchObject({ status: "filled", machine_id: "m_fromorder" });
  });

  it("a refused start leaves the order open, unchanged, and is tried once per sweep", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "limit", card: "a100/80Gi", maxUsdPerHour: 2, setup: "jupyter", capMinutes: 10 }, t0);
    const start = vi.fn(async (_s: Sql, wallet: string) => {
      if (wallet === w) throw new UserError("Add credit first.");
      return { id: "m_other" };
    });
    const r = await fillOrders(sql, hours(0.1), deps({ market: market(1), start }));
    expect(start.mock.calls.filter((c) => c[1] === w)).toHaveLength(1);
    expect(r.failed).toBeGreaterThanOrEqual(1);
    expect(await status(o.id)).toMatchObject({ status: "open", machine_id: null, filled_at: null });
  });

  it("a limit order stays open while the price is above it", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "limit", card: "a100/80Gi", maxUsdPerHour: 1, setup: "jupyter", capMinutes: 10 }, t0);
    const start = vi.fn(async () => ({ id: "m_x" }));
    await fillOrders(sql, hours(0.1), deps({ market: market(1), start })); // $1.25 > $1
    expect(start.mock.calls.filter((c) => (c as unknown[])[1] === w)).toHaveLength(0);
    expect((await status(o.id)).status).toBe("open");
  });

  it("holders compare at the holder price", async () => {
    const w = await newWallet(sql);
    // list $1.00: renter $1.25, holder $1.15
    const o = await placeOrder(sql, w, { kind: "alert", card: "a100/80Gi", maxUsdPerHour: 1.2 }, t0);
    await fillOrders(sql, hours(0.1), deps({ market: market(1), holder: async (x) => x === w }));
    expect((await status(o.id)).status).toBe("filled");
  });

  it("two sweeps at once start one machine for one order", async () => {
    const w = await newWallet(sql);
    const o = await placeOrder(sql, w, { kind: "limit", card: "a100/80Gi", maxUsdPerHour: 9, setup: "jupyter", capMinutes: 10 }, t0);
    let n = 0;
    const start = vi.fn(async (_s: Sql, wallet: string) => {
      if (wallet === w) n++;
      await new Promise((r) => setTimeout(r, 150));
      return { id: `m_${wallet.slice(0, 6)}_${n}` };
    });
    await Promise.all([fillOrders(sql, hours(0.1), deps({ market: market(1), start })), fillOrders(sql, hours(0.1), deps({ market: market(1), start }))]);
    expect(n).toBe(1);
    expect((await status(o.id)).status).toBe("filled");
  });
});
