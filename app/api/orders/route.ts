import { db } from "@/lib/db";
import { body, handle, json, requireWallet } from "@/lib/api";
import { listOrders, orderJson, placeOrder, type PlaceInput } from "@/lib/orders";

export const GET = handle(async () => {
  const wallet = await requireWallet();
  return json({ orders: (await listOrders(db(), wallet)).map(orderJson) });
});

/** Places a limit order (rent when the price drops) or a price alert. */
export const POST = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const b = await body<Partial<PlaceInput>>(req);
  const o = await placeOrder(db(), wallet, {
    kind: b.kind as PlaceInput["kind"],
    card: String(b.card ?? ""),
    maxUsdPerHour: Number(b.maxUsdPerHour),
    setup: b.setup ?? null,
    capMinutes: b.capMinutes ?? null,
    hours: b.hours ?? null,
    webhook: b.webhook ?? null,
  });
  return json({ order: orderJson(o) }, 201);
});
