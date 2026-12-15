import { db } from "@/lib/db";
import { handle, HttpError, json, requireWallet } from "@/lib/api";
import { advance } from "@/lib/machines";
import { bill } from "@/lib/billing/meter";
import { machineJson, type MachinePublicRow } from "@/lib/views";

/** One machine. Moves it forward if it is starting and bills it if it is running. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const wallet = await requireWallet();
  const { id } = await ctx.params;
  const sql = db();
  const [own] = await sql<{ wallet: string; status: string }[]>`SELECT wallet, status FROM machines WHERE id = ${id}`;
  if (!own || own.wallet !== wallet) throw new HttpError(404, "No such machine on this account.");
  if (own.status === "starting") await advance(sql, id);
  if (own.status === "running") {
    const r = await bill(sql, id);
    if (r?.stopReason) {
      const { stopMachine, STOP_NOTES } = await import("@/lib/machines");
      await stopMachine(sql, id, STOP_NOTES[r.stopReason]);
    }
  }
  const [m] = await sql<MachinePublicRow[]>`SELECT * FROM machines WHERE id = ${id}`;
  return json({ machine: machineJson(m), now: new Date() });
});
