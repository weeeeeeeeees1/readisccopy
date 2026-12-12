import { NextResponse } from "next/server";
import { durable, storeEnv, ping, redisUrlInfo } from "@/app/lib/store";
import { blobToken, blobVarNames } from "@/app/lib/blob";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const redis = await ping();
  const voice = {
    enabled: !!(
      process.env.NEXT_PUBLIC_LIVEKIT_URL &&
      process.env.LIVEKIT_API_KEY &&
      process.env.LIVEKIT_API_SECRET
    ),
    env: {
      NEXT_PUBLIC_LIVEKIT_URL: !!process.env.NEXT_PUBLIC_LIVEKIT_URL,
      LIVEKIT_API_KEY: !!process.env.LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET: !!process.env.LIVEKIT_API_SECRET,
    },
  };
  return NextResponse.json({
    durable,
    redis, // { ok: true } means Redis is reachable and storage persists
    redisUrl: redisUrlInfo(), // safe URL shape (scheme / is-upstash); no secrets
    // What to look for when server creation fails with "fetch failed":
    //  - durable:false            → Redis not configured (set the env vars)
    //  - redisUrl.scheme:"invalid"→ URL is missing https:// or is garbled
    //  - redisUrl.isUpstashRest:false → URL isn't an Upstash REST endpoint
    //  - redis.ok:false + error "fetch failed" with a valid-looking URL
    //                            → the Upstash DB is unreachable/deleted/paused
    diagnosis:
      redis.ok === true
        ? "ok"
        : !durable
          ? "redis not configured — set UPSTASH_REDIS_REST_URL/TOKEN (or KV_REST_API_URL/TOKEN). If a Vercel storage connection added STORAGE_*-prefixed vars, this build now reads those automatically after redeploy."
          : redisUrlInfo().scheme !== "https"
            ? "redis URL malformed — must start with https://"
            : redisUrlInfo().isUpstashRest === false
              ? "redis URL is not an Upstash REST endpoint — check UPSTASH_REDIS_REST_URL"
              : `redis configured but the database can't be reached ("${redis.error ?? "fetch failed"}"). The URL is well-formed, so the Upstash DB it points to was almost certainly archived or deleted — the connection string is stale. Fix: point KV_REST_API_URL/TOKEN (or UPSTASH_REDIS_REST_URL/TOKEN) at your CURRENT database's REST endpoint, delete any leftover bare vars from the old DB, then redeploy. Compare redisUrl.host (${redisUrlInfo().host || "unknown"}) against your live Upstash DB's REST host to confirm they match.`,
    voice, // voice.enabled true means LiveKit audio is configured
    uploads: !!blobToken(), // image uploads (Vercel Blob, any token var name)
    uploadsEnv: {
      BLOB_READ_WRITE_TOKEN: !!process.env.BLOB_READ_WRITE_TOKEN,
      detectedTokenVar: !!blobToken(),
      blobVarNames: blobVarNames(), // names only, no values
    },
    auth: !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, // Clerk sign-in
    realtime:
      !!(process.env.NEXT_PUBLIC_PUSHER_KEY || process.env.PUSHER_KEY) &&
      !!(process.env.NEXT_PUBLIC_PUSHER_CLUSTER || process.env.PUSHER_CLUSTER) &&
      !!process.env.PUSHER_SECRET, // Pusher push messaging
    realtimeEnv: {
      PUSHER_APP_ID: !!process.env.PUSHER_APP_ID,
      PUSHER_SECRET: !!process.env.PUSHER_SECRET,
      NEXT_PUBLIC_PUSHER_KEY: !!process.env.NEXT_PUBLIC_PUSHER_KEY,
      NEXT_PUBLIC_PUSHER_CLUSTER: !!process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
      // non-prefixed variants (server works, but the browser can't read these)
      PUSHER_KEY: !!process.env.PUSHER_KEY,
      PUSHER_CLUSTER: !!process.env.PUSHER_CLUSTER,
    },
    env: storeEnv(), // which Redis env vars are present (names only, no values)
    mode: durable ? "synced (redis)" : "in-memory (ephemeral)",
  });
}
