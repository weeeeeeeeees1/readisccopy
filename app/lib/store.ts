import { Redis } from "@upstash/redis";

export type Message = {
  id: string;
  author: string;
  content: string;
  channel: string;
  ts: number;
  image?: string;
  edited?: boolean;
  reactions?: Record<string, string[]>;
};

export type FriendState = {
  friends: string[];
  incoming: string[];
  outgoing: string[];
};

const MAX_PER_CHANNEL = 200;
const PRESENCE_TTL = 30_000; // online if seen within 30s
const VOICE_TTL = 15_000; // in voice room if pinged within 15s
const PRESENCE_PRUNE = 3_600_000; // drop presence entries older than 1h

// ---------- backend selection ----------

/**
 * Resolve the Upstash/KV REST credentials.
 *
 * Besides the standard names, Vercel prefixes EVERY variable when a storage
 * integration is connected under a custom connection name — e.g. naming the
 * connection "STORAGE" yields STORAGE_KV_REST_API_URL + STORAGE_KV_REST_API_TOKEN
 * instead of the bare names. That is an extremely easy way to end up with a
 * configured database the app can't see (durable silently false → creates don't
 * persist). So if the bare names aren't both set, we look for any prefixed
 * url/token pair that share the SAME prefix (never mixing two connections).
 */
function resolveKvCreds(): { url: string; token: string; source: string } {
  const bareUrl =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const bareToken =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (bareUrl && bareToken) return { url: bareUrl, token: bareToken, source: "standard" };

  // prefixed Vercel-KV pair, e.g. <PREFIX>KV_REST_API_URL / <PREFIX>KV_REST_API_TOKEN
  for (const suffix of ["KV_REST_API", "UPSTASH_REDIS_REST"] as const) {
    for (const [key, val] of Object.entries(process.env)) {
      if (!val) continue;
      const m = key.match(new RegExp(`^(.*)${suffix}_URL$`));
      if (!m || m[1] === "") continue; // skip the bare name (handled above)
      const token = process.env[`${m[1]}${suffix}_TOKEN`];
      if (token) return { url: val, token, source: `${m[1]}${suffix}_*` };
    }
  }
  return { url: "", token: "", source: "none" };
}

const kvCreds = resolveKvCreds();
const redisUrl = kvCreds.url;

/** How the Redis creds were found: "standard", a prefix like "STORAGE_KV_REST_API_*", or "none". */
export const redisCredSource = kvCreds.source;

function makeRedis(): Redis | null {
  const url = kvCreds.url;
  const token = kvCreds.token;
  if (url && token) {
    // Auto-pipelining batches the commands we fire together (e.g. the burst of
    // writes in createGuild via Promise.all) into a single REST round-trip,
    // instead of many concurrent HTTP requests. That is both faster and far
    // less likely to hit Upstash per-connection / rate limits — a burst of
    // concurrent writes was the most likely cause of intermittent 500s on
    // actions like server creation.
    return new Redis({ url, token, enableAutoPipelining: true });
  }
  return null;
}

const redis = makeRedis();

/** True when a shared, durable store is active (survives cold starts / instances). */
export const durable = redis !== null;

/** Which backing env vars are present (names only, never values). */
export function storeEnv() {
  return {
    UPSTASH_REDIS_REST_URL: !!process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: !!process.env.UPSTASH_REDIS_REST_TOKEN,
    KV_REST_API_URL: !!process.env.KV_REST_API_URL,
    KV_REST_API_TOKEN: !!process.env.KV_REST_API_TOKEN,
    // how the creds were actually resolved: "standard", a prefix such as
    // "STORAGE_KV_REST_API_*" (a named Vercel connection), or "none"
    resolvedFrom: redisCredSource,
  };
}

/**
 * Safe shape diagnostics for the configured Redis REST URL — reveals the common
 * misconfigurations behind a "fetch failed" (missing https:// scheme, a URL
 * that isn't an Upstash REST host, or an empty/garbled value) WITHOUT leaking
 * the host or any secret. The auth token lives in a separate env var and is
 * never touched here.
 */
