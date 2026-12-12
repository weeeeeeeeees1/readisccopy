"use client";

/**
 * Relay Village — a retro, tile-based 2D pixel-art social hangout on Home.
 *
 * The player is the signed-in user's real avatar (their saved AvatarConfig);
 * the villagers are REAL people drawn from the same synced avatar configs.
 * Clicking a friend opens their real profile or a real DM. There is no
 * fabricated activity and no fake people.
 *
 * Movement is multiplayer when a PartyKit room is configured (villageHost):
 * everyone in the friends-aware public room moves live, interpolated from the
 * room's position stream. Without a room configured, friends who are online
 * appear at idle positions (presence-based) as a graceful fallback.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  sanitizeConfig,
  DEFAULT_AVATAR,
  type AvatarConfig,
} from "../lib/avatar";
import { drawAvatar, SPRITE_H, type Facing } from "../lib/avatar2d";
import { useVillageRoom } from "../lib/villageRoom";

const SCALE = 4;
const BOUND = 120;
const SPEED = 85;

// deterministic idle slots around the plaza (north-biased, in view on spawn)
const SLOTS: [number, number][] = [
  [-46, 2], [48, -6], [-28, -34], [30, -30], [-66, -20], [64, -18],
  [-14, 20], [18, 22], [-52, 36], [56, 34],
];

type Villager = {
  name: string;
  config: AvatarConfig;
  x: number;
  y: number;
  online: boolean;
  status?: string;
  dir: Facing;
  flip: boolean;
  moving: boolean;
  isFriend: boolean;
};

type Ctx = CanvasRenderingContext2D;
const rect = (ctx: Ctx, x: number, y: number, w: number, h: number, c: string) => {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h));
};

function drawTree(ctx: Ctx, sx: number, by: number, s: number) {
  rect(ctx, sx - 2 * s, by - 6 * s, 4 * s, 6 * s, "#6b4c2f");
  rect(ctx, sx - 7 * s, by - 16 * s, 14 * s, 10 * s, "#17121d");
  rect(ctx, sx - 6 * s, by - 15 * s, 12 * s, 6 * s, "#3f7a3f");
  rect(ctx, sx - 6 * s, by - 12 * s, 12 * s, 5 * s, "#4f8a4a");
  rect(ctx, sx - 3 * s, by - 14 * s, 2 * s, 2 * s, "#6fae5a");
}

function drawClubhouse(ctx: Ctx, sx: number, by: number, s: number) {
  const W = 34 * s;
  const H = 20 * s;
  const x = sx - W / 2;
  rect(ctx, x - s, by - H - s, W + 2 * s, H + 2 * s, "#17121d");
  rect(ctx, x, by - H, W, H, "#efe6d2");
  rect(ctx, x, by - H / 3, W, H / 3, "#ddd1b6");
  rect(ctx, x - 2 * s, by - H - 8 * s, W + 4 * s, 8 * s, "#17121d");
  rect(ctx, x - s, by - H - 7 * s, W + 2 * s, 7 * s, "#7a4a3a");
  rect(ctx, x - s, by - H - 7 * s, W + 2 * s, 2 * s, "#8a5546");
  rect(ctx, sx - 4 * s, by - 11 * s, 8 * s, 11 * s, "#17121d");
  rect(ctx, sx - 3 * s, by - 10 * s, 6 * s, 10 * s, "#5a3d2b");
  rect(ctx, x + 5 * s, by - H + 5 * s, 6 * s, 6 * s, "#9fc7d6");
  rect(ctx, x + W - 11 * s, by - H + 5 * s, 6 * s, 6 * s, "#9fc7d6");
  rect(ctx, sx - 3 * s, by - H - 4 * s, 6 * s, 3 * s, "#8a6bff");
}

function drawBench(ctx: Ctx, sx: number, by: number, s: number) {
  rect(ctx, sx - 9 * s, by - 6 * s, 18 * s, 6 * s, "#17121d");
  rect(ctx, sx - 8 * s, by - 5 * s, 16 * s, 2 * s, "#8a6239");
  rect(ctx, sx - 8 * s, by - 3 * s, 2 * s, 3 * s, "#6b4c2f");
  rect(ctx, sx + 6 * s, by - 3 * s, 2 * s, 3 * s, "#6b4c2f");
  rect(ctx, sx - 8 * s, by - 9 * s, 16 * s, 3 * s, "#8a6239");
}

function drawBoard(ctx: Ctx, sx: number, by: number, s: number) {
  rect(ctx, sx - s, by - 8 * s, 2 * s, 8 * s, "#6b4c2f");
  rect(ctx, sx - 7 * s, by - 16 * s, 14 * s, 10 * s, "#17121d");
  rect(ctx, sx - 6 * s, by - 15 * s, 12 * s, 8 * s, "#8a6239");
  rect(ctx, sx - 5 * s, by - 14 * s, 10 * s, 6 * s, "#f3ecdb");
  rect(ctx, sx - 4 * s, by - 13 * s, 6 * s, 1 * s, "#8a6bff");
  rect(ctx, sx - 4 * s, by - 11 * s, 8 * s, 1 * s, "#b7a98a");
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export default function Hangout({
  me,
  myConfig,
  friends,
  configs,
  statuses,
  isOnline,
  onProfile,
  onDM,
  onAddFriend,
  active,
  villageHost,
}: {
  me: string;
  myConfig?: AvatarConfig | string | null;
  friends: string[];
  configs: Record<string, string | undefined>;
  statuses?: Record<string, string | undefined>;
  isOnline: (h: string) => boolean;
  onProfile: (h: string) => void;
  onDM: (h: string) => void;
  onAddFriend?: () => void;
  active: boolean;
  villageHost?: string;
}) {
  const myCfg = useMemo(
    () => sanitizeConfig(myConfig ?? null) ?? DEFAULT_AVATAR,
    [myConfig]
  );

  const friendSet = useMemo(() => new Set(friends), [friends]);
  const friendSetRef = useRef(friendSet);
  friendSetRef.current = friendSet;
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  // Live multiplayer room (when a PartyKit host is configured). Inert otherwise.
  const multiplayer = !!villageHost;
  const village = useVillageRoom({
    me,
    myConfig: myCfg,
    enabled: multiplayer,
    host: villageHost,
  });
  const sampleRef = useRef(village.sample);
  sampleRef.current = village.sample;
  const sendRef = useRef(village.send);
  sendRef.current = village.send;
  // "Live" only when a configured room is actually connected. Until then (and if
  // it never connects — room not deployed, secret mismatch, etc.) we show the
  // presence fallback below, so the village is never empty because of config.
  const live = multiplayer && village.connected;
  const liveRef = useRef(live);
  liveRef.current = live;

  // Online friends at deterministic idle slots. Used when there is no room, and
  // as the fallback whenever a configured room is not (yet) connected.
  const villagers = useMemo<Villager[]>(() => {
    const online = friends.filter((f) => isOnline(f));
    return online.slice(0, SLOTS.length).map((name, i) => ({
      name,
      config: sanitizeConfig(configs[name] ?? null) ?? DEFAULT_AVATAR,
      x: SLOTS[i][0],
      y: SLOTS[i][1],
      online: true,
      status: statuses?.[name],
      dir: "down" as Facing,
      flip: false,
      moving: false,
      isFriend: true,
    }));
  }, [friends, configs, statuses, isOnline]);

  // How many OTHER people are present (drives the empty state).
  const othersCount = live ? village.count : villagers.length;

  // Show "Connecting…" only briefly. If a configured room never connects, hide
  // the indicator rather than trapping the user on it — the room keeps retrying
  // silently and online friends remain visible via the fallback above.
  const [connectingVisible, setConnectingVisible] = useState(false);
  useEffect(() => {
    if (!multiplayer || village.connected) {
      setConnectingVisible(false);
      return;
    }
    setConnectingVisible(true);
    const t = setTimeout(() => setConnectingVisible(false), 7000);
    return () => clearTimeout(t);
  }, [multiplayer, village.connected]);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const player = useRef({ x: 0, y: 30 });
  const facingRef = useRef<{ dir: Facing; flip: boolean }>({ dir: "down", flip: false });
  const keys = useRef<Record<string, boolean>>({});
  const villagersRef = useRef(villagers);
  villagersRef.current = villagers;
  const [selected, setSelected] = useState<Villager | null>(null);
  const selRef = useRef<Villager | null>(null);
  selRef.current = selected;

  // keyboard (ignored while typing in a field)
  useEffect(() => {
    if (!active) return;
    const typing = () => {
      const el = document.activeElement;
      return !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    };
    const d = (e: KeyboardEvent) => {
      if (typing()) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        if (k.startsWith("arrow")) e.preventDefault();
        keys.current[k] = true;
      }
    };
    const u = (e: KeyboardEvent) => (keys.current[e.key.toLowerCase()] = false);
    window.addEventListener("keydown", d);
    window.addEventListener("keyup", u);
    return () => {
      keys.current = {};
      window.removeEventListener("keydown", d);
      window.removeEventListener("keyup", u);
    };
  }, [active]);

  // render loop — only while the Hangout tab is active
  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let last = performance.now();
    let anim = 0;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(r.width));
      canvas.height = Math.max(1, Math.floor(r.height));
    };
    resize();
    window.addEventListener("resize", resize);

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const cw = canvas.width;
      const ch = canvas.height;

      // Who else is present this frame: live interpolated peers in multiplayer,
      // otherwise the static presence slots. Stored on villagersRef so the click
      // handler hit-tests exactly what was drawn.
      let vs: Villager[];
      if (liveRef.current) {
        vs = sampleRef.current(now).map((p) => ({
          name: p.handle,
          config: p.config,
          x: p.x,
          y: p.y,
          online: true,
          status: statusesRef.current?.[p.handle],
          dir: p.dir,
          flip: p.flip,
          moving: p.moving,
          isFriend: friendSetRef.current.has(p.handle),
        }));
      } else {
        vs = villagersRef.current;
      }
      villagersRef.current = vs;

      const k = keys.current;
      let dx = 0;
      let dy = 0;
      if (k["w"] || k["arrowup"]) dy -= 1;
      if (k["s"] || k["arrowdown"]) dy += 1;
      if (k["a"] || k["arrowleft"]) dx -= 1;
      if (k["d"] || k["arrowright"]) dx += 1;
      const moving = dx !== 0 || dy !== 0;
      if (moving) {
        const l = Math.hypot(dx, dy);
        const nx = player.current.x + (dx / l) * SPEED * dt;
        const ny = player.current.y + (dy / l) * SPEED * dt;
        let ok = true;
        for (const v of vs) if (Math.hypot(nx - v.x, ny - v.y) < 13) ok = false;
        if (ok) {
          player.current.x = Math.max(-BOUND, Math.min(BOUND, nx));
          player.current.y = Math.max(-BOUND, Math.min(BOUND, ny));
        }
        if (Math.abs(dx) > Math.abs(dy)) facingRef.current = { dir: "side", flip: dx < 0 };
        else facingRef.current = { dir: dy < 0 ? "up" : "down", flip: false };
        anim += dt * 8;
      } else {
        anim = 0;
      }
      const step = moving ? (Math.floor(anim) % 2 === 0 ? 1 : 2) : 0;

      // stream my position to the room (throttled inside send)
      if (liveRef.current) {
        sendRef.current(
          player.current.x,
          player.current.y,
          facingRef.current.dir,
          facingRef.current.flip,
          moving
        );
      }
      // walk cadence for remote movers (free-running, independent of my input)
      const peerStep = Math.floor(now / 130) % 2 === 0 ? 1 : 2;

      const camX = cw / 2 - player.current.x * SCALE;
      const camY = ch / 2 - player.current.y * SCALE;
      const wx = (x: number) => x * SCALE + camX;
      const wy = (y: number) => y * SCALE + camY;

      // ground
      ctx.fillStyle = "#5ea860";
      ctx.fillRect(0, 0, cw, ch);
      const T = 16 * SCALE;
      const sX = Math.floor(-camX / T) * T + (camX % T);
      const sY = Math.floor(-camY / T) * T + (camY % T);
      for (let gx = sX; gx < cw; gx += T) {
        for (let gy = sY; gy < ch; gy += T) {
          const tx = Math.round((gx - camX) / T);
          const ty = Math.round((gy - camY) / T);
          if ((tx + ty) % 2 === 0) rect(ctx, gx, gy, T, T, "#69b56b");
          rect(ctx, gx + 3 * SCALE, gy + 5 * SCALE, SCALE, SCALE, "#4f9a55");
          rect(ctx, gx + 10 * SCALE, gy + 11 * SCALE, SCALE, SCALE, "#4f9a55");
        }
      }
      rect(ctx, wx(-16), 0, 32 * SCALE, ch, "#c8a06a");
      rect(ctx, 0, wy(-16), cw, 32 * SCALE, "#c8a06a");
      ctx.fillStyle = "#d9b483";
      ctx.beginPath();
      ctx.arc(wx(0), wy(0), 42 * SCALE, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8a6239";
      ctx.lineWidth = 3 * SCALE;
      ctx.strokeRect(
        wx(-BOUND - 8),
        wy(-BOUND - 8),
        (BOUND + 8) * 2 * SCALE,
        (BOUND + 8) * 2 * SCALE
      );

      const shadow = (x: number, y: number, r: number) => {
        ctx.fillStyle = "rgba(0,0,0,0.16)";
        ctx.beginPath();
        ctx.ellipse(wx(x), wy(y), r * SCALE, r * 0.42 * SCALE, 0, 0, Math.PI * 2);
        ctx.fill();
      };

      type Item = { y: number; draw: () => void };
      const items: Item[] = [];
      items.push({ y: -52, draw: () => drawClubhouse(ctx, wx(-58), wy(-52), SCALE) });
      items.push({ y: -40, draw: () => drawBoard(ctx, wx(64), wy(-40), SCALE) });
      items.push({ y: 30, draw: () => drawBench(ctx, wx(54), wy(30), SCALE) });
      const trees: [number, number][] = [
        [-92, 40], [90, 44], [-44, 70], [96, -18], [-98, -14], [34, 80],
      ];
      for (const [tx, ty] of trees)
        items.push({ y: ty, draw: () => drawTree(ctx, wx(tx), wy(ty), SCALE) });
      for (const v of vs)
        items.push({
          y: v.y,
          draw: () => {
            shadow(v.x, v.y, 6);
            drawAvatar(
              ctx,
              v.config,
              wx(v.x),
              wy(v.y),
              SCALE,
              v.dir,
              v.moving ? peerStep : 0,
              v.flip
            );
          },
        });
      items.push({
        y: player.current.y,
        draw: () => {
          shadow(player.current.x, player.current.y, 6);
          drawAvatar(
            ctx,
            myCfg,
            wx(player.current.x),
            wy(player.current.y),
            SCALE,
            facingRef.current.dir,
            step,
            facingRef.current.flip
          );
        },
      });
      items.sort((a, b) => a.y - b.y);
      for (const it of items) it.draw();

      const tag = (x: number, feetY: number, name: string, online: boolean, sel: boolean) => {
        const topY = wy(feetY) - SPRITE_H * SCALE - 8;
        ctx.font = "bold 13px ui-sans-serif, system-ui, sans-serif";
        const tw = ctx.measureText(name).width + 24;
        const tx = wx(x) - tw / 2;
        ctx.fillStyle = "rgba(21,20,26,0.88)";
        roundRect(ctx, tx, topY - 15, tw, 20, 10);
        ctx.fill();
        if (sel) {
          ctx.strokeStyle = "#8a6bff";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.fillStyle = online ? "#3ddc97" : "#7a7684";
        ctx.beginPath();
        ctx.arc(tx + 11, topY - 5, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#f4f2f7";
        ctx.textBaseline = "middle";
        ctx.fillText(name, tx + 18, topY - 5);
      };
      for (const v of vs) tag(v.x, v.y, v.name, v.online, selRef.current?.name === v.name);
      tag(player.current.x, player.current.y, me, true, false);

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [active, myCfg, me]);

  const onClick = (e: React.MouseEvent) => {
    const canvas = canvasRef.current!;
    const r = canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const camX = canvas.width / 2 - player.current.x * SCALE;
    const camY = canvas.height / 2 - player.current.y * SCALE;
    let hit: Villager | null = null;
    for (const v of villagersRef.current) {
      const sx = v.x * SCALE + camX;
      const feet = v.y * SCALE + camY;
      if (px > sx - 8 * SCALE && px < sx + 8 * SCALE && py > feet - SPRITE_H * SCALE && py < feet)
        hit = v;
    }
    setSelected(hit);
  };

  return (
    <div className="hangout">
      <canvas ref={canvasRef} className="hangout-canvas" onClick={onClick} />
      <div className="hangout-hud">
        <span className="hangout-badge">Relay Village</span>
        {multiplayer && (village.connected || connectingVisible) && (
          <span className={`hangout-live ${village.connected ? "on" : ""}`}>
            <span className="rv-dot on" />
            {village.connected ? "Live" : "Connecting…"}
          </span>
        )}
        <span className="hangout-hint">WASD / arrows to move · click someone</span>
      </div>

      {othersCount === 0 && (
        <div className="hangout-empty">
          <strong>You&rsquo;ve got the village to yourself</strong>
          <p>
            Wander around with WASD. When {live ? "people" : "friends"} come
            online they&rsquo;ll show up here to hang out.
          </p>
          {onAddFriend && (
            <button className="btnp primary" onClick={onAddFriend}>
              Add a friend
            </button>
          )}
        </div>
      )}

      {selected && (
        <div className="hangout-menu">
          <div className="hangout-menu-head">
            <span className={`rv-dot ${selected.online ? "on" : "off"}`} />
            <strong>{selected.name}</strong>
            {!selected.isFriend && <span className="hangout-menu-tag">not friends yet</span>}
          </div>
          {selected.status && <div className="hangout-menu-status">{selected.status}</div>}
          {selected.isFriend ? (
            <>
              <button
                onClick={() => {
                  onProfile(selected.name);
                  setSelected(null);
                }}
              >
                View profile
              </button>
              <button
                onClick={() => {
                  onDM(selected.name);
                  setSelected(null);
                }}
              >
                Send message
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  onProfile(selected.name);
                  setSelected(null);
                }}
              >
                View profile
              </button>
              {onAddFriend && (
                <button
                  onClick={() => {
                    onAddFriend();
                    setSelected(null);
                  }}
                >
                  Add friend
                </button>
              )}
            </>
          )}
          <button className="hangout-menu-close" onClick={() => setSelected(null)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
