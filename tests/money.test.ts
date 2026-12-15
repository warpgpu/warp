import { describe, expect, it } from "vitest";
import { costOfSeconds, formatUsd, owedFor, secondsFor, usdToMicro, userPricePerHour } from "@/lib/money";

describe("money", () => {
  it("adds the 25% markup, and 15% for holders, rounding up", () => {
    const a100 = usdToMicro(1.67);
    expect(userPricePerHour(a100, false)).toBe(2_087_500n);
    expect(userPricePerHour(a100, true)).toBe(1_920_500n);
    expect(userPricePerHour(3n, false)).toBe(4n); // 3.75 rounds up
  });

  it("bills to the millisecond and rounds down", () => {
    const start = new Date("2026-12-15T12:00:00Z");
    const perHour = 2_087_500n;
    expect(owedFor(perHour, start, new Date(start.getTime() + 3_600_000))).toBe(perHour);
    expect(owedFor(perHour, start, new Date(start.getTime() + 1000))).toBe(579n); // 579.86 -> 579
    expect(owedFor(perHour, start, new Date(start.getTime() - 5000))).toBe(0n);
  });

  it("prices seconds and credit both ways", () => {
    expect(costOfSeconds(3_600_000n, 1)).toBe(1000n);
    expect(secondsFor(1_000_000n, 3_600_000n)).toBe(1000);
  });

  it("formats micro-dollars", () => {
    expect(formatUsd(2_087_500n)).toBe("$2.08");
    expect(formatUsd(579n, 6)).toBe("$0.000579");
    expect(formatUsd(-1_500_000n)).toBe("-$1.50");
  });
});
