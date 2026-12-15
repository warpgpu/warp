// Money on Warp is counted in micro-dollars (1 USD = 1_000_000 micro) and kept
// in bigint so a long rental never loses a fraction of a cent to rounding.

export const MICRO = 1_000_000n;

/** The markup on top of the Akash list price, in basis points. */
export const MARKUP_BPS = 12_500n; // x1.25
/** The markup for wallets that hold $WARP. */
export const HOLDER_MARKUP_BPS = 11_500n; // x1.15

/** Dollars (a float from a price feed) to micro-dollars, rounded to the nearest micro. */
export function usdToMicro(usd: number): bigint {
  if (!Number.isFinite(usd) || usd < 0) throw new Error(`Not a price: ${usd}`);
  return BigInt(Math.round(usd * 1_000_000));
}

/** Micro-dollars to a display string such as "$2.09" or "$0.000581". */
export function formatUsd(micro: bigint, digits = 2): string {
  const neg = micro < 0n;
  const abs = neg ? -micro : micro;
  const whole = abs / MICRO;
  const frac = (abs % MICRO).toString().padStart(6, "0").slice(0, digits);
  return `${neg ? "-" : ""}$${whole}${digits > 0 ? "." + frac : ""}`;
}

/** What a renter pays per hour for a card whose Akash list price is `listMicroPerHour`. */
export function userPricePerHour(listMicroPerHour: bigint, holder: boolean): bigint {
  const bps = holder ? HOLDER_MARKUP_BPS : MARKUP_BPS;
  // Round up so the markup is never less than the stated percentage.
  return (listMicroPerHour * bps + 9_999n) / 10_000n;
}

/**
 * Everything owed for a machine that has run from `readyAt` to `until`, at
 * `microPerHour`. Billing is to the millisecond and rounded down, so the
 * renter is never charged for time that has not passed.
 */
export function owedFor(microPerHour: bigint, readyAt: Date, until: Date): bigint {
  const ms = BigInt(Math.max(0, until.getTime() - readyAt.getTime()));
  return (microPerHour * ms) / 3_600_000n;
}

/** The cost of `seconds` at `microPerHour`, rounded down. */
export function costOfSeconds(microPerHour: bigint, seconds: number): bigint {
  return (microPerHour * BigInt(Math.floor(seconds * 1000))) / 3_600_000n;
}

/** How many whole seconds `credit` buys at `microPerHour`. */
export function secondsFor(credit: bigint, microPerHour: bigint): number {
  if (microPerHour <= 0n) return Number.POSITIVE_INFINITY;
  return Number((credit * 3600n) / microPerHour);
}
