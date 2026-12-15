// What a machine looks like to its owner and to the public.
import { cardName } from "@/lib/market/gpus";
import { setupById } from "@/lib/setups";

export interface MachinePublicRow {
  id: string;
  wallet: string;
  gpu_model: string;
  gpu_ram: string | null;
  setup: string;
  status: string;
  dry: boolean;
  micro_per_hour: bigint;
  cap_seconds: number | null;
  cap_micro: bigint | null;
  spent_micro: bigint;
  created_at: Date;
  ready_at: Date | null;
  stopped_at: Date | null;
  url: string | null;
  access: string | null;
  note: string | null;
  share_code: string | null;
  akash: { chain?: { dseq?: string; provider?: string } } | null;
}

/** For the owner: everything including the URL and how to get in. */
export function machineJson(m: MachinePublicRow) {
  return {
    id: m.id,
    card: `${m.gpu_model}/${m.gpu_ram ?? ""}`,
    cardName: cardName(m.gpu_model, m.gpu_ram ?? "0Gi"),
    setup: m.setup,
    setupName: setupById(m.setup)?.name ?? m.setup,
    status: m.status,
    dry: m.dry,
    microPerHour: m.micro_per_hour,
    capSeconds: m.cap_seconds,
    capMicro: m.cap_micro,
    spentMicro: m.spent_micro,
    createdAt: m.created_at,
    readyAt: m.ready_at,
    stoppedAt: m.stopped_at,
    url: m.status === "running" ? m.url : null,
    access: m.status === "running" ? m.access : null,
    note: m.note,
    shareCode: m.status === "running" ? m.share_code : null,
    akash: m.akash?.chain?.dseq ? { dseq: m.akash.chain.dseq, provider: m.akash.chain.provider ?? null } : null,
  };
}
