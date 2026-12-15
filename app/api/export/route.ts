import { db } from "@/lib/db";
import { handle, HttpError, requireWallet } from "@/lib/api";
import { ledgerCsv, rentalsCsv } from "@/lib/export";

/** The caller's rentals or ledger as CSV. ?kind=rentals|ledger */
export const GET = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const kind = new URL(req.url).searchParams.get("kind") ?? "rentals";
  if (kind !== "rentals" && kind !== "ledger") throw new HttpError(400, "Pick ?kind=rentals or ?kind=ledger.");
  const csv = kind === "rentals" ? await rentalsCsv(db(), wallet) : await ledgerCsv(db(), wallet);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="warp-${kind}-${day}.csv"`,
      "cache-control": "no-store",
    },
  });
});
