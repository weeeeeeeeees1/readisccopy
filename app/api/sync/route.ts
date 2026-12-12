import { NextRequest, NextResponse } from "next/server";
import {
  registerUser,
  heartbeat,
  onlineUsers,
  getFriendState,
  setAvatar,
  getAvatars,
  setActivity,
  getActivities,
  setStatus,
  getStatuses,
  getAvatarConfigs,
  getDmActivity,
  durable,
} from "@/app/lib/store";
import { clean } from "@/app/lib/util";
import { serverIdentity } from "@/app/lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const b = body as Record<string, unknown>;
  const me = await serverIdentity(b.me);
  const avatar = clean(b.avatar, 2048);
  const activity = clean(b.activity, 60);
  const status = clean(b.status, 80);
  if (!me) {
    const [online, avatars, activities, statuses, configs] = await Promise.all([
      onlineUsers(),
      getAvatars(),
      getActivities(),
      getStatuses(),
      getAvatarConfigs(),
    ]);
    return NextResponse.json({
      online,
      avatars,
      activities,
      statuses,
      configs,
      durable,
      friends: null,
    });
  }
  await registerUser(me);
  await heartbeat(me);
  if (b.activity !== undefined) await setActivity(me, activity);
  if (b.status !== undefined) await setStatus(me, status);
  const [online, friends, avatars, activities, statuses, configs, dmActivity] =
    await Promise.all([
      onlineUsers(),
      getFriendState(me),
      getAvatars(),
      getActivities(),
      getStatuses(),
      getAvatarConfigs(),
      getDmActivity(me),
    ]);
  // Seed the account photo only if nothing is stored yet, so a custom avatar
  // set via /api/avatar wins and isn't overwritten each sync.
  if (avatar && !avatars[me]) {
    await setAvatar(me, avatar);
    avatars[me] = avatar;
  }
  return NextResponse.json({
    online,
    friends,
    avatars,
    activities,
    statuses,
    configs,
    dmActivity,
    durable,
  });
}
