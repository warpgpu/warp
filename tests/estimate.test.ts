import { describe, expect, it } from "vitest";
import { estimate, estimateFor, A100_SECONDS_PER_SDXL_IMAGE, SPEED } from "@/lib/estimate";
import { UserError } from "@/lib/machines";
import { fakeCard } from "./fixtures";

const a100 = fakeCard("a100", "80Gi", 1.0); // renter pays $1.25/h
const h100 = fakeCard("h100", "80Gi", 2.0);
const small = fakeCard("rtx3060ti", "8Gi", 0.1);

describe("estimate", () => {
  it("uses the A100 baseline on an A100 and prices it at the renter's price", () => {
    const e = estimateFor(a100, "images", 1000);
    expect(e.seconds).toBe(Math.ceil(A100_SECONDS_PER_SDXL_IMAGE * 1000));
    // 3500 s at $1.25/h
    expect(e.usd).toBeCloseTo((3500 / 3600) * 1.25, 5);
    expect(e.fits).toBe(true);
  });

  it("a faster card takes less time by its speed factor", () => {
    const a = estimateFor(a100, "tokens", 10);
    const h = estimateFor(h100, "tokens", 10);
    expect(h.seconds).toBe(Math.ceil(a.seconds / SPEED.h100));
  });

  it("says when the job does not fit in the card's memory", () => {
    expect(estimateFor(small, "images", 1).fits).toBe(false);
    expect(estimateFor(small, "tokens", 1).fits).toBe(false);
    expect(estimateFor(fakeCard("rtx4090", "24Gi", 0.3), "tokens", 1).fits).toBe(true);
  });

  it("refuses bad amounts and unknown cards with a plain message", () => {
    expect(() => estimateFor(a100, "images", 0)).toThrow(UserError);
    expect(() => estimateFor(a100, "images", Number.NaN)).toThrow(/more than zero/);
    expect(() => estimateFor(a100, "nope" as never, 1)).toThrow(/Pick a job/);
    expect(() => estimateFor(fakeCard("zz9", "16Gi", 1), "audio", 1)).toThrow(/no speed figures/);
  });

  it("looks the card up on an injected market", async () => {
    const m = async () => ({ cards: [a100, h100] });
    expect((await estimate("h100/80Gi", "audio", 2, m)).seconds).toBeGreaterThan(0);
    await expect(estimate("t4/16Gi", "audio", 2, m)).rejects.toThrow(/isn't on the market/);
  });

  it("has a speed for every card named in the brief", () => {
    for (const k of ["a100", "h100", "pro6000se", "rtx4090", "rtx3090", "rtx4000ada", "v100", "t4", "rtx3060ti", "rtx5090", "b300", "p40"])
      expect(SPEED[k]).toBeGreaterThan(0);
  });
});
