import { db } from "@/lib/db";
import { body, handle, HttpError, json } from "@/lib/api";
import { isWallet, startSignIn } from "@/lib/auth/siws";
import { config, siteHost } from "@/lib/config";

export const POST = handle(async (req: Request) => {
  const { wallet } = await body<{ wallet?: string }>(req);
  if (!isWallet(wallet)) throw new HttpError(400, "That is not a Solana address.");
  const r = await startSignIn(db(), wallet, siteHost(), config.siteUrl);
  return json(r);
});
