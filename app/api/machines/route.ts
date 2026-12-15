import { db } from "@/lib/db";
import { body, handle, json, requireWallet } from "@/lib/api";
import { startMachine, advance, DRY_READY_MS, type StartInput } from "@/lib/machines";
import { machineJson, type MachinePublicRow } from "@/lib/views";

export const GET = handle(async () => {
  const wallet = await requireWallet();
  const rows = await db()<MachinePublicRow[]>`SELECT * FROM machines WHERE wallet = ${wallet} ORDER BY created_at DESC LIMIT 100`;
  return json({ machines: rows.map(machineJson) });
});

/** Rents a machine. Billing starts only when it answers. */
export const POST = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const b = await body<Partial<StartInput>>(req);
  const sql = db();
  const r = await startMachine(sql, wallet, {
    card: String(b.card ?? ""),
    setup: (b.setup ?? "jupyter") as StartInput["setup"],
    capMinutes: b.capMinutes != null ? Number(b.capMinutes) : null,
    capUsd: b.capUsd != null ? Number(b.capUsd) : null,
    image: b.image ? String(b.image).trim() : undefined,
    port: b.port != null ? Number(b.port) : undefined,
    sshKey: b.sshKey ? String(b.sshKey).trim() : undefined,
  });
  void advance(sql, r.id).catch(() => {});
  // A dry machine is ready after a few seconds even if nobody polls it.
  if (r.dry) setTimeout(() => void advance(sql, r.id).catch(() => {}), DRY_READY_MS + 500).unref?.();
  return json(r, 201);
});
