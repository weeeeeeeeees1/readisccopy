/** Trim/clamp a candidate string; returns fallback when empty or not a string. */
export function clean(value: unknown, max: number, fallback = ""): string {
  if (typeof value !== "string") return fallback;
  return value.slice(0, max).trim() || fallback;
}

/** A user handle: trimmed, max 32 chars. Empty => "". Case-sensitive. */
export function handle(value: unknown): string {
  return clean(value, 32);
}

// Pusher channel names: safe chars only. Server and client must agree.
function safe(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, "_");
}
export function channelTopic(guild: string, channel: string): string {
  return `ch-${safe(guild || "global")}-${safe(channel)}`.slice(0, 160);
}
export function dmTopic(a: string, b: string): string {
  return `dm-${[safe(a), safe(b)].sort().join("__")}`.slice(0, 160);
}

/** The only host we load 3D avatar assets from. */
export const RPM_HOST = "models.readyplayer.me";

/**
 * Normalize a Ready Player Me avatar reference into the asset URLs we store.
 * Accepts a bare avatar id (hex) OR a full models.readyplayer.me URL; in both
 * cases we extract the id and BUILD the URLs ourselves, so a caller can never
 * point an avatar at an arbitrary host. Returns null for anything unrecognized.
 */
export function rpmAssetUrls(
  input: unknown
): { id: string; model: string; image: string } | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!s) return null;

  const idPattern = /^[a-fA-F0-9]{8,32}$/;

  let id: string | null = null;
  if (idPattern.test(s)) {
    id = s;
  } else {
    try {
      const u = new URL(s);
      if (u.hostname !== RPM_HOST) return null;
      const candidate = u.pathname.replace(/^\/+/, "").replace(/\.(glb|png)$/i, "");
      if (idPattern.test(candidate)) id = candidate;
    } catch {
      return null;
    }
  }
  if (!id) return null;

  const lower = id.toLowerCase();
  return {
    id: lower,
    model: `https://${RPM_HOST}/${lower}.glb`,
    image: `https://${RPM_HOST}/${lower}.png`,
  };
}
