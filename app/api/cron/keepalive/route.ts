import { NextRequest, NextResponse } from "next/server";
import { touch } from "@/app/lib/store";

/**
 * Keep-alive cron target. Vercel invokes this on the schedule in vercel.json; it
 * writes one timestamp to Upstash so the free database is never idle long enough
 * to be archived (the recurring cause of "can't create a server").
 *
 * If CRON_SECRET is set, Vercel sends it as `Authorization: Bearer <secret>` and
 * we require it, so the endpoint can't be triggered by anyone else. If it isn't
 * set, the call is still harmless (a single timestamp write).
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const result = await touch();
  return NextResponse.json({ ...result, ts: Date.now() });
}
