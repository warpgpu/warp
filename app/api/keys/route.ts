import { db } from "@/lib/db";
import { body, handle, json, requireWallet } from "@/lib/api";
import { listKeys, newKey } from "@/lib/keys";

export const GET = handle(async () => {
  const wallet = await requireWallet();
  const keys = await listKeys(db(), wallet);
  return json({ keys: keys.map((k) => ({ prefix: k.prefix, label: k.label, createdAt: k.created_at })) });
});

/** Creates an API key. The full key is in this reply only: it is never shown again. */
export const POST = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const b = await body<{ label?: string }>(req).catch(() => ({}) as { label?: string });
  const k = await newKey(db(), wallet, b.label);
  return json({ ...k, note: "Copy this key now. We keep only its hash, so it can't be shown again." }, 201);
});
