import { NextRequest, NextResponse } from "next/server";
import { setAvatar, setAvatarModel } from "@/app/lib/store";
import { rpmAssetUrls } from "@/app/lib/util";
import { serverIdentity } from "@/app/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Set the caller's 3D avatar. The handle is taken from the session (not the
// body), so a user can only ever change their OWN avatar. The body carries a
// Ready Player Me avatar id (or a models.readyplayer.me URL); we derive and
// store both the GLB model URL (for the 3D canvas) and the PNG render (reused
// by the existing 2D <img> avatar flow).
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

  const assets = rpmAssetUrls(b.avatarId ?? b.avatar ?? b.model);
  if (!assets) {
    return NextResponse.json(
      { error: "invalid avatar: expected a Ready Player Me id or URL" },
      { status: 400 }
    );
  }

  await Promise.all([
    setAvatarModel(me, assets.model),
    setAvatar(me, assets.image),
  ]);

  return NextResponse.json({
    ok: true,
    model: assets.model,
    image: assets.image,
  });
}
