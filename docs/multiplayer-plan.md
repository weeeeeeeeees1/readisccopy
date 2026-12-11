# Relay Village — Multiplayer Architecture

Status: **implemented** (transport + room + client), ships behind config. One
global, friends-aware **public** room where everyone signed in can move around
live. The client decides how to surface friends vs. strangers; the room server
does not know the social graph.

## Decision (chosen)

- **Transport: PartyKit on Cloudflare Durable Objects** (Option B). One room
  object holds authoritative state and relays position snapshots at a fixed
  tick. Flat, cheap, purpose-built — unlike fanning movement through Pusher,
  which bills per message and would explode under continuous movement.
- **Room model:** one global room (`main`). The key is `village:<id>`-shaped so
  per-server rooms are a later addition without protocol changes.
- **Friends-aware:** everyone in the room is visible and moves; the client marks
  friends and gates "Send message" to them (strangers get "View profile" / "Add
  friend"). No social graph on the server.

## Pieces

| File | Role |
|---|---|
| `party/village.ts` | The room server (runs on Durable Objects via PartyKit). Auth at the door, position validation, 10 Hz coalesced snapshots, join/leave. |
| `app/api/village/token/route.ts` | Mints a short-lived HMAC token from the real server session (`serverIdentity()`), so the room trusts the player's identity, not a client claim. |
| `app/lib/villageRoom.ts` | `useVillageRoom()` client hook: connects via `partysocket`, interpolates peers ~100 ms behind, sends my position ~5 Hz while moving. Inert when unconfigured. |
| `app/components/Hangout.tsx` | Renders live peers when connected; falls back to presence-slot idle friends otherwise. |
| `app/api/config/route.ts` | Advertises `village.host` to the client only when host + secret are both set. |

## Protocol (client ⇄ room)

```
client → server
  { t:"hello", config }                     once, after connect (and on avatar change)
  { t:"move",  x, y, dir, flip, moving }     ~5 Hz while moving, +1 on stop
server → client
  { t:"welcome", you, players:[Player] }     full roster incl. configs
  { t:"join",    player:Player }             someone arrived
  { t:"left",    handle }                    someone left
  { t:"state",   players:[{h,x,y,d,f,m}] }   ~10 Hz position snapshot (movers only)
```

- **Send rate:** 5 Hz moving, 0 Hz idle (one final "stopped" packet). Idle
  players cost nothing.
- **Interpolation:** peers render 100 ms in the past, lerped between the last two
  snapshots, so 5 Hz input looks smooth. The local player renders immediately.

## Auth & validation

- **Identity:** `/api/village/token` signs `{ h: handle, exp }` (HMAC-SHA256,
  120 s TTL) with `VILLAGE_TOKEN_SECRET`. The room verifies it in a **static**
  `onBeforeConnect` and rejects anything invalid/expired (401). The handle in the
  token is the only identity the room uses — a client cannot move someone else.
- **Server-side checks:** positions clamped to world bounds; implausible
  "teleport" deltas snapped back; inbound messages rate-limited (15/s per
  connection); room capped (40).
- **Disconnect:** PartyKit fires `onClose`/`onError`; the room drops the player
  and broadcasts `left`. Token expiry means a dropped socket can't be replayed.

## Verification done

- **Backend (deterministic, Node WS clients vs. live room):** bad token
  rejected; peer join observed; roster delivered; a walking client's X streamed
  `10→25→…→100` to the other client (10 Hz snapshots between 5 Hz sends).
- **Visual (headless browser observer):** a browser user renders a separate
  networked user, with that user's own avatar + name tag, moving to networked
  positions and back. See the PR screenshots.

## Deploy (the part that needs your action)

Multiplayer is **off** until a room is deployed and both env vars are set;
without them the village still works (online friends at idle positions).

1. `npx partykit deploy` (from the repo root; uses `partykit.json`). Note the
   host it prints, e.g. `relay-village.<username>.partykit.dev`.
2. Give the room the secret:
   `npx partykit env add VILLAGE_TOKEN_SECRET` (any long random string).
3. In Vercel (or `.env.local`): set `NEXT_PUBLIC_PARTYKIT_HOST` to that host and
   `VILLAGE_TOKEN_SECRET` to the **same** value, then redeploy.
4. Local dev: `npx partykit dev` (serves `127.0.0.1:1999`) alongside
   `npm run dev`, with both env vars set.

## Not in scope for v1 (clean follow-ups)

- World persistence, player-to-player collision, in-world chat bubbles/emotes.
- Per-server hangout rooms (`village:<guildId>`).
- Prefilled "Add friend" from a stranger's handle in the village menu.
