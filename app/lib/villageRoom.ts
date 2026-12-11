"use client";

/**
 * useVillageRoom — client transport for the Relay Village multiplayer room.
 *
 * Connects to the PartyKit room (one global room "main") over a WebSocket via
 * partysocket, authenticating each (re)connection with a fresh short-lived
 * token from /api/village/token. Other players' positions stream in at ~10 Hz
 * and are rendered ~100 ms in the past with linear interpolation so movement
 * looks smooth despite the low packet rate. The local player's own position is
 * sent at ~5 Hz while moving (plus one packet on the stop edge).
 *
 * The hook writes peer state into a ref (read each animation frame by the
 * renderer) and exposes stable send/sample callbacks, so enabling multiplayer
 * does not re-subscribe or re-render the game loop. When disabled it is inert.
 *
 * Transport contract mirrors party/village.ts.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import PartySocket from "partysocket";
import { sanitizeConfig, DEFAULT_AVATAR, type AvatarConfig } from "./avatar";
import type { Facing } from "./avatar2d";

const ROOM = "main";
const RENDER_DELAY = 100; // ms we render other players behind real time
const SEND_INTERVAL = 180; // ms between position packets while moving (~5 Hz)
const BUFFER_MAX = 5;

type Dir = Facing; // "down" | "up" | "side"

type Sample = { t: number; x: number; y: number; dir: Dir; flip: boolean; moving: boolean };

type Peer = {
  handle: string;
  config: AvatarConfig;
  buf: Sample[]; // newest last
};

/** A peer sampled at a render time, ready to draw. */
export type VillagePeer = {
  handle: string;
  config: AvatarConfig;
  x: number;
  y: number;
  dir: Dir;
  flip: boolean;
  moving: boolean;
};

type ServerPlayer = {
  handle: string;
  config: unknown;
  x: number;
  y: number;
  dir: Dir;
  flip: boolean;
  moving: boolean;
};
type StatePos = { h: string; x: number; y: number; d: Dir; f: boolean; m: boolean };

const cfgOf = (c: unknown): AvatarConfig => sanitizeConfig(c ?? null) ?? DEFAULT_AVATAR;

