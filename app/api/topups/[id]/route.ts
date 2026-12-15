import { db } from "@/lib/db";
import { handle, HttpError, json, requireWallet } from "@/lib/api";
import { checkTopup } from "@/lib/pay/topup";

/** Looks for the payment on chain and credits it once. Safe to call as often as you like. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  const sql = db();
  const [t] = await sql<{ wallet: string }[]>`SELECT wallet FROM topups WHERE id = ${id}`;
  if (!t || t.wallet !== wallet) throw new HttpError(404, "No such top-up on this account.");
  return json(await checkTopup(sql, id));
});
