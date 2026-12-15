// Job estimates per card: "how long, and how much, would this job take on
// that GPU?" The UI labels every number from here "rough estimate".
//
// Each job has a baseline time on an A100 80GB. Each card has one speed
// factor relative to that A100. Time on a card = baseline / factor.
import { UserError } from "@/lib/machines";
import { costOfSeconds } from "@/lib/money";
import { market, type Card } from "@/lib/market/gpus";

export type JobKind = "images" | "audio" | "tokens" | "finetune";

// A100 80GB baselines. These are rough public-benchmark figures (community
// benchmarks of diffusers, faster-whisper, vLLM and kohya-style LoRA scripts),
// not measurements of our own. Real jobs vary with settings and software.
/** Seconds per SDXL image at 1024x1024, about 30 steps, batch 1. */
export const A100_SECONDS_PER_SDXL_IMAGE = 3.5;
/** Seconds to transcribe one hour of audio with Whisper large-v3 (about 30x real time). */
export const A100_SECONDS_PER_AUDIO_HOUR = 120;
/** Seconds per million output tokens from an 8B model, batched serving (about 2,500 tokens/s). */
export const A100_SECONDS_PER_MILLION_TOKENS = 400;
/** Seconds per SDXL LoRA training step at 1024px, batch 1. */
export const A100_SECONDS_PER_LORA_STEP = 0.8;

export const JOBS: Record<JobKind, { label: string; unit: string; baseline: number; memoryGb: number; max: number }> = {
  images: { label: "SDXL images (1024px)", unit: "images", baseline: A100_SECONDS_PER_SDXL_IMAGE, memoryGb: 10, max: 1_000_000 },
  audio: { label: "Whisper large-v3 transcription", unit: "hours of audio", baseline: A100_SECONDS_PER_AUDIO_HOUR, memoryGb: 10, max: 100_000 },
  tokens: { label: "8B model output", unit: "million tokens", baseline: A100_SECONDS_PER_MILLION_TOKENS, memoryGb: 20, max: 100_000 },
  finetune: { label: "SDXL LoRA training", unit: "steps", baseline: A100_SECONDS_PER_LORA_STEP, memoryGb: 16, max: 1_000_000 },
};

/** Speed relative to an A100 80GB (1.0 = same speed), by Akash model id. Rough. */
export const SPEED: Record<string, number> = {
  b300: 3.4,
  b200: 3.0,
  h200: 2.1,
  h100: 1.9,
  pro6000se: 1.4,
  pro6000we: 1.4,
  rtx5090: 1.3,
  a100: 1.0,
  l40s: 0.95,
  rtx4090: 0.85,
  rtx4080: 0.65,
  rtx3090ti: 0.6,
  rtx3090: 0.55,
  rtx5000: 0.55,
  v100: 0.45,
  rtx4000ada: 0.35,
  rtx3060ti: 0.3,
  rtx3060: 0.25,
  t4: 0.15,
  p40: 0.15,
  p4: 0.06,
  m4000: 0.05,
};

export interface Estimate {
  seconds: number;
  usd: number;
  fits: boolean;
}

export function isJob(s: unknown): s is JobKind {
  return typeof s === "string" && s in JOBS;
}

/** The estimate for one card. Pure: no network. */
export function estimateFor(card: Pick<Card, "model" | "memoryGb" | "priceMicroPerHour" | "name">, job: JobKind, amount: number): Estimate {
  const j = JOBS[job];
  if (!j) throw new UserError("Pick a job: images, audio, tokens or finetune.");
  if (!Number.isFinite(amount) || amount <= 0) throw new UserError(`Say how many ${j.unit}, more than zero.`);
  if (amount > j.max) throw new UserError(`That is more than ${j.max.toLocaleString("en-US")} ${j.unit}. Split the job.`);
  const speed = SPEED[card.model];
  if (!speed) throw new UserError(`We have no speed figures for the ${card.name} yet.`);
  const seconds = Math.ceil((j.baseline * amount) / speed);
  const usd = Number(costOfSeconds(card.priceMicroPerHour, seconds)) / 1e6;
  return { seconds, usd, fits: card.memoryGb >= j.memoryGb };
}

/** The estimate for a card on the market now, by key ("a100/80Gi"). */
export async function estimate(cardKey: string, job: JobKind, amount: number, getMarket: () => Promise<{ cards: Card[] }> = market): Promise<Estimate> {
  const card = (await getMarket()).cards.find((c) => c.key === cardKey);
  if (!card) throw new UserError("That card isn't on the market right now.");
  return estimateFor(card, job, amount);
}
