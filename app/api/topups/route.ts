import { db } from "@/lib/db";
import { body, handle, HttpError, json, requireWallet } from "@/lib/api";
import { createTopup } from "@/lib/pay/topup";

/** Starts a top-up: returns the reference key, treasury and exact amount to send. */
export const POST = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const b = await body<{ token?: string; usd?: number }>(req);
  if (b.token !== "SOL" && b.token !== "USDC") throw new HttpError(400, "Pay with SOL or USDC.");
  const usd = Number(b.usd);
  if (!Number.isFinite(usd)) throw new HttpError(400, "Say how many dollars to add.");
  try {
    return json(await createTopup(db(), wallet, b.token, usd));
  } catch (e) {
    throw new HttpError(400, e instanceof Error ? e.message : "Couldn't start the top-up.");
  }
});
