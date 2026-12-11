import { NextRequest, NextResponse } from "next/server";
import { setAvatarConfig } from "@/app/lib/store";
import { sanitizeConfig } from "@/app/lib/avatar";
import { serverIdentity } from "@/app/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Save the caller's procedural 3D avatar. The handle comes from the session
// (not the body), so a user can only change their OWN avatar. The body carries
// an avatar config (recipe); we sanitize every field before storing.
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;

  const me = await serverIdentity(b.me);
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const config = sanitizeConfig(b.config);
  if (!config) {
    return NextResponse.json({ error: "invalid avatar config" }, { status: 400 });
  }

  await setAvatarConfig(me, JSON.stringify(config));
  return NextResponse.json({ ok: true, config });
}