export function redisUrlInfo() {
  if (!redisUrl) return { present: false as const };
  let scheme = "";
  let isUpstashRest = false;
  let host = "";
  try {
    const u = new URL(redisUrl);
    scheme = u.protocol.replace(":", ""); // "https" | "http"
    isUpstashRest = u.hostname.endsWith(".upstash.io");
    host = u.hostname; // e.g. "apricot-apple-12345.upstash.io"
  } catch {
    scheme = "invalid"; // not a parseable URL (e.g. missing scheme)
  }
  return {
    present: true as const,
    scheme, // expected: "https"
    isUpstashRest, // expected: true for an Upstash REST endpoint
    // The DB hostname identifies WHICH Upstash database this URL points at, so a
    // "fetch failed" can be matched against your live DB's REST host (old vs new).
    // This is not a secret — the auth token lives in a separate env var and is
    // never exposed here — but it is the single most useful thing for debugging a
    // stale connection string.
    host,
    length: redisUrl.length,
  };
}

/** Live connectivity check against Redis (if configured). */
export async function ping(): Promise<{ ok: boolean; error?: string }> {
  if (!redis) return { ok: false, error: "no redis configured" };
  try {
    await redis.ping();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "ping failed" };
  }
}

/**
 * Keep-alive: perform one real write so Upstash counts the database as active.
 * Free Upstash databases are archived after ~2 weeks of inactivity, which is
 * what repeatedly broke server creation ("fetch failed"). A read alone may not
 * reset the timer reliably, so we write a timestamp. Called by the daily cron.
 */
export async function touch(): Promise<{ ok: boolean; durable: boolean; error?: string }> {
  if (!redis) return { ok: false, durable: false };
  try {
    await redis.set("relay:keepalive", Date.now());
    return { ok: true, durable: true };
  } catch (e) {
    return { ok: false, durable: true, error: e instanceof Error ? e.message : "write failed" };
  }
}

// ---------- tiny KV abstraction (Redis or in-memory) ----------

