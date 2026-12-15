import { db } from "@/lib/db";
import { handle, json } from "@/lib/api";
import { liveBoard } from "@/lib/stats";

/** Public: machines running now by card, seconds billed, rentals so far. Real and dry apart. */
export const GET = handle(async () => json(await liveBoard(db())));
