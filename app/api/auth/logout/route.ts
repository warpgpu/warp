import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { handle, json, SESSION_COOKIE } from "@/lib/api";
import { sha256 } from "@/lib/auth/siws";

export const POST = handle(async () => {
  const c = await cookies();
  const t = c.get(SESSION_COOKIE)?.value;
  if (t) await db()`DELETE FROM sessions WHERE token_hash = ${sha256(t)}`;
  c.delete(SESSION_COOKIE);
  return json({ ok: true });
});
