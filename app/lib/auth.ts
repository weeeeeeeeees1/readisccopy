import { auth, currentUser } from "@clerk/nextjs/server";
import { handle as clampHandle } from "./util";

/** True when Clerk is configured; mirrors the check in layout/middleware. */
const clerkEnabled = !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

/**
 * The handle the server will trust for the current request.
 *
 * - Clerk OFF (name-based demo): there are no sessions, so we fall back to the
 *   client-supplied handle. This is insecure by design — anyone can claim any
 *   free name — and is only meant for the keyless demo mode.
 * - Clerk ON: the handle is derived from the authenticated session and the
 *   client's claim is ignored entirely. This is what closes DM/author/friend
 *   spoofing: a signed-in user can only ever act as themselves.
 *
 * Returns null when Clerk is on but the request is not authenticated. Routes
 * are already gated by middleware, so this is a defensive 401, not the norm.
 *
 * Must stay in sync with deriveHandle() in app/ClerkMode.tsx so the server and
 * the UI agree on the same handle for the same user.
 */
export async function serverIdentity(clientClaim: unknown): Promise<string | null> {
  if (!clerkEnabled) {
    return clampHandle(clientClaim) || null;
  }

  const { userId, sessionClaims } = await auth();
  if (!userId) return null;

  // Fast path: if you add a `username` claim to the Clerk session token
  // (Dashboard → Sessions → Customize session token), we read it with no
  // network call. This matters because the client polls every 1.5–3s.
  const claim = sessionClaims as { username?: unknown } | null;
  if (typeof claim?.username === "string" && claim.username) {
    return clampHandle(claim.username) || null;
  }

  // Fallback: fetch the user record (a Clerk API call) and derive the handle
  // exactly as the client does.
  const user = await currentUser();
  if (!user) return null;
  const derived =
    user.username ||
    user.primaryEmailAddress?.emailAddress?.split("@")[0] ||
    user.firstName ||
    user.id.slice(0, 8);
  return clampHandle(derived) || null;
}
