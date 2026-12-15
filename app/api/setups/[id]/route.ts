import { db } from "@/lib/db";
import { handle, json, requireWallet } from "@/lib/api";
import { deleteSaved } from "@/lib/saved";

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  await deleteSaved(db(), wallet, id);
  return json({ deleted: true });
});
