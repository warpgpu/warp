// The SOL/USD price at the moment a payment landed.
//
// 1. Pyth's SOL/USD price account on Solana, when its publish time is within
//    15 seconds of the block time (the usual case: we credit seconds after
//    the payment lands). The account holds today's price, so a wider window
//    would let a payer wait and pick the better price.
// 2. Coinbase's one-minute candle that contains the block time (for a payment
//    we only find later).
// 3. Jupiter's current price, only when the block is less than five minutes old.
// An old payment is never valued at today's price.

export const PYTH_SOL_USD_ACCOUNT = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
const PYTH_SOL_USD_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const SOL_MINT = "So11111111111111111111111111111111111111112";
const NEAR_S = 15;

/** Reads a Pyth PriceUpdateV2 account. Returns null when the layout or feed is not what we expect. */
export function parsePythPriceUpdate(data: Uint8Array): { price: number; publishTime: number } | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8 + 32; // discriminator, write authority
  if (data.length < o + 2) return null;
  const level = data[o];
  o += level === 0 ? 2 : 1; // Partial { num_signatures } or Full
  if (data.length < o + 32 + 8 + 8 + 4 + 8) return null;
  const feed = Buffer.from(data.subarray(o, o + 32)).toString("hex");
  if (feed !== PYTH_SOL_USD_FEED) return null;
  o += 32;
  const price = view.getBigInt64(o, true);
  const expo = view.getInt32(o + 16, true);
  const publishTime = Number(view.getBigInt64(o + 20, true));
  const value = Number(price) * 10 ** expo;
  return value > 0 ? { price: value, publishTime } : null;
}

async function pythOnChain(rpc: string, fetcher: typeof fetch) {
  const r = await fetcher(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [PYTH_SOL_USD_ACCOUNT, { encoding: "base64", commitment: "confirmed" }] }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  const j = (await r.json()) as { result?: { value?: { data: [string, string] } } };
  const b64 = j.result?.value?.data?.[0];
  return b64 ? parsePythPriceUpdate(Buffer.from(b64, "base64")) : null;
}

async function coinbaseMinute(blockTime: number, fetcher: typeof fetch) {
  const start = new Date((blockTime - (blockTime % 60)) * 1000).toISOString();
  const end = new Date((blockTime - (blockTime % 60) + 60) * 1000).toISOString();
  const r = await fetcher(`https://api.exchange.coinbase.com/products/SOL-USD/candles?granularity=60&start=${start}&end=${end}`, {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!r.ok) return null;
  const rows = (await r.json()) as [number, number, number, number, number, number][];
  const c = rows.find((x) => x[0] <= blockTime && blockTime < x[0] + 60);
  return c ? (c[3] + c[4]) / 2 : null; // open and close of that minute
}

export async function solUsdAt(blockTime: number, rpc: string, fetcher: typeof fetch = fetch): Promise<{ price: number; source: string }> {
  try {
    const p = await pythOnChain(rpc, fetcher);
    if (p && Math.abs(p.publishTime - blockTime) <= NEAR_S) return { price: p.price, source: `pyth@${p.publishTime}` };
  } catch {}
  try {
    const c = await coinbaseMinute(blockTime, fetcher);
    if (c && c > 0) return { price: c, source: `coinbase-1m@${blockTime - (blockTime % 60)}` };
  } catch {}
  if (Date.now() / 1000 - blockTime < 300) {
    try {
      const r = await fetcher(`https://lite-api.jup.ag/price/v3?ids=${SOL_MINT}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
      const j = (await r.json()) as Record<string, { usdPrice?: number }>;
      const price = j[SOL_MINT]?.usdPrice;
      if (price && price > 0) return { price, source: "jupiter-now" };
    } catch {}
  }
  throw new Error("No SOL price for that moment yet. The top-up stays open and is checked again.");
}

/** The current SOL price, for quoting how many lamports a dollar amount needs. */
export async function solUsdNow(rpc: string, fetcher: typeof fetch = fetch): Promise<number> {
  return (await solUsdAt(Math.floor(Date.now() / 1000), rpc, fetcher)).price;
}
