import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { serverIdentity } from "@/app/lib/auth";

/**
 * Mints a short-lived token the Relay Village (PartyKit) room trusts.
 *
 * The handle is taken from the real server session via serverIdentity() — the
 * client cannot choose who it connects as. We HMAC-sign `{ h, exp }` with the
 * shared VILLAGE_TOKEN_SECRET; the PartyKit server verifies the same way. This
 * is the one bridge between Relay auth (Clerk/demo) and the realtime room.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TTL_SECONDS = 120;

const b64url = (buf: Buffer) =>
  buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function POST(req: NextRequest) {
  const secret = process.env.VILLAGE_TOKEN_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "village not configured" }, { status: 503 });
  }

  let body: { me?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body is fine in demo mode */
  }

  const handle = await serverIdentity(body.me);
  if (!handle) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const payload = b64url(
    Buffer.from(
      JSON.stringify({ h: handle, exp: Math.floor(Date.now() / 1000) + TTL_SECONDS })
    )
  );
  const sig = b64url(crypto.createHmac("sha256", secret).update(payload).digest());

  return NextResponse.json({ token: `${payload}.${sig}`, handle });
}