export function useVillageRoom(opts: {
  me: string;
  myConfig: AvatarConfig;
  enabled: boolean;
  host?: string;
}) {
  const { me, myConfig, enabled, host } = opts;

  const peersRef = useRef<Map<string, Peer>>(new Map());
  const socketRef = useRef<PartySocket | null>(null);
  const [connected, setConnected] = useState(false);
  const [count, setCount] = useState(0);

  const meRef = useRef(me);
  meRef.current = me;
  const myConfigRef = useRef(myConfig);
  myConfigRef.current = myConfig;

  const lastSendRef = useRef(0);
  const sentMovingRef = useRef(false);
  const lastHelloRef = useRef("");

  const refreshCount = useCallback(() => {
    setCount(peersRef.current.size);
  }, []);

  const pushSample = useCallback((p: Peer, s: Sample) => {
    p.buf.push(s);
    if (p.buf.length > BUFFER_MAX) p.buf.shift();
  }, []);

  useEffect(() => {
    if (!enabled || !host) {
      setConnected(false);
      return;
    }

    let closed = false;
    const socket = new PartySocket({
      host,
      room: ROOM,
      // fresh token per connection attempt (tokens are short-lived)
      query: async () => {
        try {
          const r = await fetch("/api/village/token", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ me: meRef.current }),
          });
          if (!r.ok) return {};
          const d = (await r.json()) as { token?: string };
          return d.token ? { token: d.token } : {};
        } catch {
          return {};
        }
      },
    });
    socketRef.current = socket;

    const sendHello = () => {
      lastHelloRef.current = JSON.stringify(myConfigRef.current);
      socket.send(JSON.stringify({ t: "hello", config: myConfigRef.current }));
    };

    const onOpen = () => {
      if (closed) return;
      setConnected(true);
      sentMovingRef.current = false;
      sendHello();
    };
    const onClose = () => {
      setConnected(false);
    };
    const onMessage = (ev: MessageEvent) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
      } catch {
        return;
      }
      const now = performance.now();
      const mine = meRef.current;

      if (msg.t === "welcome") {
        const players = (msg.players as ServerPlayer[]) || [];
        const map = peersRef.current;
        map.clear();
        for (const p of players) {
          if (p.handle === mine) continue;
          map.set(p.handle, {
            handle: p.handle,
            config: cfgOf(p.config),
            buf: [{ t: now, x: p.x, y: p.y, dir: p.dir, flip: p.flip, moving: false }],
          });
        }
        refreshCount();
        return;
      }

      if (msg.t === "join") {
        const p = msg.player as ServerPlayer;
        if (!p || p.handle === mine) return;
        peersRef.current.set(p.handle, {
          handle: p.handle,
          config: cfgOf(p.config),
          buf: [{ t: now, x: p.x, y: p.y, dir: p.dir, flip: p.flip, moving: false }],
        });
        refreshCount();
        return;
      }

      if (msg.t === "left") {
        const h = msg.handle as string;
        if (peersRef.current.delete(h)) refreshCount();
        return;
      }

      if (msg.t === "state") {
        const players = (msg.players as StatePos[]) || [];
        const map = peersRef.current;
        let changed = false;
        for (const sp of players) {
          if (sp.h === mine) continue;
          const peer = map.get(sp.h);
          if (!peer) {
            // position for someone we haven't seen a hello for yet
            map.set(sp.h, {
              handle: sp.h,
              config: DEFAULT_AVATAR,
              buf: [{ t: now, x: sp.x, y: sp.y, dir: sp.d, flip: sp.f, moving: sp.m }],
            });
            changed = true;
            continue;
          }
          pushSample(peer, { t: now, x: sp.x, y: sp.y, dir: sp.d, flip: sp.f, moving: sp.m });
        }
        if (changed) refreshCount();
        return;
      }
    };

    socket.addEventListener("open", onOpen);
    socket.addEventListener("close", onClose);
    socket.addEventListener("message", onMessage);

    return () => {
      closed = true;
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("message", onMessage);
      socket.close();
      socketRef.current = null;
      peersRef.current.clear();
      setConnected(false);
      setCount(0);
    };
  }, [enabled, host, pushSample, refreshCount]);

  // If my avatar loads or changes after connecting, refresh it for everyone.
  useEffect(() => {
    if (!connected) return;
    const s = socketRef.current;
    if (!s || s.readyState !== 1) return;
    const json = JSON.stringify(myConfig);
    if (json === lastHelloRef.current) return;
    lastHelloRef.current = json;
    s.send(JSON.stringify({ t: "hello", config: myConfig }));
  }, [connected, myConfig]);

  /** Send my position. Throttled to ~5 Hz while moving; one packet on stop. */
  const send = useCallback(
    (x: number, y: number, dir: Dir, flip: boolean, moving: boolean) => {
      const s = socketRef.current;
      if (!s || s.readyState !== 1) return;
      const now = performance.now();
      if (moving) {
        if (now - lastSendRef.current < SEND_INTERVAL) return;
      } else if (!sentMovingRef.current) {
        return; // idle and already told the server we stopped — stay silent
      }
      lastSendRef.current = now;
      sentMovingRef.current = moving;
      s.send(
        JSON.stringify({ t: "move", x: Math.round(x), y: Math.round(y), dir, flip, moving })
      );
    },
    []
  );

  /** Interpolated snapshot of every other player, RENDER_DELAY ms in the past. */
  const sample = useCallback((nowMs: number): VillagePeer[] => {
    const target = nowMs - RENDER_DELAY;
    const out: VillagePeer[] = [];
    for (const peer of peersRef.current.values()) {
      const buf = peer.buf;
      if (buf.length === 0) continue;
      let a = buf[0];
      let b = buf[buf.length - 1];
      // find the pair straddling `target`
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= target && buf[i + 1].t >= target) {
          a = buf[i];
          b = buf[i + 1];
          break;
        }
      }
      let x = b.x;
      let y = b.y;
      if (b.t > a.t && target >= a.t && target <= b.t) {
        const f = (target - a.t) / (b.t - a.t);
        x = a.x + (b.x - a.x) * f;
        y = a.y + (b.y - a.y) * f;
      } else if (target < a.t) {
        x = a.x;
        y = a.y;
      }
      const latest = buf[buf.length - 1];
      out.push({
        handle: peer.handle,
        config: peer.config,
        x,
        y,
        dir: latest.dir,
        flip: latest.flip,
        moving: latest.moving,
      });
    }
    return out;
  }, []);

  return { connected, count, send, sample };
}
