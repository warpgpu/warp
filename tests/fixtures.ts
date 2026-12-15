import { Keypair } from "@solana/web3.js";
import type { Sql } from "@/lib/db";
import type { Card } from "@/lib/market/gpus";
import { userPricePerHour } from "@/lib/money";

/** A market card with a given Akash list price in dollars per hour. */
export function fakeCard(model: string, ram: string, listUsd: number, available = 3, memoryGb = parseInt(ram, 10)): Card {
  const list = BigInt(Math.round(listUsd * 1e6));
  return {
    key: `${model}/${ram}`, model, ram, name: `${model.toUpperCase()} ${memoryGb}GB`, memoryGb, iface: "pcie",
    available, total: available + 2, listMicroPerHour: list, minMicroPerHour: list,
    priceMicroPerHour: userPricePerHour(list, false), holderMicroPerHour: userPricePerHour(list, true),
  };
}

export async function newWallet(sql: Sql): Promise<string> {
  const w = Keypair.generate().publicKey.toBase58();
  await sql`INSERT INTO accounts (wallet) VALUES (${w})`;
  return w;
}

export async function addMachine(sql: Sql, w: string, m: {
  model?: string; ram?: string; status: string; dry?: boolean; createdAt: Date; readyAt?: Date | null; stoppedAt?: Date | null;
  perHour?: bigint; spent?: bigint; note?: string | null;
}): Promise<string> {
  const id = `m_${Math.random().toString(16).slice(2, 14)}`;
  await sql`INSERT INTO machines (id, wallet, gpu_model, gpu_ram, setup, status, dry, micro_per_hour, list_micro_per_hour, created_at, ready_at, stopped_at, spent_micro, note)
    VALUES (${id}, ${w}, ${m.model ?? "a100"}, ${m.ram ?? "80Gi"}, 'jupyter', ${m.status}, ${m.dry ?? false}, ${(m.perHour ?? 3_600_000n).toString()}, 2880000,
      ${m.createdAt}, ${m.readyAt ?? null}, ${m.stoppedAt ?? null}, ${(m.spent ?? 0n).toString()}, ${m.note ?? null})`;
  return id;
}
