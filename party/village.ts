/**
 * Relay Village — multiplayer room server (PartyKit, on Cloudflare Durable Objects).
 *
 * One global, friends-aware PUBLIC room: anyone signed in can join and move
 * around; the client decides how to surface friends vs. strangers. This server
 * is a thin authoritative relay — it does NOT know the social graph.
 *
 * Transport contract (kept in sync with app/lib/villageRoom.ts):
 *   client → server
 *     { t: "hello", config: AvatarConfig }        once, right after connect
 *     { t: "move",  x, y, dir, moving }           ~5 Hz while moving
 *   server → client
 *     { t: "welcome", you, players: Player[] }     full roster incl. configs
 *     { t: "join",    player: Player }             someone arrived
 *     { t: "left",    handle }                     someone left
 *     { t: "state",   players: StatePos[] }        ~10 Hz position snapshot
 *
 * Identity is NOT trusted from the client: the connection carries a short-lived
 * HMAC token minted by /api/village/token from the real server session. The
 * handle in the token is the only identity this server uses.
 */

import type * as Party from "partykit/server";

// --- world constants (must match the client renderer's bounds) -------------
const BOUND = 128; // clamp a touch beyond the client's 120 so edge play is fine
const MAX_SPEED = 85; // world units/sec (matches client SPEED)
const ROOM_CAP = 40;
const TICK_MS = 100; // 10 Hz snapshot
const MSG_PER_SEC = 15; // inbound rate limit per connection
const TOKEN_TTL_SKEW = 5; // seconds of allowed clock skew

type Dir = "down" | "up" | "side";

type AvatarConfig = Record<string, unknown>;

type Player = {
  handle: string;
  config: AvatarConfig;
  x: number;
  y: number;
  dir: Dir;
  flip: boolean;
  moving: boolean;
};

type StatePos = { h: string; x: number; y: number; d: Dir; f: boolean; m: boolean };

const DIRS: Dir[] = ["down", "up", "side"];
const num = (v: unknown, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// --- token verification (HMAC-SHA256, base64url) ---------------------------
function b64urlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * Verify a `<payloadB64url>.<sigB64url>` token signed with HMAC-SHA256 and the
 * shared secret. Returns the handle if valid and unexpired, else null.
 */
async function verifyToken(token: string, secret: string): Promise<string | null> {
  if (!secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payloadPart = token.slice(0, dot);
  const sigPart = token.slice(dot + 1);

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payloadPart))
  );
  let given: Uint8Array;
  try {
    given = b64urlToBytes(sigPart);
  } catch {
    return null;
  }
  if (!timingSafeEqual(expected, given)) return null;

  let payload: { h?: unknown; exp?: unknown };
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(payloadPart)));
  } catch {
    return null;
  }
  const h = typeof payload.h === "string" ? payload.h : "";
  const exp = num(payload.exp, 0);
  if (!h) return null;
  if (exp && Date.now() / 1000 > exp + TOKEN_TTL_SKEW) return null;
  return h;
}

function sanitizeDir(v: unknown): Dir {
  return DIRS.includes(v as Dir) ? (v as Dir) : "down";
}

type ConnState = { handle: string };

type ConnMeta = {
  // rate limiting + anti-teleport, kept off conn.state (which is read-only)
  windowStart: number;
  windowCount: number;
  lastMoveAt: number;
};

export default class VillageServer implements Party.Server {
  // snapshot broadcasting is coalesced: movers mark dirty, a 10 Hz timer flushes
  private players = new Map<string, Player>();
  private meta = new Map<string, ConnMeta>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(readonly room: Party.Room) {}

  // --- auth: reject unauthenticated/invalid connections at the door --------
  // Must be static — PartyKit runs it before the room instance is created.
  static async onBeforeConnect(request: Party.Request, lobby: Party.Lobby) {
    try {
      const secret = (lobby.env.VILLAGE_TOKEN_SECRET as string) || "";
      const url = new URL(request.url);
      const token = url.searchParams.get("token") || "";
      const handle = await verifyToken(token, secret);
      if (!handle) return new Response("unauthorized", { status: 401 });
      // Stash the verified handle on a header PartyKit forwards to onConnect.
      request.headers.set("x-relay-handle", handle);
      return request;
    } catch {
      return new Response("unauthorized", { status: 401 });
    }
  }

