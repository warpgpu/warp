import { db } from "@/lib/db";
import { handle, json, requireWallet } from "@/lib/api";
import { cancelOrder, orderJson } from "@/lib/orders";

export const DELETE = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  return json({ order: orderJson(await cancelOrder(db(), wallet, id)) });
});