interface KV {
  lpushTrim(key: string, value: unknown, max: number): Promise<void>;
  lrange(key: string): Promise<unknown[]>;
  sadd(key: string, member: string): Promise<void>;
  srem(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  shas(key: string, member: string): Promise<boolean>;
  zaddNow(key: string, member: string): Promise<void>;
  zrem(key: string, member: string): Promise<void>;
  zAbove(key: string, minScore: number): Promise<string[]>;
  zPruneBelow(key: string, maxScore: number): Promise<void>;
  hset(key: string, field: string, value: string): Promise<void>;
  hsetAll(key: string, fields: Record<string, string>): Promise<void>;
  hgetall(key: string): Promise<Record<string, string>>;
  replaceList(key: string, items: unknown[]): Promise<void>;
}

const redisKV: KV = {
  async lpushTrim(key, value, max) {
    await redis!.rpush(key, value as never);
    await redis!.ltrim(key, -max, -1);
  },
  async lrange(key) {
    return redis!.lrange(key, 0, -1);
  },
  async sadd(key, member) {
    await redis!.sadd(key, member);
  },
  async srem(key, member) {
    await redis!.srem(key, member);
  },
  async smembers(key) {
    return (await redis!.smembers(key)) as string[];
  },
  async shas(key, member) {
    return (await redis!.sismember(key, member)) === 1;
  },
  async zaddNow(key, member) {
    await redis!.zadd(key, { score: Date.now(), member });
  },
  async zrem(key, member) {
    await redis!.zrem(key, member);
  },
  async zAbove(key, minScore) {
    return (await redis!.zrange(key, minScore, "+inf", {
      byScore: true,
    })) as string[];
  },
  async zPruneBelow(key, maxScore) {
    await redis!.zremrangebyscore(key, 0, maxScore);
  },
  async hset(key, field, value) {
    await redis!.hset(key, { [field]: value });
  },
  async hsetAll(key, fields) {
    await redis!.hset(key, fields);
  },
  async hgetall(key) {
    return ((await redis!.hgetall(key)) as Record<string, string>) ?? {};
  },
  async replaceList(key, items) {
    await redis!.del(key);
    if (items.length) await redis!.rpush(key, ...(items as never[]));
  },
};

type Mem = {
  lists: Record<string, unknown[]>;
  sets: Record<string, Set<string>>;
  zsets: Record<string, Map<string, number>>;
  hashes: Record<string, Record<string, string>>;
};

const g = globalThis as unknown as { __relayMem?: Mem };
const mem: Mem =
  g.__relayMem ??
  (g.__relayMem = { lists: {}, sets: {}, zsets: {}, hashes: {} });
if (!mem.hashes) mem.hashes = {};

const memKV: KV = {
  async lpushTrim(key, value, max) {
    const list = mem.lists[key] ?? (mem.lists[key] = []);
    list.push(value);
    if (list.length > max) mem.lists[key] = list.slice(-max);
  },
  async lrange(key) {
    return mem.lists[key] ?? [];
  },
  async sadd(key, member) {
    (mem.sets[key] ?? (mem.sets[key] = new Set())).add(member);
  },
  async srem(key, member) {
    mem.sets[key]?.delete(member);
  },
  async smembers(key) {
    return Array.from(mem.sets[key] ?? []);
  },
  async shas(key, member) {
    return mem.sets[key]?.has(member) ?? false;
  },
  async zaddNow(key, member) {
    (mem.zsets[key] ?? (mem.zsets[key] = new Map())).set(member, Date.now());
  },
  async zrem(key, member) {
    mem.zsets[key]?.delete(member);
  },
  async zAbove(key, minScore) {
    const z = mem.zsets[key];
    if (!z) return [];
    const out: string[] = [];
    z.forEach((score, member) => {
      if (score >= minScore) out.push(member);
    });
    return out;
  },
  async zPruneBelow(key, maxScore) {
    const z = mem.zsets[key];
    if (!z) return;
    z.forEach((score, member) => {
      if (score <= maxScore) z.delete(member);
    });
  },
  async hset(key, field, value) {
    (mem.hashes[key] ?? (mem.hashes[key] = {}))[field] = value;
  },
  async hsetAll(key, fields) {
    Object.assign(mem.hashes[key] ?? (mem.hashes[key] = {}), fields);
  },
  async hgetall(key) {
    return mem.hashes[key] ?? {};
  },
  async replaceList(key, items) {
    mem.lists[key] = [...items];
  },
};

const kv: KV = redis ? redisKV : memKV;

// ---------- keys ----------

const K = {
  channel: (c: string) => `relay:chan:${c}`,
  dm: (a: string, b: string) => `relay:dm:${[a, b].sort().join("\u0000")}`,
  users: "relay:users",
  presence: "relay:presence",
  friends: (n: string) => `relay:friends:${n}`,
  reqIn: (n: string) => `relay:req:in:${n}`,
  reqOut: (n: string) => `relay:req:out:${n}`,
  voice: (room: string) => `relay:voice:${room}`,
  avatars: "relay:avatars",
  guild: (id: string) => `relay:guild:${id}`,
  guildMembers: (id: string) => `relay:guild:${id}:members`,
  guildChannels: (id: string) => `relay:guild:${id}:channels`,
  userGuilds: (h: string) => `relay:uguilds:${h}`,
  invite: (code: string) => `relay:invite:${code}`,
  gchan: (id: string, c: string) => `relay:gchan:${id}:${c}`,
  activity: "relay:activity",
  status: "relay:status",
  pins: (topic: string) => `relay:pins:${topic}`,
  avatars3d: "relay:avatars3d",
  dmActivity: (n: string) => `relay:dmact:${n}`,
};

// ---------- helpers ----------

function coerce(entry: unknown): Message | null {
  let m: unknown = entry;
  if (typeof entry === "string") {
    try {
      m = JSON.parse(entry);
    } catch {
      return null;
    }
  }
  const msg = m as Message;
  if (msg && typeof msg.ts === "number" && typeof msg.content === "string") {
    return msg;
  }
  return null;
}

async function readMessages(key: string, since: number): Promise<Message[]> {
  const raw = await kv.lrange(key);
  return raw
    .map(coerce)
    .filter((m): m is Message => m !== null && m.ts > since)
    .slice(-100);
}

// ---------- public API: messages ----------

export async function addChannelMessage(msg: Message): Promise<void> {
  await kv.lpushTrim(K.channel(msg.channel), msg, MAX_PER_CHANNEL);
}

export function getChannelMessages(channel: string, since: number) {
  return readMessages(K.channel(channel), since);
}

export async function addDirectMessage(
  me: string,
  peer: string,
  msg: Message
): Promise<void> {
  await kv.lpushTrim(K.dm(me, peer), msg, MAX_PER_CHANNEL);
  // Bump the last-activity timestamp for this conversation on BOTH sides so each
  // participant's sync can surface a fresh/unread indicator without reading the
  // whole message list. Keyed by the other person in the conversation.
  const ts = String(msg.ts);
  await Promise.all([
    kv.hset(K.dmActivity(peer), me, ts),
    kv.hset(K.dmActivity(me), peer, ts),
  ]);
}

export function getDirectMessages(me: string, peer: string, since: number) {
  return readMessages(K.dm(me, peer), since);
}

// Latest DM timestamp per conversation partner, for unread indicators.
export async function getDmActivity(
  me: string
): Promise<Record<string, number>> {
  const raw = await kv.hgetall(K.dmActivity(me));
  const out: Record<string, number> = {};
  for (const [peer, ts] of Object.entries(raw)) {
    const n = Number(ts);
    if (peer && Number.isFinite(n) && n > 0) out[peer] = n;
  }
  return out;
}

async function editInList(
  key: string,
  id: string,
  author: string,
  content: string
): Promise<Message | null> {
  const raw = await kv.lrange(key);
  const items = raw.map(coerce).filter((m): m is Message => m !== null);
  let updated: Message | null = null;
  const next = items.map((m) => {
    if (m.id === id && m.author === author) {
      updated = { ...m, content, edited: true };
      return updated;
    }
    return m;
  });
  if (updated) await kv.replaceList(key, next);
  return updated;
}

async function deleteInList(
  key: string,
  id: string,
  author: string
): Promise<boolean> {
  const raw = await kv.lrange(key);
  const items = raw.map(coerce).filter((m): m is Message => m !== null);
  const next = items.filter((m) => !(m.id === id && m.author === author));
  const changed = next.length !== items.length;
  if (changed) await kv.replaceList(key, next);
  return changed;
}

async function reactInList(
  key: string,
  id: string,
  emoji: string,
  user: string
): Promise<Message | null> {
  const raw = await kv.lrange(key);
  const items = raw.map(coerce).filter((m): m is Message => m !== null);
  let updated: Message | null = null;
  const next = items.map((m) => {
    if (m.id !== id) return m;
    const reactions: Record<string, string[]> = { ...(m.reactions || {}) };
    const users = new Set(reactions[emoji] || []);
    if (users.has(user)) users.delete(user);
    else users.add(user);
    if (users.size) reactions[emoji] = Array.from(users);
    else delete reactions[emoji];
    updated = { ...m, reactions };
    return updated;
  });
  if (updated) await kv.replaceList(key, next);
  return updated;
}
export function reactChannel(
  guild: string,
  channel: string,
  id: string,
  emoji: string,
  user: string
) {
  const key = guild ? K.gchan(guild, channel) : K.channel(channel);
  return reactInList(key, id, emoji, user);
}
export function reactDirect(
  a: string,
  b: string,
  id: string,
  emoji: string,
  user: string
) {
  return reactInList(K.dm(a, b), id, emoji, user);
}

async function searchInList(key: string, q: string): Promise<Message[]> {
  const raw = await kv.lrange(key);
  const items = raw.map(coerce).filter((m): m is Message => m !== null);
  const ql = q.toLowerCase();
  return items
    .filter((m) => m.content.toLowerCase().includes(ql))
    .slice(-50)
    .reverse();
}
export function searchChannel(guild: string, channel: string, q: string) {
  const key = guild ? K.gchan(guild, channel) : K.channel(channel);
  return searchInList(key, q);
}
export function searchDirect(a: string, b: string, q: string) {
  return searchInList(K.dm(a, b), q);
}

// ---------- custom status ----------
export async function setStatus(handle: string, text: string): Promise<void> {
  if (!handle) return;
  await kv.hset(K.status, handle, text || "");
}
export function getStatuses(): Promise<Record<string, string>> {
  return kv.hgetall(K.status);
}

// ---------- pinned messages (per topic) ----------
export async function addPin(topic: string, msg: Message): Promise<void> {
  const existing = await getPins(topic);
  if (existing.some((m) => m.id === msg.id)) return;
  await kv.lpushTrim(K.pins(topic), msg, 50);
}
export async function removePin(topic: string, id: string): Promise<void> {
  const items = await getPins(topic);
  const next = items.filter((m) => m.id !== id);
  if (next.length !== items.length) await kv.replaceList(K.pins(topic), next);
}
export async function getPins(topic: string): Promise<Message[]> {
  const raw = await kv.lrange(K.pins(topic));
  return raw.map(coerce).filter((m): m is Message => m !== null);
}

export function editChannelMessage(
  guild: string,
  channel: string,
  id: string,
  author: string,
  content: string
) {
  const key = guild ? K.gchan(guild, channel) : K.channel(channel);
  return editInList(key, id, author, content);
}
export function deleteChannelMessage(
  guild: string,
  channel: string,
  id: string,
  author: string
) {
  const key = guild ? K.gchan(guild, channel) : K.channel(channel);
  return deleteInList(key, id, author);
}
export function editDirectMessage(
  a: string,
  b: string,
  id: string,
  author: string,
  content: string
) {
  return editInList(K.dm(a, b), id, author, content);
}
export function deleteDirectMessage(a: string, b: string, id: string, author: string) {
  return deleteInList(K.dm(a, b), id, author);
}

// ---------- public API: identity & presence ----------

export async function registerUser(name: string): Promise<void> {
  await kv.sadd(K.users, name);
}

export async function heartbeat(name: string): Promise<void> {
  await kv.zaddNow(K.presence, name);
  await kv.zPruneBelow(K.presence, Date.now() - PRESENCE_PRUNE);
}

export function onlineUsers(): Promise<string[]> {
  return kv.zAbove(K.presence, Date.now() - PRESENCE_TTL);
}

// ---------- public API: avatars (handle -> image URL) ----------

export async function setAvatar(handle: string, url: string): Promise<void> {
  if (!handle || !url) return;
  await kv.hset(K.avatars, handle, url);
}

export function getAvatars(): Promise<Record<string, string>> {
  return kv.hgetall(K.avatars);
}

// ---------- public API: 3D avatars (handle -> config JSON) ----------
// The 2D avatar (K.avatars) still backs list/sidebar/message views; this
// parallel hash holds the procedural avatar recipe (JSON) rendered by the 3D
// canvas in the profile card and voice room.

export async function setAvatarConfig(handle: string, config: string): Promise<void> {
  if (!handle || !config) return;
  await kv.hset(K.avatars3d, handle, config);
}

export function getAvatarConfigs(): Promise<Record<string, string>> {
  return kv.hgetall(K.avatars3d);
}

// ---------- public API: activity ("Playing X", desktop-detected) ----------

export async function setActivity(handle: string, game: string): Promise<void> {
  if (!handle) return;
  await kv.hset(K.activity, handle, game || "");
}

export function getActivities(): Promise<Record<string, string>> {
  return kv.hgetall(K.activity);
}

// ---------- public API: friends ----------

export async function getFriendState(name: string): Promise<FriendState> {
  const [friends, incoming, outgoing] = await Promise.all([
    kv.smembers(K.friends(name)),
    kv.smembers(K.reqIn(name)),
    kv.smembers(K.reqOut(name)),
  ]);
  return { friends, incoming, outgoing };
}

export async function requestFriend(from: string, to: string): Promise<void> {
  if (from === to) return;
  if (await kv.shas(K.friends(from), to)) return; // already friends
  // If the target already requested us, treat this as an accept.
  if (await kv.shas(K.reqIn(from), to)) {
    await acceptFriend(from, to);
    return;
  }
  await kv.sadd(K.reqOut(from), to);
  await kv.sadd(K.reqIn(to), from);
}

export async function acceptFriend(
  me: string,
  requester: string
): Promise<void> {
  if (!(await kv.shas(K.reqIn(me), requester))) return;
  await Promise.all([
    kv.sadd(K.friends(me), requester),
    kv.sadd(K.friends(requester), me),
    kv.srem(K.reqIn(me), requester),
    kv.srem(K.reqOut(requester), me),
    // clear any crossed/duplicate request in the other direction
    kv.srem(K.reqOut(me), requester),
    kv.srem(K.reqIn(requester), me),
  ]);
}

export async function declineFriend(
  me: string,
  requester: string
): Promise<void> {
  await Promise.all([
    kv.srem(K.reqIn(me), requester),
    kv.srem(K.reqOut(requester), me),
  ]);
}

export async function removeFriend(me: string, other: string): Promise<void> {
  await Promise.all([
    kv.srem(K.friends(me), other),
    kv.srem(K.friends(other), me),
  ]);
}

// ---------- public API: voice room shell ----------

export async function joinVoice(room: string, name: string): Promise<void> {
  await kv.zaddNow(K.voice(room), name);
  await kv.zPruneBelow(K.voice(room), Date.now() - PRESENCE_PRUNE);
}

export async function leaveVoice(room: string, name: string): Promise<void> {
  await kv.zrem(K.voice(room), name);
}

export function voiceParticipants(room: string): Promise<string[]> {
  return kv.zAbove(K.voice(room), Date.now() - VOICE_TTL);
}

// ---------- public API: guilds (servers) ----------

export type Guild = { id: string; name: string; owner: string };

function randomId(len: number): string {
  let s = "";
  while (s.length < len) s += Math.random().toString(36).slice(2);
  return s.slice(0, len);
}

export async function createGuild(owner: string, name: string): Promise<Guild> {
  const id = randomId(8);
  await Promise.all([
    kv.hsetAll(K.guild(id), { name, owner }),
    kv.sadd(K.guildMembers(id), owner),
    kv.sadd(K.guildChannels(id), "general"),
    kv.sadd(K.userGuilds(owner), id),
  ]);
  return { id, name, owner };
}

export async function getGuild(id: string): Promise<Guild | null> {
  const h = await kv.hgetall(K.guild(id));
  if (!h || !h.name) return null;
  return { id, name: h.name, owner: h.owner };
}

export async function listUserGuilds(handle: string): Promise<Guild[]> {
  const ids = await kv.smembers(K.userGuilds(handle));
  const guilds = await Promise.all(ids.map(getGuild));
  return guilds.filter((g): g is Guild => g !== null);
}

export async function getGuildChannels(id: string): Promise<string[]> {
  const ch = await kv.smembers(K.guildChannels(id));
  ch.sort((a, b) =>
    a === "general" ? -1 : b === "general" ? 1 : a.localeCompare(b)
  );
  return ch.length ? ch : ["general"];
}

export async function addGuildChannel(id: string, name: string): Promise<void> {
  await kv.sadd(K.guildChannels(id), name);
}

export async function removeGuildChannel(id: string, name: string): Promise<void> {
  await kv.srem(K.guildChannels(id), name);
}

export function getGuildMembers(id: string): Promise<string[]> {
  return kv.smembers(K.guildMembers(id));
}

export function isGuildMember(id: string, handle: string): Promise<boolean> {
  return kv.shas(K.guildMembers(id), handle);
}

export async function createInvite(id: string): Promise<string> {
  const code = randomId(6);
  await kv.hset(K.invite(code), "gid", id);
  return code;
}

export async function resolveInvite(code: string): Promise<string | null> {
  const h = await kv.hgetall(K.invite(code));
  return h?.gid || null;
}

export async function joinGuild(handle: string, id: string): Promise<Guild | null> {
  const g = await getGuild(id);
  if (!g) return null;
  await Promise.all([
    kv.sadd(K.guildMembers(id), handle),
    kv.sadd(K.userGuilds(handle), id),
  ]);
  return g;
}

export async function leaveGuild(handle: string, id: string): Promise<void> {
  await Promise.all([
    kv.srem(K.guildMembers(id), handle),
    kv.srem(K.userGuilds(handle), id),
  ]);
}

export async function addGuildMessage(
  id: string,
  channel: string,
  msg: Message
): Promise<void> {
  await kv.lpushTrim(K.gchan(id, channel), msg, MAX_PER_CHANNEL);
}

export function getGuildMessages(id: string, channel: string, since: number) {
  return readMessages(K.gchan(id, channel), since);
}
