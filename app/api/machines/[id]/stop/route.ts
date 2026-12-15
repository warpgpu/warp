import { db } from "@/lib/db";
import { handle, HttpError, json, requireWallet } from "@/lib/api";
import { stopMachine, STOP_NOTES } from "@/lib/machines";
import { balanceOf } from "@/lib/billing/ledger";

/** Stops a machine: bills it to this second, ends the rental, keeps the rest of the credit. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  const sql = db();
  const r = await stopMachine(sql, id, STOP_NOTES.user, wallet);
  if (!r) throw new HttpError(409, "That machine isn't running on this account.");
  return json({ stopped: true, spentMicro: r.spent, balanceMicro: await balanceOf(sql, wallet) });
});
