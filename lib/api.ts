// Shared bits for route handlers: who is calling, JSON replies, errors.
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { walletForApiKey, walletForSession } from "@/lib/auth/siws";
import { UserError } from "@/lib/machines";

export const SESSION_COOKIE = "warp_session";

/** The caller's wallet from the session cookie or an API key (Authorization: Bearer warp_...). */
export async function caller(): Promise<string | null> {
  const sql = db();
  const h = await headers();
  const auth = h.get("authorization");
  if (auth?.startsWith("Bearer ")) return walletForApiKey(sql, auth.slice(7).trim());
  const c = await cookies();
  return walletForSession(sql, c.get(SESSION_COOKIE)?.value);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function requireWallet(): Promise<string> {
  const w = await caller();
  if (!w) throw new HttpError(401, "Connect your wallet and sign in first.");
  return w;
}

/** JSON with bigints written as strings. */
export function json(data: unknown, status = 200) {
  return new NextResponse(JSON.stringify(data, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Wraps a handler: known errors become 4xx with their message, others a plain 500. */
export function handle<A extends unknown[]>(fn: (...a: A) => Promise<Response>) {
  return async (...a: A): Promise<Response> => {
    try {
      return await fn(...a);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof UserError) return json({ error: e.message }, 400);
      console.error(e);
      return json({ error: "Something went wrong on our side. Nothing was charged for it." }, 500);
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  // A JSON content type can't be sent by a plain cross-site form.
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) throw new HttpError(415, "Send JSON with content-type: application/json.");
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Send a JSON body.");
  }
}
