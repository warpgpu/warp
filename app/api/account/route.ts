import { db } from "@/lib/db";
import { handle, json, requireWallet } from "@/lib/api";
import { balanceOf } from "@/lib/billing/ledger";
import { bill } from "@/lib/billing/meter";
import { isHolder } from "@/lib/holders";
import { config } from "@/lib/config";
import { machineJson, type MachinePublicRow } from "@/lib/views";

// Loading the account bills the caller's running machines first, so the
// balance on screen is never stale.
export const GET = handle(async () => {
  const wallet = await requireWallet();
  const sql = db();
  const live = await sql<{ id: string }[]>`SELECT id FROM machines WHERE wallet = ${wallet} AND status = 'running'`;
  for (const m of live) await bill(sql, m.id);
  const [acct] = await sql<{ test_credit: boolean; created_at: Date }[]>`SELECT test_credit, created_at FROM accounts WHERE wallet = ${wallet}`;
  const machines = await sql<MachinePublicRow[]>`SELECT * FROM machines WHERE wallet = ${wallet} ORDER BY created_at DESC LIMIT 50`;
  const [tot] = await sql<{ all_time: bigint; month: bigint }[]>`
    SELECT coalesce(sum(-delta_micro), 0)::bigint AS all_time,
           coalesce(sum(-delta_micro) FILTER (WHERE at >= date_trunc('month', now())), 0)::bigint AS month
    FROM ledger WHERE wallet = ${wallet} AND kind = 'charge'`;
  const byCard = await sql<{ card: string; micro: bigint }[]>`
    SELECT gpu_model || '/' || coalesce(gpu_ram, '') AS card, sum(spent_micro)::bigint AS micro
    FROM machines WHERE wallet = ${wallet} GROUP BY 1 ORDER BY 2 DESC LIMIT 5`;
  const topups = await sql`SELECT id, token, amount_atoms, status, signature, credit_micro, created_at, credited_at FROM topups WHERE wallet = ${wallet} ORDER BY created_at DESC LIMIT 20`;
  return json({
    wallet,
    mode: config.mode,
    balanceMicro: await balanceOf(sql, wallet),
    testCredit: acct?.test_credit ?? false,
    holder: await isHolder(wallet).catch(() => false),
    spend: { allTimeMicro: tot.all_time, monthMicro: tot.month, byCard },
    machines: machines.map(machineJson),
    topups,
  });
});
