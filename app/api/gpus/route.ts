import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/api";
import { cardJson, market } from "@/lib/market/gpus";
import { startRecord } from "@/lib/history";

/** Public: every card on the market, the market totals, and each card's start record. */
export const GET = handle(async () => {
  const m = await market().catch(() => {
    throw new HttpError(503, "The Akash price feed isn't answering. Try again in a minute.");
  });
  const record = await startRecord(db());
  const none = { starts: 0, ready: 0, medianSecondsToReady: null };
  return json({
    cards: m.cards.map((c) => ({ ...cardJson(c), startRecord: record[c.key] ?? { real: none, dry: none } })),
    totals: m.totals,
    at: new Date(m.at),
  });
});
