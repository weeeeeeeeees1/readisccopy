import { NextResponse } from "next/server";

// Public, client-safe runtime config. The Pusher key + cluster are not secrets
// (only the app secret is), so we can serve them without requiring the client
// to have NEXT_PUBLIC_* build-time vars.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const key = process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY;
  const cluster =
    process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER;
  const hasSecret = !!process.env.PUSHER_SECRET;

  // Relay Village multiplayer: enabled only when a PartyKit host is set AND the
  // token-signing secret exists (so we never advertise a room we can't auth to).
  const villageHost =
    process.env.NEXT_PUBLIC_PARTYKIT_HOST || process.env.PARTYKIT_HOST;
  const villageReady = !!villageHost && !!process.env.VILLAGE_TOKEN_SECRET;

  // Voice: real LiveKit audio is available only when all three vars are set.
  // The client uses this to show the correct voice copy (ready-to-join vs. the
  // presence-only shell) instead of always telling the user to set env vars.
  const voiceReady = !!(
    process.env.NEXT_PUBLIC_LIVEKIT_URL &&
    process.env.LIVEKIT_API_KEY &&
    process.env.LIVEKIT_API_SECRET
  );

  return NextResponse.json({
    pusher: key && cluster && hasSecret ? { key, cluster } : null,
    village: villageReady ? { host: villageHost } : null,
    voice: voiceReady,
  });
}
