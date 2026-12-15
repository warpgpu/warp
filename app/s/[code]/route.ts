import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// Share links point at whatever runs on a machine, and die when it stops.
export async function GET(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  const { code } = await ctx.params;
  const [m] = await db()<{ url: string | null; setup: string; status: string }[]>`
    SELECT url, setup, status FROM machines WHERE share_code = ${code}`;
  if (!m) return new NextResponse("No share link with this code.", { status: 404 });
  if (m.status !== "running" || !m.url || m.setup === "ssh") return new NextResponse("This share link has ended: the machine behind it was stopped.", { status: 410 });
  // Jupyter links carry the login token; share the bare address instead.
  const target = m.setup === "jupyter" ? m.url.replace(/\/lab\?token=.*$/, "/") : m.url;
  return NextResponse.redirect(target, 302);
}
