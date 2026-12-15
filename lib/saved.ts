// Saved setups: a named card + setup + time limit, to rent again in one click.
import { randomBytes } from "node:crypto";
import type { Sql } from "@/lib/db";
import { UserError } from "@/lib/machines";
import { setupById, validImage } from "@/lib/setups";

export const MAX_SAVED = 30;
const KEY_RE = /^[a-z0-9]{1,20}\/\d{1,4}Gi$/;

export interface SavedRow {
  id: string;
  wallet: string;
  name: string;
  gpu_key: string;
  setup: string;
  cap_seconds: number | null;
  image: string | null;
  port: number | null;
  created_at: Date;
}

export interface SaveInput {
  name: string;
  card: string;
  setup: string;
  capMinutes?: number | null;
  image?: string | null;
  port?: number | null;
}

export async function saveSetup(sql: Sql, wallet: string, input: SaveInput): Promise<SavedRow> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 60) throw new UserError("Give the setup a name of 1 to 60 characters.");
  if (typeof input.card !== "string" || !KEY_RE.test(input.card)) throw new UserError("Pick a card, for example a100/80Gi.");
  // SSH keys are not saved: paste the key when you rent.
  if (!setupById(input.setup) || input.setup === "ssh") throw new UserError("Pick a setup: jupyter, desktop, comfyui, openwebui or custom.");
  let capSeconds: number | null = null;
  if (input.capMinutes != null) {
    const cap = Number(input.capMinutes);
    if (!Number.isFinite(cap) || cap < 1 || cap > 7 * 24 * 60) throw new UserError("Set a time limit from 1 minute to 7 days, or none.");
    capSeconds = Math.round(cap * 60);
  }
  let image: string | null = null;
  let port: number | null = null;
  if (input.setup === "custom") {
    image = typeof input.image === "string" ? input.image.trim() : "";
    port = Number(input.port);
    if (!validImage(image) || !Number.isInteger(port) || port < 1 || port > 65535) throw new UserError("Give a public image name and the port it serves.");
  }
  const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM setups_saved WHERE wallet = ${wallet}`;
  if (n >= MAX_SAVED) throw new UserError(`You can save ${MAX_SAVED} setups. Delete one first.`);
  const id = `s_${randomBytes(6).toString("hex")}`;
  const [row] = await sql<SavedRow[]>`
    INSERT INTO setups_saved (id, wallet, name, gpu_key, setup, cap_seconds, image, port)
    VALUES (${id}, ${wallet}, ${name}, ${input.card}, ${input.setup}, ${capSeconds}, ${image}, ${port})
    RETURNING *`;
  return row;
}

export async function listSaved(sql: Sql, wallet: string): Promise<SavedRow[]> {
  return sql<SavedRow[]>`SELECT * FROM setups_saved WHERE wallet = ${wallet} ORDER BY created_at DESC`;
}

export async function deleteSaved(sql: Sql, wallet: string, id: string): Promise<void> {
  const rows = await sql`DELETE FROM setups_saved WHERE id = ${id} AND wallet = ${wallet} RETURNING id`;
  if (rows.length === 0) throw new UserError("No saved setup with that id on this account.");
}

export function savedJson(s: SavedRow) {
  return { id: s.id, name: s.name, card: s.gpu_key, setup: s.setup, capMinutes: s.cap_seconds != null ? s.cap_seconds / 60 : null, image: s.image, port: s.port, createdAt: s.created_at };
}
