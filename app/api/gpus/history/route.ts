import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/api";
import { historyFor } from "@/lib/history";

/** Public: hourly price points for one card. ?key=a100/80Gi&days=7 */
export const GET = handle(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const key = q.get("key") ?? "";
  if (!/^[a-z0-9]{1,20}\/\d{1,4}Gi$/.test(key)) throw new HttpError(400, "Give a card key, for example ?key=a100/80Gi.");
  const days = Number(q.get("days") ?? 7);
  const points = await historyFor(db(), key, days);
  return json({
    key,
    points: points.map((p) => ({ at: p.at, akashUsdPerHour: Number(p.listMicro) / 1e6, available: p.available, total: p.total })),
  });
});
