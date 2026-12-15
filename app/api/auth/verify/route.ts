import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { body, handle, HttpError, json, SESSION_COOKIE } from "@/lib/api";
import { finishSignIn } from "@/lib/auth/siws";
import { config, siteHost } from "@/lib/config";
import { grantDryCredit } from "@/lib/machines";

export const POST = handle(async (req: Request) => {
  const b = await body<{ wallet?: string; nonce?: string; signature?: string }>(req);
  if (!b.wallet || !b.nonce || !b.signature) throw new HttpError(400, "Missing wallet, nonce or signature.");
  const sql = db();
  let session;
  try {
    session = await finishSignIn(sql, { wallet: b.wallet, nonce: b.nonce, signature: b.signature, domain: siteHost(), uri: config.siteUrl });
  } catch (e) {
    throw new HttpError(401, e instanceof Error ? e.message : "Sign-in failed.");
  }
  const granted = await grantDryCredit(sql, b.wallet);
  (await cookies()).set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    secure: config.siteUrl.startsWith("https://"),
    sameSite: "lax",
    path: "/",
    expires: session.expires,
  });
  return json({ wallet: b.wallet, testCreditGranted: granted });
});
