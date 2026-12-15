import { db } from "@/lib/db";
import { handle, json, requireWallet } from "@/lib/api";
import { revokeKey } from "@/lib/keys";

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ prefix: string }> }) => {
  const wallet = await requireWallet();
  const { prefix } = await ctx.params;
  await revokeKey(db(), wallet, decodeURIComponent(prefix));
  return json({ revoked: true });
});
