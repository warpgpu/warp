import { db } from "@/lib/db";
import { body, handle, json, requireWallet } from "@/lib/api";
import { extendOrder, orderJson } from "@/lib/orders";

/** Keeps an open order open longer. Body: { hours } (default 24). Never more than 7 days from now. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  const b = await body<{ hours?: number }>(req);
  return json({ order: orderJson(await extendOrder(db(), wallet, id, b.hours ?? 24)) });
});