  onConnect(conn: Party.Connection<ConnState>, ctx: Party.ConnectionContext) {
    const handle =
      ctx.request.headers.get("x-relay-handle") || "";
    if (!handle) {
      conn.close(4001, "unauthorized");
      return;
    }
    if (this.players.size >= ROOM_CAP && !this.players.has(handle)) {
      conn.close(4002, "room full");
      return;
    }
    conn.setState({ handle });
    this.meta.set(conn.id, { windowStart: Date.now(), windowCount: 0, lastMoveAt: 0 });

    // Seed a spawn position; the real one arrives with the first `move`.
    if (!this.players.has(handle)) {
      this.players.set(handle, {
        handle,
        config: {},
        x: 0,
        y: 30,
        dir: "down",
        flip: false,
        moving: false,
      });
    }
  }

  onMessage(raw: string, conn: Party.Connection<ConnState>) {
    const handle = conn.state?.handle;
    const meta = this.meta.get(conn.id);
    if (!handle || !meta) return;

    // rate limit (sliding 1s window)
    const now = Date.now();
    if (now - meta.windowStart >= 1000) {
      meta.windowStart = now;
      meta.windowCount = 0;
    }
    if (++meta.windowCount > MSG_PER_SEC) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.t === "hello") {
      const existing = this.players.get(handle);
      const config =
        msg.config && typeof msg.config === "object"
          ? (msg.config as AvatarConfig)
          : {};
      const player: Player = existing
        ? { ...existing, config }
        : { handle, config, x: 0, y: 30, dir: "down", flip: false, moving: false };
      this.players.set(handle, player);

      // send the newcomer the full roster (positions + configs)...
      conn.send(
        JSON.stringify({
          t: "welcome",
          you: handle,
          players: [...this.players.values()],
        })
      );
      // ...and tell everyone else they joined.
      this.room.broadcast(JSON.stringify({ t: "join", player }), [conn.id]);
      return;
    }

    if (msg.t === "move") {
      const prev = this.players.get(handle);
      if (!prev) return;
      const nx = clamp(num(msg.x, prev.x), -BOUND, BOUND);
      const ny = clamp(num(msg.y, prev.y), -BOUND, BOUND);

      // anti-teleport: reject jumps faster than plausibly possible
      const dtSec = Math.max(0.03, (now - meta.lastMoveAt) / 1000);
      const maxStep = MAX_SPEED * Math.min(1, dtSec) * 1.8 + 16;
      let x = nx;
      let y = ny;
      if (meta.lastMoveAt && Math.hypot(nx - prev.x, ny - prev.y) > maxStep) {
        x = prev.x; // snap: ignore the implausible delta
        y = prev.y;
      }
      meta.lastMoveAt = now;

      prev.x = x;
      prev.y = y;
      prev.dir = sanitizeDir(msg.dir);
      prev.flip = !!msg.flip;
      prev.moving = !!msg.moving;
      this.dirty = true;
      this.scheduleFlush();
    }
  }

  onClose(conn: Party.Connection<ConnState>) {
    this.dropConnection(conn);
  }

  onError(conn: Party.Connection<ConnState>) {
    this.dropConnection(conn);
  }

  private dropConnection(conn: Party.Connection<ConnState>) {
    this.meta.delete(conn.id);
    const handle = conn.state?.handle;
    if (!handle) return;
    this.players.delete(handle);
    this.room.broadcast(JSON.stringify({ t: "left", handle }));
    if (this.players.size === 0 && this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  // Coalesced 10 Hz snapshot: only runs while someone is moving.
  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (!this.dirty) return;
      this.dirty = false;
      const players: StatePos[] = [...this.players.values()].map((p) => ({
        h: p.handle,
        x: Math.round(p.x),
        y: Math.round(p.y),
        d: p.dir,
        f: p.flip,
        m: p.moving,
      }));
      this.room.broadcast(JSON.stringify({ t: "state", players }));
      // keep ticking briefly so the final "stopped" frame propagates
      if ([...this.players.values()].some((p) => p.moving)) {
        this.dirty = true;
        this.scheduleFlush();
      }
    }, TICK_MS);
  }
}

VillageServer satisfies Party.Worker;
