// The GPU market, from Akash's public price feed. Each card is a model plus
// its memory size (an A100 comes in 40 and 80 GB, priced apart).
import { userPricePerHour, usdToMicro } from "@/lib/money";

export const FEED = "https://console-api.akash.network/v1/gpu-prices";

export interface Card {
  key: string; // "a100/80Gi"
  model: string; // Akash model id: "a100"
  ram: string; // "80Gi"
  name: string; // "A100 80GB"
  memoryGb: number;
  iface: string;
  available: number;
  total: number;
  listMicroPerHour: bigint; // Akash weighted average
  minMicroPerHour: bigint;
  priceMicroPerHour: bigint; // what a renter pays, before any holder discount
  holderMicroPerHour: bigint;
}

interface FeedModel {
  vendor: string;
  model: string;
  ram: string;
  interface: string;
  availability: { total: number; available: number };
  price: { weightedAverage: number | null; min: number | null } | null;
}

const NAMES: Record<string, string> = {
  a100: "A100", h100: "H100", h200: "H200", b200: "B200", b300: "B300", l40s: "L40S", t4: "T4", p40: "P40", p4: "P4",
  v100: "V100", rtx3090: "RTX 3090", rtx3090ti: "RTX 3090 Ti", rtx4090: "RTX 4090", rtx5090: "RTX 5090",
  rtx4080: "RTX 4080", rtx3060: "RTX 3060", rtx3060ti: "RTX 3060 Ti", rtx4000ada: "RTX 4000 Ada", rtx5000: "RTX 5000",
  pro6000se: "RTX PRO 6000", pro6000we: "RTX PRO 6000 WE", m4000: "Quadro M4000",
};

export function cardName(model: string, ram: string): string {
  const base = NAMES[model] ?? model.toUpperCase();
  return `${base} ${parseInt(ram, 10)}GB`;
}

/** Turns the raw feed into cards. Cards without a price are left out. */
export function toCards(feed: { models: FeedModel[] }): Card[] {
  return feed.models
    .filter((m) => m.vendor === "nvidia" && m.price?.weightedAverage != null && m.price.weightedAverage > 0)
    .map((m) => {
      const list = usdToMicro(m.price!.weightedAverage!);
      return {
        key: `${m.model}/${m.ram}`,
        model: m.model,
        ram: m.ram,
        name: cardName(m.model, m.ram),
        memoryGb: parseInt(m.ram, 10),
        iface: m.interface,
        available: m.availability.available,
        total: m.availability.total,
        listMicroPerHour: list,
        minMicroPerHour: usdToMicro(m.price!.min ?? m.price!.weightedAverage!),
        priceMicroPerHour: userPricePerHour(list, false),
        holderMicroPerHour: userPricePerHour(list, true),
      };
    })
    .reduce<Card[]>((out, c) => {
      // The same model and memory can come as two rows (PCIe and SXM). Akash orders can't pick
      // between them, so they are one card: counts added, and the higher price, so we never
      // quote below what a provider may ask.
      const same = out.find((o) => o.key === c.key);
      if (!same) return [...out, c];
      same.available += c.available;
      same.total += c.total;
      if (c.listMicroPerHour > same.listMicroPerHour) {
        same.listMicroPerHour = c.listMicroPerHour;
        same.priceMicroPerHour = c.priceMicroPerHour;
        same.holderMicroPerHour = c.holderMicroPerHour;
      }
      if (c.minMicroPerHour < same.minMicroPerHour) same.minMicroPerHour = c.minMicroPerHour;
      if (same.iface !== c.iface) same.iface = `${same.iface}/${c.iface}`;
      return out;
    }, [])
    .sort((a, b) => b.memoryGb - a.memoryGb || Number(a.listMicroPerHour - b.listMicroPerHour));
}

let cache: { at: number; cards: Card[]; totals: { total: number; available: number } } | null = null;

/** The market, cached for two minutes. */
export async function market(fetcher: typeof fetch = fetch) {
  if (cache && Date.now() - cache.at < 120_000) return cache;
  const r = await fetcher(FEED, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!r.ok) {
    if (cache) return cache;
    throw new Error(`The Akash price feed answered ${r.status}.`);
  }
  const j = (await r.json()) as { models: FeedModel[]; availability: { total: number; available: number } };
  cache = { at: Date.now(), cards: toCards(j), totals: j.availability };
  return cache;
}

export async function cardByKey(key: string) {
  const m = await market();
  return m.cards.find((c) => c.key === key) ?? null;
}

/** JSON-safe card for APIs (bigints as numbers of micro-dollars and as dollars). */
export function cardJson(c: Card) {
  return {
    key: c.key, name: c.name, model: c.model, memoryGb: c.memoryGb, interface: c.iface,
    available: c.available, total: c.total,
    usdPerHour: Number(c.priceMicroPerHour) / 1e6,
    usdPerSecond: Number(c.priceMicroPerHour) / 3.6e9,
    holderUsdPerHour: Number(c.holderMicroPerHour) / 1e6,
    akashUsdPerHour: Number(c.listMicroPerHour) / 1e6,
  };
}
