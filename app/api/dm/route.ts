import { NextRequest, NextResponse } from "next/server";
import {
  addDirectMessage,
  getDirectMessages,
  editDirectMessage,
  deleteDirectMessage,
  type Message,
} from "@/app/lib/store";
import { clean, handle, dmTopic } from "@/app/lib/util";
import { publish } from "@/app/lib/pusher";
import { serverIdentity } from "@/app/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const me = await serverIdentity(req.nextUrl.searchParams.get("me"));
  const peer = handle(req.nextUrl.searchParams.get("peer"));
  const since = Number(req.nextUrl.searchParams.get("since") ?? 0) || 0;
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!peer) {
    return NextResponse.json({ error: "peer required" }, { status: 400 });
  }
  const messages = await getDirectMessages(me, peer, since);
  return NextResponse.json({ messages, now: Date.now() });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const me = await serverIdentity(b.me);
  const peer = handle(b.peer);
  const content = clean(b.content, 2000);
  const image = clean(b.image, 2048);
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!peer) {
    return NextResponse.json({ error: "peer required" }, { status: 400 });
  }
  if (!content && !image) {
    return NextResponse.json({ error: "empty message" }, { status: 400 });
  }
  const message: Message = {
    id: crypto.randomUUID(),
    author: me,
    content,
    channel: "dm",
    ts: Date.now(),
    ...(image ? { image } : {}),
  };
  await addDirectMessage(me, peer, message);
  await publish(dmTopic(me, peer), "new-message", message);
  return NextResponse.json({ message });
}

export async function PATCH(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await serverIdentity(b.me);
  const peer = handle(b.peer);
  const id = clean(b.id, 64);
  const content = clean(b.content, 2000);
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!peer || !id || !content) {
    return NextResponse.json({ error: "peer, id, content" }, { status: 400 });
  }
  const updated = await editDirectMessage(me, peer, id, me, content);
  if (!updated) return NextResponse.json({ error: "not found" }, { status: 404 });
  await publish(dmTopic(me, peer), "update-message", updated);
  return NextResponse.json({ message: updated });
}

export async function DELETE(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const me = await serverIdentity(b.me);
  const peer = handle(b.peer);
  const id = clean(b.id, 64);
  if (!me) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!peer || !id) {
    return NextResponse.json({ error: "peer, id" }, { status: 400 });
  }
  const ok = await deleteDirectMessage(me, peer, id, me);
  if (ok) await publish(dmTopic(me, peer), "delete-message", { id });
  return NextResponse.json({ ok });
}
