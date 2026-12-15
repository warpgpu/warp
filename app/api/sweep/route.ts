import { timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { handle, HttpError, json } from "@/lib/api";
import { config } from "@/lib/config";
import { sweep } from "@/lib/machines";

/** Called by cron every few minutes with the sweep secret. */
export const POST = handle(async (req: Request) => {
  const given = Buffer.from(req.headers.get("x-sweep-secret") ?? "");
  const want = Buffer.from(config.sweepSecret);
  if (!want.length || given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, "Wrong sweep secret.");
  return json(await sweep(db()));
});
