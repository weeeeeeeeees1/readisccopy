import { NextRequest, NextResponse } from "next/server";
import {
  createGuild,
  listUserGuilds,
  getGuild,
  getGuildChannels,
  addGuildChannel,
  removeGuildChannel,
  getGuildMembers,
  isGuildMember,
  createInvite,
  resolveInvite,
  joinGuild,
  leaveGuild,
} from "@/app/lib/store";
import { clean } from "@/app/lib/util";
import { serverIdentity } from "@/app/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const me = await serverIdentity(req.nextUrl.searchParams.get("me"));
    const gid = clean(req.nextUrl.searchParams.get("gid"), 16);
    if (!me)
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    if (gid) {
      const [guild, channels, member, members] = await Promise.all([
        getGuild(gid),
        getGuildChannels(gid),
        isGuildMember(gid, me),
        getGuildMembers(gid),
      ]);
      return NextResponse.json({ guild, channels, member, members });
    }
    const guilds = await listUserGuilds(me);
    return NextResponse.json({ guilds });
  } catch (e) {
    console.error("[guilds][GET] failed:", e);
    return NextResponse.json(
      { error: "Couldn't load servers right now. Please try again." },
      { status: 500 }
    );
  }
}

/**
 * A thrown Upstash REST call surfaces as a low-level "fetch failed" (or a
 * DNS/connection error). That means the storage backend is unreachable — a
 * deploy-config problem, not a bad request. Give the user an actionable
 * message instead of the raw "fetch failed", while the real cause is logged.
 */
function isStorageUnreachable(e: unknown): boolean {
  const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
  return (
    m.includes("fetch failed") ||
    m.includes("econnrefused") ||
    m.includes("enotfound") ||
    m.includes("etimedout") ||
    m.includes("getaddrinfo") ||
    m.includes("network")
  );
}

export async function POST(req: NextRequest) {
  try {
    return await handlePost(req);
  } catch (e) {
    // Surface the real cause in server logs (Vercel) while returning a clear,
    // JSON error to the client instead of an opaque 500 with no body.
    console.error("[guilds][POST] failed:", e);
    if (isStorageUnreachable(e)) {
      return NextResponse.json(
        {
          error:
            "Can't reach the server database right now. If this keeps happening, the storage (Upstash Redis) may be misconfigured — see /api/health.",
        },
        { status: 503 }
      );
    }
    const detail = e instanceof Error ? e.message : "unexpected server error";
    return NextResponse.json(
      { error: `Server error: ${detail}` },
      { status: 500 }
    );
  }
}

async function handlePost(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const me = await serverIdentity(b.me);
  const action = clean(b.action, 20);
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!action) {
    return NextResponse.json({ error: "action required" }, { status: 400 });
  }

  if (action === "create") {
    const name = clean(b.name, 40);
    if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });
    const guild = await createGuild(me, name);
    return NextResponse.json({ guild, guilds: await listUserGuilds(me) });
  }

  if (action === "join") {
    const code = clean(b.code, 16);
    const gid = await resolveInvite(code);
    if (!gid) return NextResponse.json({ error: "invalid invite" }, { status: 404 });
    const guild = await joinGuild(me, gid);
    return NextResponse.json({ guild, guilds: await listUserGuilds(me) });
  }

  const gid = clean(b.gid, 16);
  if (!gid || !(await isGuildMember(gid, me))) {
    return NextResponse.json({ error: "not a member" }, { status: 403 });
  }

  if (action === "leave") {
    await leaveGuild(me, gid);
    return NextResponse.json({ guilds: await listUserGuilds(me) });
  }
  if (action === "invite") {
    const code = await createInvite(gid);
    return NextResponse.json({ code });
  }
  if (action === "addChannel" || action === "deleteChannel") {
    const guild = await getGuild(gid);
    if (!guild || guild.owner !== me) {
      return NextResponse.json(
        { error: "only the owner can manage channels" },
        { status: 403 }
      );
    }
    const name = clean(b.name, 40)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });
    if (action === "deleteChannel") {
      if (name === "general") {
        return NextResponse.json(
          { error: "cannot delete #general" },
          { status: 400 }
        );
      }
      await removeGuildChannel(gid, name);
    } else {
      await addGuildChannel(gid, name);
    }
    return NextResponse.json({ channels: await getGuildChannels(gid) });
  }

  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
