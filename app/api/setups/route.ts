import { db } from "@/lib/db";
import { body, handle, json, requireWallet } from "@/lib/api";
import { listSaved, savedJson, saveSetup, type SaveInput } from "@/lib/saved";

export const GET = handle(async () => {
  const wallet = await requireWallet();
  return json({ setups: (await listSaved(db(), wallet)).map(savedJson) });
});

export const POST = handle(async (req: Request) => {
  const wallet = await requireWallet();
  const b = await body<Partial<SaveInput>>(req);
  const s = await saveSetup(db(), wallet, {
    name: String(b.name ?? ""),
    card: String(b.card ?? ""),
    setup: String(b.setup ?? ""),
    capMinutes: b.capMinutes ?? null,
    image: b.image ?? null,
    port: b.port ?? null,
  });
  return json({ setup: savedJson(s) }, 201);
});
