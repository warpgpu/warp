import { db } from "@/lib/db";
import { handle, json } from "@/lib/api";
import { status } from "@/lib/stats";

/** Public: launch mode, last billing and price-record times, Akash feed health, treasury address. */
export const GET = handle(async () => json(await status(db())));
