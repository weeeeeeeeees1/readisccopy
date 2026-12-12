"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import Pusher from "pusher-js";
import { channelTopic, dmTopic } from "./lib/util";
import Icon from "./components/Icon";
import Avatar from "./components/Avatar";
import type { ScreenTrack, VoiceState } from "./components/VoiceConnection";

const VoiceConnection = dynamic(() => import("./components/VoiceConnection"), {
  ssr: false,
});
const VoiceSurface = dynamic(() => import("./components/VoiceSurface"), {
  ssr: false,
});
const HangoutPanel = dynamic(() => import("./components/HangoutPanel"), {
  ssr: false,
});
const AvatarEditor = dynamic(() => import("./components/AvatarEditor"), {
  ssr: false,
});
const Avatar3D = dynamic(() => import("./components/Avatar3D"), {
  ssr: false,
});
const Hangout = dynamic(() => import("./components/Hangout"), {
  ssr: false,
});

// ---- lightweight, XSS-safe markdown (bold/italic/strike/code/links) ----
function renderPlain(text: string, key: number): ReactNode {
  const lines = text.split("\n");
  return (
    <Fragment key={key}>
      {lines.map((l, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {l}
        </Fragment>
      ))}
    </Fragment>
  );
}
function renderInline(text: string, me: string): ReactNode[] {
  const token =
    /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|https?:\/\/[^\s]+|@[a-zA-Z0-9_-]{1,32})/;
  const nodes: ReactNode[] = [];
  let rest = text;
  let k = 0;
  while (rest.length) {
    const m = token.exec(rest);
    if (!m) {
      nodes.push(renderPlain(rest, k++));
      break;
    }
    if (m.index > 0) nodes.push(renderPlain(rest.slice(0, m.index), k++));
    const t = m[0];
    if (t.startsWith("`"))
      nodes.push(
        <code key={k++} className="md-code">
          {t.slice(1, -1)}
        </code>
      );
    else if (t.startsWith("**"))
      nodes.push(<strong key={k++}>{renderInline(t.slice(2, -2), me)}</strong>);
    else if (t.startsWith("~~"))
      nodes.push(<s key={k++}>{renderInline(t.slice(2, -2), me)}</s>);
    else if (t.startsWith("*"))
      nodes.push(<em key={k++}>{renderInline(t.slice(1, -1), me)}</em>);
    else if (t.startsWith("_"))
      nodes.push(<em key={k++}>{renderInline(t.slice(1, -1), me)}</em>);
    else if (t.startsWith("@"))
      nodes.push(
        <span
          key={k++}
          className={`md-mention${t.slice(1) === me ? " me" : ""}`}
        >
          {t}
        </span>
      );
    else
      nodes.push(
        <a
          key={k++}
          href={t}
          target="_blank"
          rel="noreferrer noopener"
          className="md-link"
        >
          {t}
        </a>
      );
    rest = rest.slice(m.index + t.length);
  }
  return nodes;
}
function renderMarkdown(text: string, me = ""): ReactNode {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts.map((part, i) =>
    part.length >= 6 && part.startsWith("```") && part.endsWith("```") ? (
      <pre key={i} className="md-codeblock">
        <code>{part.slice(3, -3).replace(/^\n/, "").replace(/\n$/, "")}</code>
      </pre>
    ) : (
      <Fragment key={i}>{renderInline(part, me)}</Fragment>
    )
  );
}


type Message = {
  id: string;
  author: string;
  content: string;
  channel: string;
  ts: number;
  image?: string;
  edited?: boolean;
  reactions?: Record<string, string[]>;
};

const EMOJI_PALETTE = ["👍", "❤️", "😂", "🎉", "😮", "😢", "🔥", "👀"];

// Icons + Avatar live in shared modules so the Hangout panel can reuse them.
type FriendState = { friends: string[]; incoming: string[]; outgoing: string[] };
type Guild = { id: string; name: string; owner: string };
type View =
  | { type: "friends" }
  | { type: "dms" } // DMs section, no conversation selected yet
  | { type: "dm"; id: string }
  | { type: "servers" } // Servers section, no server selected yet
  | { type: "channel"; gid: string; id: string }
  | { type: "voice"; gid: string };

// The dock has three primary sections; every view maps to one of them.
type DockSection = "home" | "dms" | "servers";
function sectionOf(v: View): DockSection {
  if (v.type === "friends") return "home";
  if (v.type === "dms" || v.type === "dm") return "dms";
  return "servers"; // servers | channel | voice
}
type Dialog =
  | null
  | { kind: "create" }
  | { kind: "join" }
  | { kind: "addChannel" }
  | { kind: "invite"; code: string };

const DOWNLOAD_URL =
  "https://github.com/weswurld1/readisccopy/releases/latest/download/Relay-Setup.exe";
const MAC_DOWNLOAD_URL =
  "https://github.com/weswurld1/readisccopy/releases/latest/download/Relay-mac.dmg";
const EMPTY_FRIENDS: FriendState = { friends: [], incoming: [], outgoing: [] };

export default function ChatApp({
  identity,
  onSwitch,
  switchLabel,
  accountControl,
  avatarUrl,
}: {
  identity: string;
  onSwitch?: () => void;
  switchLabel?: string;
  accountControl?: React.ReactNode;
  avatarUrl?: string;
}) {
  const [view, setView] = useState<View>({ type: "friends" });
  const section = sectionOf(view);
  // Dock popovers (Create / Profile).
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  // Remember the last conversation / server so the dock returns you there.
  const lastDmRef = useRef<string | null>(null);
  const lastServerRef = useRef<{ gid: string; id: string } | null>(null);
  const [dmSearch, setDmSearch] = useState("");
  const [homeTab, setHomeTab] = useState<"hangout" | "friends">("hangout");
  // Unread DMs: latest activity per peer (from sync) vs. a per-device last-read
  // map (localStorage). A peer is unread when its activity is newer than read.
  const [dmActivity, setDmActivity] = useState<Record<string, number>>({});
  const [dmRead, setDmRead] = useState<Record<string, number>>({});
  const dmReadSeededRef = useRef(false);

  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [channels, setChannels] = useState<string[]>(["general"]);
  const [members, setMembers] = useState<string[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dialogInput, setDialogInput] = useState("");
  const [dialogError, setDialogError] = useState("");
  const [creating, setCreating] = useState(false);

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastTypingSent = useRef(0);

  const [online, setOnline] = useState<string[]>([]);
  const [friends, setFriends] = useState<FriendState>(EMPTY_FRIENDS);
  const [durable, setDurable] = useState<boolean | null>(null);
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [configs, setConfigs] = useState<Record<string, string>>({});
  const [editingAvatar, setEditingAvatar] = useState(false);
  const [activities, setActivities] = useState<Record<string, string>>({});
  const [myActivity, setMyActivity] = useState("");
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [myStatus, setMyStatus] = useState("");
  const [profile, setProfile] = useState<string | null>(null);
  const [reactFor, setReactFor] = useState<string | null>(null);
  const [pins, setPins] = useState<Message[] | null>(null);
  const [search, setSearch] = useState<{
    q: string;
    results: Message[] | null;
  } | null>(null);
  const [sourcePick, setSourcePick] = useState<
    { id: string; name: string; thumbnail: string }[] | null
  >(null);
  const [pusher, setPusher] = useState<{ key: string; cluster: string } | null>(
    null
  );
  const pusherEnabled = !!pusher;
  const [villageHost, setVillageHost] = useState<string | null>(null);
  const [voiceAudio, setVoiceAudio] = useState(false);

  const [addInput, setAddInput] = useState("");
  const [addMsg, setAddMsg] = useState("");
  const [adding, setAdding] = useState(false); // request in flight
  const [addOk, setAddOk] = useState(false); // last result succeeded

  const [inVoice, setInVoice] = useState(false);
  const [muted, setMuted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [participants, setParticipants] = useState<string[]>([]);
  const [speakers, setSpeakers] = useState<string[]>([]);
  const [screens, setScreens] = useState<ScreenTrack[]>([]);
  const [live, setLive] = useState<{ url: string; token: string } | null>(null);
  const [showHangout, setShowHangout] = useState(true);
  const voiceSinkRef = useRef<HTMLDivElement>(null);

  const sinceRef = useRef(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const lastVoiceRoom = useRef("");
  const fileRef = useRef<HTMLInputElement>(null);
  const pusherRef = useRef<Pusher | null>(null);

  // Per-conversation composer drafts so a late response or a view switch never
  // erases text in another conversation.
  const draftsRef = useRef<Record<string, string>>({});
  const [sendError, setSendError] = useState("");
  // Scroll intent: stick to bottom only when the reader is already there (or we
  // just sent / opened a conversation). Otherwise preserve their position.
  const atBottomRef = useRef(true);
  const wantBottomRef = useRef(true);
  const [newMsgs, setNewMsgs] = useState(false);
  const [recipientPick, setRecipientPick] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState("");
  const [statusSaved, setStatusSaved] = useState(false);

  const convKey =
    view.type === "dm"
      ? `dm:${view.id}`
      : view.type === "channel"
        ? `ch:${view.gid}:${view.id}`
        : null;

  const activeGid =
    view.type === "channel" || view.type === "voice" ? view.gid : null;
  const activeGuild = guilds.find((g) => g.id === activeGid) || null;

  // Remember where you were in DMs / Servers so the dock can take you back.
  useEffect(() => {
    if (view.type === "dm") lastDmRef.current = view.id;
    if (view.type === "channel")
      lastServerRef.current = { gid: view.gid, id: view.id };
  }, [view]);

  // Dock navigation — client-side state changes only (no reload, no socket drop).
  function goHome() {
    setView({ type: "friends" });
  }
  function goDms() {
    const last = lastDmRef.current;
    if (last && friends.friends.includes(last)) setView({ type: "dm", id: last });
    else setView({ type: "dms" });
  }
  function goServers() {
    const last = lastServerRef.current;
    if (last && guilds.some((g) => g.id === last.gid))
      setView({ type: "channel", gid: last.gid, id: last.id });
    else if (guilds.length > 0)
      setView({ type: "channel", gid: guilds[0].id, id: "general" });
    else setView({ type: "servers" });
  }
  const viewKey =
    view.type === "channel"
      ? `c:${view.gid}:${view.id}`
      : view.type === "dm"
        ? `dm:${view.id}`
        : view.type;

  const isOnline = useCallback((u: string) => online.includes(u), [online]);

  // ---- load guilds + active guild channels ----
  const loadGuilds = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/guilds?me=${encodeURIComponent(identity)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as { guilds?: Guild[] };
      setGuilds(data.guilds ?? []);
    } catch {}
  }, [identity]);

  useEffect(() => {
    loadGuilds();
  }, [loadGuilds]);

  useEffect(() => {
    if (!activeGid) return;
    (async () => {
      try {
        const res = await fetch(
          `/api/guilds?me=${encodeURIComponent(identity)}&gid=${activeGid}`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as {
          channels?: string[];
          members?: string[];
        };
        setChannels(data.channels ?? ["general"]);
        setMembers(data.members ?? []);
      } catch {}
    })();
  }, [activeGid, identity]);

  const isOwner = !!activeGuild && activeGuild.owner === identity;

  // ---- sync loop: presence + friends ----
  const sync = useCallback(async () => {
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          me: identity,
          avatar: avatarUrl,
          activity: myActivity,
          status: myStatus,
        }),
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        online: string[];
        friends: FriendState | null;
        avatars: Record<string, string>;
        configs: Record<string, string>;
        activities: Record<string, string>;
        statuses: Record<string, string>;
        dmActivity?: Record<string, number>;
        durable: boolean;
      };
      setOnline(data.online ?? []);
      if (data.friends) setFriends(data.friends);
      if (data.avatars) setAvatars(data.avatars);
      if (data.configs) setConfigs(data.configs);
      if (data.activities) setActivities(data.activities);
      if (data.statuses) setStatuses(data.statuses);
      if (data.dmActivity) {
        const act = data.dmActivity;
        setDmActivity(act);
        // On a device with no stored read-map, the first sync's snapshot is the
        // baseline: treat everything already there as read so an upgrade (or a
        // new device) doesn't show a wall of false unreads. Only activity that
        // arrives after this first contact counts as unread.
        if (!dmReadSeededRef.current) {
          dmReadSeededRef.current = true;
          setDmRead((prev) =>
            Object.keys(prev).length ? prev : { ...act }
          );
        }
      }
      setDurable(data.durable);
    } catch {}
  }, [identity, avatarUrl, myActivity, myStatus]);

  // ---- unread DM tracking ----
  // Load this device's last-read map for the signed-in identity.
  useEffect(() => {
    dmReadSeededRef.current = false;
    if (typeof window === "undefined" || !identity) {
      setDmRead({});
      return;
    }
    try {
      const raw = localStorage.getItem(`relay-dmread:${identity}`);
      if (raw) {
        setDmRead(JSON.parse(raw) as Record<string, number>);
        dmReadSeededRef.current = true;
      } else {
        setDmRead({});
      }
    } catch {
      setDmRead({});
    }
  }, [identity]);

  // Persist the last-read map whenever it changes.
  useEffect(() => {
    if (typeof window === "undefined" || !identity) return;
    if (!dmReadSeededRef.current) return;
    try {
      localStorage.setItem(`relay-dmread:${identity}`, JSON.stringify(dmRead));
    } catch {}
  }, [dmRead, identity]);

  // Mark the open DM read as its activity / messages advance.
  useEffect(() => {
    if (view.type !== "dm") return;
    const peer = view.id;
    const latest = Math.max(
      dmActivity[peer] ?? 0,
      messages.length ? messages[messages.length - 1].ts : 0
    );
    if (latest <= 0) return;
    setDmRead((prev) =>
      (prev[peer] ?? 0) >= latest ? prev : { ...prev, [peer]: latest }
    );
  }, [view, dmActivity, messages]);

  // Peers with activity newer than what this device has read.
  const unreadPeers = useMemo(() => {
    const set = new Set<string>();
    for (const f of friends.friends) {
      if ((dmActivity[f] ?? 0) > (dmRead[f] ?? 0)) set.add(f);
    }
    return set;
  }, [friends.friends, dmActivity, dmRead]);

  // ask for notification permission once
  useEffect(() => {
    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {});
    }
  }, []);

  function notify(m: Message) {
    if (typeof Notification === "undefined" || Notification.permission !== "granted")
      return;
    const mentioned = m.content.includes(`@${identity}`);
    if (!mentioned && !document.hidden) return;
    try {
      new Notification(mentioned ? `${m.author} mentioned you` : m.author, {
        body: m.content.slice(0, 140) || "sent an image",
      });
    } catch {}
  }

  // desktop app (Electron) bridge: game detection + screen-share source picker
  useEffect(() => {
    const relay = (
      window as unknown as {
        relay?: {
          onActivity?: (cb: (g: string | null) => void) => void;
          onPickSource?: (
            cb: (s: { id: string; name: string; thumbnail: string }[]) => void
          ) => void;
        };
      }
    ).relay;
    relay?.onActivity?.((g) => setMyActivity(g || ""));
    relay?.onPickSource?.((list) => setSourcePick(list));
  }, []);

  function chooseSource(id: string | null) {
    const relay = (
      window as unknown as { relay?: { chooseSource?: (id: string | null) => void } }
    ).relay;
    relay?.chooseSource?.(id);
    setSourcePick(null);
  }

  useEffect(() => {
    sync();
    const id = setInterval(sync, 3000);
    return () => clearInterval(id);
  }, [sync]);

  // ---- message loop (channel or dm) ----
  useEffect(() => {
    setMessages([]);
    sinceRef.current = 0;
  }, [viewKey]);

  const pollMessages = useCallback(async () => {
    let url = "";
    if (view.type === "channel") {
      url = `/api/messages?guild=${view.gid}&channel=${encodeURIComponent(view.id)}&since=${sinceRef.current}`;
    } else if (view.type === "dm") {
      url = `/api/dm?me=${encodeURIComponent(identity)}&peer=${encodeURIComponent(view.id)}&since=${sinceRef.current}`;
    } else {
      return;
    }
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { messages: Message[] };
      if (data.messages?.length) {
        sinceRef.current = data.messages[data.messages.length - 1].ts;
        setMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const next = [...prev];
          for (const m of data.messages) if (!seen.has(m.id)) next.push(m);
          return next;
        });
      }
    } catch {}
  }, [identity, view]);

  useEffect(() => {
    if (view.type !== "channel" && view.type !== "dm") return;
    pollMessages();
    // With Pusher, this is just a slow safety net; without it, it's the engine.
    const id = setInterval(pollMessages, pusherEnabled ? 10000 : 1500);
    return () => clearInterval(id);
  }, [pollMessages, view.type, pusherEnabled]);

  // ---- realtime: fetch config, connect Pusher, subscribe to active topic ----
  useEffect(() => {
    fetch("/api/config", { cache: "no-store" })
      .then((r) => r.json())
      .then(
        (d: {
          pusher?: { key: string; cluster: string } | null;
          village?: { host: string } | null;
          voice?: boolean;
        }) => {
          if (d.pusher) setPusher(d.pusher);
          if (d.village?.host) setVillageHost(d.village.host);
          setVoiceAudio(!!d.voice);
        }
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!pusher) return;
    const p = new Pusher(pusher.key, { cluster: pusher.cluster });
    pusherRef.current = p;
    return () => {
      p.disconnect();
      pusherRef.current = null;
    };
  }, [pusher]);

  useEffect(() => {
    const p = pusherRef.current;
    if (!p) return;
    let topic = "";
    if (view.type === "channel") topic = channelTopic(view.gid, view.id);
    else if (view.type === "dm") topic = dmTopic(identity, view.id);
    else return;
    const ch = p.subscribe(topic);
    const onNew = (m: Message) => {
      setMessages((prev) =>
        prev.some((x) => x.id === m.id) ? prev : [...prev, m]
      );
      if (m.ts > sinceRef.current) sinceRef.current = m.ts;
      if (m.author !== identity) notify(m);
    };
    const onUpdate = (m: Message) =>
      setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
    const onDelete = (d: { id: string }) =>
      setMessages((prev) => prev.filter((x) => x.id !== d.id));
    const onTyping = (d: { user: string }) => {
      if (d.user === identity) return;
      setTyping((prev) => (prev.includes(d.user) ? prev : [...prev, d.user]));
      clearTimeout(typingTimers.current[d.user]);
      typingTimers.current[d.user] = setTimeout(
        () => setTyping((prev) => prev.filter((u) => u !== d.user)),
        3500
      );
    };
    ch.bind("new-message", onNew);
    ch.bind("update-message", onUpdate);
    ch.bind("delete-message", onDelete);
    ch.bind("typing", onTyping);
    return () => {
      ch.unbind("new-message", onNew);
      ch.unbind("update-message", onUpdate);
      ch.unbind("delete-message", onDelete);
      ch.unbind("typing", onTyping);
      p.unsubscribe(topic);
      setTyping([]);
    };
  }, [view, identity, pusher]);

  // Restore this conversation's draft and jump to the latest when it opens.
  useEffect(() => {
    setDraft(convKey ? (draftsRef.current[convKey] ?? "") : "");
    setSendError("");
    setNewMsgs(false);
    wantBottomRef.current = true;
    atBottomRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convKey]);

  // Position-aware autoscroll: stick to the bottom only when the reader is
  // there (or just opened/sent); otherwise keep their place and surface a
  // "New messages" control.
  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    const last = messages[messages.length - 1];
    const mine = !!last && last.author === identity;
    if (wantBottomRef.current || atBottomRef.current || mine) {
      // jump on open/first paint, smooth for live updates
      if (wantBottomRef.current) el.scrollTop = el.scrollHeight;
      else bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      wantBottomRef.current = false;
      atBottomRef.current = true;
      setNewMsgs(false);
    } else {
      setNewMsgs(true);
    }
  }, [messages, identity]);

  const onMessagesScroll = () => {
    const el = messagesRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    atBottomRef.current = nearBottom;
    if (nearBottom) setNewMsgs(false);
  };

  const jumpToLatest = () => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottomRef.current = true;
    setNewMsgs(false);
  };

  // Returns true only when the server confirmed the write. The target view is
  // captured by the caller, so a mid-send view switch can't post to the wrong
  // conversation.
  async function postMessage(content: string, image?: string): Promise<boolean> {
    try {
      let res: Response;
      if (view.type === "channel") {
        res = await fetch("/api/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content,
            author: identity,
            guild: view.gid,
            channel: view.id,
            image,
          }),
        });
      } else if (view.type === "dm") {
        res = await fetch("/api/dm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, me: identity, peer: view.id, image }),
        });
      } else {
        return false;
      }
      if (!res.ok) return false;
      await pollMessages();
      return true;
    } catch {
      return false;
    }
  }

  // Clears only the exact submitted text from a conversation's draft after a
  // confirmed send — anything typed since is preserved.
  function clearSubmittedDraft(key: string, submitted: string) {
    const cur = draftsRef.current[key] ?? "";
    let remaining = cur;
    if (cur === submitted) remaining = "";
    else if (cur.startsWith(submitted)) remaining = cur.slice(submitted.length);
    draftsRef.current[key] = remaining;
    if (convKey === key) setDraft(remaining);
  }

  async function send(e: React.SyntheticEvent) {
    e.preventDefault();
    const key = convKey;
    const text = draft;
    const content = text.trim();
    if (!content || sending || !key) return;
    setSending(true);
    setSendError("");
    wantBottomRef.current = true; // our own send should land at the bottom
    const ok = await postMessage(content);
    setSending(false);
    if (ok) {
      clearSubmittedDraft(key, text);
    } else {
      wantBottomRef.current = false;
      setSendError("Message didn't send — check your connection and retry.");
    }
  }

  function sendTyping() {
    if (!pusherEnabled) return;
    const now = Date.now();
    if (now - lastTypingSent.current < 2000) return;
    lastTypingSent.current = now;
    let body: Record<string, unknown> | null = null;
    if (view.type === "channel")
      body = { me: identity, guild: view.gid, channel: view.id };
    else if (view.type === "dm") body = { me: identity, peer: view.id };
    if (!body) return;
    fetch("/api/typing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {});
  }

  async function saveEdit(m: Message) {
    const content = editDraft.trim();
    if (!content) return;
    setEditing(null);
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, content, edited: true } : x))
    );
    try {
      if (view.type === "channel") {
        await fetch("/api/messages", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: m.id,
            author: identity,
            guild: view.gid,
            channel: view.id,
            content,
          }),
        });
      } else if (view.type === "dm") {
        await fetch("/api/dm", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: m.id, me: identity, peer: view.id, content }),
        });
      }
    } catch {}
  }

  async function deleteMsg(m: Message) {
    if (!window.confirm("Delete this message?")) return;
    setMessages((prev) => prev.filter((x) => x.id !== m.id));
    try {
      if (view.type === "channel") {
        await fetch("/api/messages", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: m.id,
            author: identity,
            guild: view.gid,
            channel: view.id,
          }),
        });
      } else if (view.type === "dm") {
        await fetch("/api/dm", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: m.id, me: identity, peer: view.id }),
        });
      }
    } catch {}
  }

  async function toggleReaction(m: Message, emoji: string) {
    setReactFor(null);
    setMessages((prev) =>
      prev.map((x) => {
        if (x.id !== m.id) return x;
        const reactions: Record<string, string[]> = { ...(x.reactions || {}) };
        const users = new Set(reactions[emoji] || []);
        if (users.has(identity)) users.delete(identity);
        else users.add(identity);
        if (users.size) reactions[emoji] = Array.from(users);
        else delete reactions[emoji];
        return { ...x, reactions };
      })
    );
    try {
      if (view.type === "channel") {
        await fetch("/api/react", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: m.id,
            emoji,
            me: identity,
            guild: view.gid,
            channel: view.id,
          }),
        });
      } else if (view.type === "dm") {
        await fetch("/api/react", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: m.id, emoji, me: identity, peer: view.id }),
        });
      }
    } catch {}
  }

  function setStatusPrompt() {
    setStatusDraft(myStatus);
    setStatusSaved(false);
    setStatusOpen(true);
  }
  function saveStatus() {
    setMyStatus(statusDraft.slice(0, 80));
    setStatusSaved(true);
    window.setTimeout(() => setStatusOpen(false), 800);
  }

  async function pinMessage(m: Message) {
    try {
      if (view.type === "channel") {
        await fetch("/api/pins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            me: identity,
            guild: view.gid,
            channel: view.id,
            message: m,
          }),
        });
      } else if (view.type === "dm") {
        await fetch("/api/pins", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ me: identity, peer: view.id, message: m }),
        });
      }
    } catch {}
  }

  async function openPins() {
    let url = "";
    if (view.type === "channel")
      url = `/api/pins?me=${encodeURIComponent(identity)}&guild=${view.gid}&channel=${encodeURIComponent(view.id)}`;
    else if (view.type === "dm")
      url = `/api/pins?me=${encodeURIComponent(identity)}&peer=${encodeURIComponent(view.id)}`;
    else return;
    setPins([]);
    try {
      const r = await fetch(url, { cache: "no-store" });
      const d = (await r.json()) as { pins: Message[] };
      setPins(d.pins ?? []);
    } catch {
      setPins([]);
    }
  }

  async function unpinMessage(id: string) {
    try {
      let body: Record<string, unknown> | null = null;
      if (view.type === "channel")
        body = {
          me: identity,
          guild: view.gid,
          channel: view.id,
          action: "unpin",
          id,
        };
      else if (view.type === "dm")
        body = { me: identity, peer: view.id, action: "unpin", id };
      if (!body) return;
      const r = await fetch("/api/pins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = (await r.json()) as { pins: Message[] };
      setPins(d.pins ?? []);
    } catch {}
  }

  async function runSearch(q: string) {
    setSearch({ q, results: null });
    let url = "";
    if (view.type === "channel")
      url = `/api/search?me=${encodeURIComponent(identity)}&guild=${view.gid}&channel=${encodeURIComponent(view.id)}&q=${encodeURIComponent(q)}`;
    else if (view.type === "dm")
      url = `/api/search?me=${encodeURIComponent(identity)}&peer=${encodeURIComponent(view.id)}&q=${encodeURIComponent(q)}`;
    else return;
    try {
      const r = await fetch(url, { cache: "no-store" });
      const d = (await r.json()) as { results: Message[] };
      setSearch({ q, results: d.results ?? [] });
    } catch {
      setSearch({ q, results: [] });
    }
  }

  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || sending) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        alert(
          d.error === "uploads not configured"
            ? "Image uploads aren't enabled yet — add a Vercel Blob store."
            : d.error || "Upload failed"
        );
        return;
      }
      const { url } = (await res.json()) as { url: string };
      const key = convKey;
      const text = draft;
      wantBottomRef.current = true;
      const ok = await postMessage(text.trim(), url);
      if (ok && key) clearSubmittedDraft(key, text);
      else if (!ok) {
        wantBottomRef.current = false;
        setSendError("Image didn't send — check your connection and retry.");
      }
    } finally {
      setSending(false);
    }
  }

  // ---- friends actions ----
  // Returns an explicit result so callers never announce a success the server
  // didn't acknowledge. Only updates local state on a confirmed response.
  async function friendAction(
    action: string,
    target: string
  ): Promise<{ ok: boolean; friends?: FriendState; error?: string }> {
    let res: Response;
    try {
      res = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ me: identity, target, action }),
      });
    } catch {
      const error = "Network error — check your connection and try again.";
      setAddMsg(error);
      return { ok: false, error };
    }
    const data = (await res.json().catch(() => ({}))) as {
      friends?: FriendState;
      error?: string;
    };
    if (res.ok && data.friends) {
      setFriends(data.friends);
      return { ok: true, friends: data.friends };
    }
    const error = data.error || "Something went wrong — please try again.";
    setAddMsg(error);
    return { ok: false, error };
  }

  async function addFriend(e: React.FormEvent) {
    e.preventDefault();
    if (adding) return; // prevent duplicate submissions
    const target = addInput.trim().slice(0, 32);
    setAddMsg("");
    setAddOk(false);
    if (!target) {
      setAddMsg("Enter a username to send a request.");
      return;
    }
    if (target === identity) {
      setAddMsg("You can't add yourself.");
      return;
    }
    setAdding(true);
    const result = await friendAction("request", target);
    setAdding(false);
    if (!result.ok) return; // keep the typed handle; error already shown
    // A reciprocal request establishes a friendship immediately.
    setAddOk(true);
    if (result.friends?.friends.includes(target)) {
      setAddMsg(`You're now friends with ${target}.`);
    } else {
      setAddMsg(`Friend request sent to ${target}.`);
    }
    setAddInput("");
  }

  // ---- voice lounge occupancy (presence poll); skipped when LiveKit is live,
  // since the persistent VoiceConnection reports participants directly. Runs
  // for the active server so the Hangout panel shows the lounge in any channel.
  useEffect(() => {
    if (live) return;
    if (!activeGid) {
      setParticipants([]);
      return;
    }
    const room = `g_${activeGid}`;
    const tick = async () => {
      try {
        if (inVoice) {
          const res = await fetch("/api/voice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ me: identity, room, action: "ping" }),
          });
          const data = (await res.json()) as { participants: string[] };
          setParticipants(data.participants ?? []);
        } else {
          const res = await fetch(`/api/voice?room=${room}`, {
            cache: "no-store",
          });
          const data = (await res.json()) as { participants: string[] };
          setParticipants(data.participants ?? []);
        }
      } catch {}
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => clearInterval(id);
  }, [activeGid, inVoice, identity, live]);

  async function joinVoice(gid?: string) {
    const g = gid ?? (view.type === "voice" ? view.gid : activeGid);
    if (!g) return;
    const room = `g_${g}`;
    lastVoiceRoom.current = room;
    setMuted(false);
    setSharing(false);
    try {
      const res = await fetch(
        `/api/voice/token?room=${room}&identity=${encodeURIComponent(identity)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as {
        enabled: boolean;
        url?: string;
        token?: string;
      };
      if (data.enabled && data.url && data.token) {
        setLive({ url: data.url, token: data.token });
        setInVoice(true);
        return;
      }
    } catch {}
    setLive(null);
    setInVoice(true);
    await fetch("/api/voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ me: identity, room, action: "join" }),
    });
  }
  async function leaveVoice() {
    const room = lastVoiceRoom.current;
    const wasLive = live !== null;
    setLive(null);
    setInVoice(false);
    setSharing(false);
    setSpeakers([]);
    setScreens([]);
    if (!wasLive && room) {
      await fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ me: identity, room, action: "leave" }),
      });
    }
  }

  // "Talk while you browse": a real LiveKit call persists across navigation —
  // only an explicit Leave or unload disconnects it. A presence-only shell
  // (no audio) still drops when you navigate out of the servers area.
  useEffect(() => {
    if (live) return; // keep the live call alive while browsing
    if (!inVoice) return;
    if (activeGid) return; // still in the servers area
    const room = lastVoiceRoom.current;
    setInVoice(false);
    if (room) {
      fetch("/api/voice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ me: identity, room, action: "leave" }),
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGid, live, inVoice]);

  // leave voice on unload
  useEffect(() => {
    if (!inVoice) return;
    const handler = () =>
      navigator.sendBeacon?.(
        "/api/voice",
        new Blob(
          [
            JSON.stringify({
              me: identity,
              room: lastVoiceRoom.current,
              action: "leave",
            }),
          ],
          { type: "application/json" }
        )
      );
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [inVoice, identity]);

  // close any open overlay with Escape
  useEffect(() => {
    if (
      !dialog &&
      !recipientPick &&
      !statusOpen &&
      !createMenuOpen &&
      !profileMenuOpen
    )
      return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (createMenuOpen) setCreateMenuOpen(false);
      else if (profileMenuOpen) setProfileMenuOpen(false);
      else if (recipientPick) setRecipientPick(false);
      else if (statusOpen) setStatusOpen(false);
      else if (dialog && !creating) setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    dialog,
    creating,
    recipientPick,
    statusOpen,
    createMenuOpen,
    profileMenuOpen,
  ]);

  // ---- guild / dialog actions ----
  // Always resolves to an object so callers never crash on a network error or a
  // non-JSON response (e.g. an auth redirect). Failures come back as { error }.
  async function guildPost(
    bodyObj: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    try {
      const res = await fetch("/api/guilds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ me: identity, ...bodyObj }),
      });
      try {
        return (await res.json()) as Record<string, unknown>;
      } catch {
        return {
          error: res.ok ? "Unexpected response from server" : `Request failed (${res.status})`,
        };
      }
    } catch {
      return { error: "Network error — check your connection and try again." };
    }
  }
  async function createServer() {
    if (creating) return; // prevent duplicate submissions
    const name = dialogInput.trim();
    if (!name) {
      setDialogError("Please enter a server name.");
      return;
    }
    setCreating(true);
    setDialogError("");
    const data = await guildPost({ action: "create", name });
    setCreating(false);
    const guild = data.guild as { id: string } | undefined;
    if (guild?.id) {
      setGuilds((data.guilds as Guild[]) ?? []);
      setView({ type: "channel", gid: guild.id, id: "general" });
      setDialog(null);
    } else {
      // keep the modal open and the typed name intact so the user can retry
      setDialogError(
        typeof data.error === "string"
          ? `Couldn't create server: ${data.error}`
          : "Couldn't create the server. Please try again."
      );
    }
  }
  async function joinServer() {
    const code = dialogInput.trim();
    if (!code) return;
    const data = await guildPost({ action: "join", code });
    const guild = data.guild as { id: string } | undefined;
    if (guild?.id) {
      setGuilds((data.guilds as Guild[]) ?? []);
      setView({ type: "channel", gid: guild.id, id: "general" });
      setDialog(null);
    } else setDialogError((data.error as string) || "Invalid invite");
  }
  async function makeInvite() {
    if (!activeGid) return;
    const data = await guildPost({ action: "invite", gid: activeGid });
    if (typeof data.code === "string") {
      setDialog({ kind: "invite", code: data.code });
    } else {
      window.alert(
        typeof data.error === "string"
          ? `Couldn't create an invite: ${data.error}`
          : "Couldn't create an invite. Please try again."
      );
    }
  }
  async function createChannel() {
    const name = dialogInput.trim();
    if (!name || !activeGid) return;
    const data = await guildPost({ action: "addChannel", gid: activeGid, name });
    if (data.channels) {
      setChannels(data.channels as string[]);
      setDialog(null);
    } else setDialogError((data.error as string) || "Could not add channel");
  }
  function openDialog(kind: "create" | "join" | "addChannel") {
    setDialogInput("");
    setDialogError("");
    setDialog({ kind });
  }
  async function deleteChannel(name: string) {
    if (!activeGid) return;
    if (!window.confirm(`Delete #${name}?`)) return;
    const data = await guildPost({
      action: "deleteChannel",
      gid: activeGid,
      name,
    });
    if (data.channels) {
      setChannels(data.channels as string[]);
      if (view.type === "channel" && view.id === name) {
        setView({ type: "channel", gid: activeGid, id: "general" });
      }
    }
  }
  async function leaveServer() {
    if (!activeGid) return;
    if (!window.confirm(`Leave ${activeGuild?.name ?? "this server"}?`)) return;
    const data = await guildPost({ action: "leave", gid: activeGid });
    // Only drop the server + navigate away once the server confirms the leave.
    if (!Array.isArray(data.guilds)) {
      window.alert(
        typeof data.error === "string"
          ? `Couldn't leave the server: ${data.error}`
          : "Couldn't leave the server. Please try again."
      );
      return; // stay where we are
    }
    setGuilds(data.guilds as Guild[]);
    setView({ type: "friends" });
  }

  const header =
    view.type === "channel"
      ? `# ${view.id}`
      : view.type === "dm"
        ? `@ ${view.id}`
        : view.type === "voice"
          ? `${activeGuild?.name ?? "Voice"} — voice`
          : view.type === "dms"
            ? "Direct Messages"
            : view.type === "servers"
              ? "Servers"
              : "Friends";

  // The section name shown in the global top bar.
  const sectionTitle =
    section === "home"
      ? "Home"
      : section === "dms"
        ? "Direct Messages"
        : activeGuild?.name ?? "Servers";

  return (
    <div className="app app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-dot" />
          Relay
        </div>
        <div className="topbar-section">{sectionTitle}</div>
      </header>

      <div className="workspace">
        {/* Contextual conversation sidebar (DMs section) */}
        {section === "dms" && (
          <aside className="ctx-sidebar dm-sidebar" aria-label="Conversations">
            <div className="ctx-head">
              <span className="ctx-title">Messages</span>
              <button
                className="ctx-icon-btn"
                title="New message"
                aria-label="New message"
                onClick={() => setRecipientPick(true)}
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            <div className="dm-search">
              <Icon name="search" size={15} />
              <input
                value={dmSearch}
                placeholder="Search DMs"
                aria-label="Search direct messages"
                onChange={(e) => setDmSearch(e.target.value)}
              />
            </div>
            <div className="ctx-scroll">
              {friends.friends.length === 0 ? (
                <div className="ctx-empty">
                  Add friends to start a conversation.
                </div>
              ) : (
                [...friends.friends]
                  .filter((f) =>
                    f.toLowerCase().includes(dmSearch.trim().toLowerCase())
                  )
                  .sort((a, b) => {
                    // Unread first, then by most recent activity, then online,
                    // then alphabetical.
                    const ua = unreadPeers.has(a) ? 1 : 0;
                    const ub = unreadPeers.has(b) ? 1 : 0;
                    if (ua !== ub) return ub - ua;
                    const ta = dmActivity[a] ?? 0;
                    const tb = dmActivity[b] ?? 0;
                    if (ta !== tb) return tb - ta;
                    const oa = Number(isOnline(a));
                    const ob = Number(isOnline(b));
                    if (oa !== ob) return ob - oa;
                    return a.localeCompare(b);
                  })
                  .map((f) => {
                    const unread = unreadPeers.has(f);
                    return (
                    <button
                      key={f}
                      className={`dm-row${view.type === "dm" && view.id === f ? " active" : ""}${unread ? " unread" : ""}`}
                      onClick={() => setView({ type: "dm", id: f })}
                    >
                      <span className="dm-av">
                        <Avatar handle={f} url={avatars[f]} size={34} />
                        <span
                          className={`dm-dot ${isOnline(f) ? "on" : "off"}`}
                        />
                      </span>
                      <span className="dm-meta">
                        <span className="dm-name">{f}</span>
                        <span className="dm-sub">
                          {activities[f]
                            ? activities[f]
                            : isOnline(f)
                              ? "Online"
                              : "Offline"}
                        </span>
                      </span>
                      {unread && (
                        <span className="dm-unread" aria-label="Unread messages" />
                      )}
                    </button>
                    );
                  })
              )}
            </div>
          </aside>
        )}

        {/* Contextual server/channel sidebar (Servers section) */}
        {section === "servers" && (
          <aside
            className="ctx-sidebar server-sidebar"
            aria-label="Server navigation"
          >
            <div className="server-switch" aria-label="Your servers">
              {guilds.map((g) => (
                <button
                  key={g.id}
                  className={`server-chip${activeGid === g.id ? " active" : ""}`}
                  title={g.name}
                  aria-label={`${g.name} server`}
                  aria-current={activeGid === g.id ? "page" : undefined}
                  onClick={() =>
                    setView({ type: "channel", gid: g.id, id: "general" })
                  }
                >
                  {g.name.slice(0, 2).toUpperCase()}
                </button>
              ))}
              <button
                className="server-chip add"
                title="Create a server"
                aria-label="Create a server"
                onClick={() => openDialog("create")}
              >
                <Icon name="plus" size={17} />
              </button>
              <button
                className="server-chip add"
                title="Join a server"
                aria-label="Join a server with an invite"
                onClick={() => openDialog("join")}
              >
                <Icon name="login" size={16} />
              </button>
            </div>

            {activeGid ? (
              <div className="server-channels">
                <div className="ctx-head">
                  <span className="ctx-title" title={activeGuild?.name}>
                    {activeGuild?.name ?? "Server"}
                  </span>
                  <div className="guild-actions">
                    <button
                      className={`leave-btn${showHangout ? " on" : ""}`}
                      onClick={() => setShowHangout((v) => !v)}
                      title="Toggle Hangout panel"
                      aria-label="Toggle Hangout panel"
                      aria-pressed={showHangout}
                    >
                      <Icon name="gamepad" size={16} />
                    </button>
                    <button className="invite-btn" onClick={makeInvite}>
                      Invite
                    </button>
                    <button
                      className="leave-btn"
                      onClick={leaveServer}
                      title="Leave server"
                      aria-label="Leave server"
                    >
                      <Icon name="logout" size={16} />
                    </button>
                  </div>
                </div>
                <nav className="channels" aria-label="Channels">
                  <div className="channels-label">
                    Text Channels
                    {isOwner && (
                      <button
                        className="mini-add"
                        title="Add channel"
                        aria-label="Add channel"
                        onClick={() => openDialog("addChannel")}
                      >
                        <Icon name="plus" size={15} />
                      </button>
                    )}
                  </div>
                  {channels.map((c) => (
                    <div className="channel-row" key={c}>
                      <button
                        className={`channel${view.type === "channel" && view.id === c ? " active" : ""}`}
                        onClick={() =>
                          setView({ type: "channel", gid: activeGid, id: c })
                        }
                      >
                        <span className="hash">#</span>
                        {c}
                      </button>
                      {isOwner && c !== "general" && (
                        <button
                          className="chan-del"
                          title={`Delete #${c}`}
                          aria-label={`Delete channel ${c}`}
                          onClick={() => deleteChannel(c)}
                        >
                          <Icon name="x" size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="channels-label">Voice</div>
                  <button
                    className={`channel${view.type === "voice" ? " active" : ""}`}
                    onClick={() => setView({ type: "voice", gid: activeGid })}
                  >
                    <Icon name="volume" size={15} /> lounge
                    {participants.length > 0 && (
                      <span className="count">{participants.length}</span>
                    )}
                  </button>
                </nav>
              </div>
            ) : (
              <div className="ctx-empty-block">
                <h4>No server selected</h4>
                <p>Pick a server above, or start your first one.</p>
                <button
                  className="btnp primary"
                  onClick={() => openDialog("create")}
                >
                  Create a server
                </button>
                <button className="btnp" onClick={() => openDialog("join")}>
                  Join with an invite
                </button>
              </div>
            )}
          </aside>
        )}

      <main className="main">
        {(view.type === "channel" || view.type === "dm" || view.type === "voice") && (
          <header className="header">
            <span className="header-title">{header}</span>
            {view.type === "channel" && inVoice && !showHangout && (
              <div className="header-voice" aria-label="Voice controls">
                <span className="header-voice-dot" />
                <span className="header-voice-label">
                  In lounge · {participants.length}
                </span>
                <button
                  className={muted ? "ghost" : ""}
                  onClick={() => setMuted((m) => !m)}
                  title={muted ? "Unmute" : "Mute"}
                  aria-label={muted ? "Unmute" : "Mute"}
                >
                  <Icon name={muted ? "mic-off" : "mic"} size={15} />
                </button>
                <button
                  className="danger"
                  onClick={leaveVoice}
                  title="Disconnect"
                  aria-label="Disconnect from voice"
                >
                  <Icon name="logout" size={15} />
                </button>
              </div>
            )}
            {(view.type === "channel" || view.type === "dm") && (
              <div className="header-actions">
                <button title="Pinned messages" onClick={openPins}>
                  <Icon name="pin" size={16} />
                </button>
                <button
                  title="Search messages"
                  onClick={() => setSearch({ q: "", results: null })}
                >
                  <Icon name="search" size={16} />
                </button>
              </div>
            )}
          </header>
        )}

        {view.type === "dms" ? (
          <div className="main-empty">
            <div className="main-empty-inner">
              <Icon name="message" size={40} />
              <h3>Your messages</h3>
              <p>Pick a conversation on the left, or start a new one.</p>
              <button
                className="btnp primary"
                onClick={() => setRecipientPick(true)}
              >
                New message
              </button>
            </div>
          </div>
        ) : view.type === "servers" ? (
          <div className="main-empty">
            <div className="main-empty-inner">
              <Icon name="users" size={40} />
              <h3>Servers</h3>
              <p>
                {guilds.length === 0
                  ? "You haven't joined any servers yet."
                  : "Pick a server on the left to jump into its channels."}
              </p>
              <button
                className="btnp primary"
                onClick={() => openDialog("create")}
              >
                Create a server
              </button>
            </div>
          </div>
        ) : view.type === "friends" ? (
          <div className="home-wrap">
            <div className="home-tabs" role="tablist" aria-label="Home">
              <button
                role="tab"
                aria-selected={homeTab === "hangout"}
                className={`home-tab${homeTab === "hangout" ? " active" : ""}`}
                onClick={() => setHomeTab("hangout")}
              >
                <Icon name="gamepad" size={16} /> Hangout
              </button>
              <button
                role="tab"
                aria-selected={homeTab === "friends"}
                className={`home-tab${homeTab === "friends" ? " active" : ""}`}
                onClick={() => setHomeTab("friends")}
              >
                <Icon name="users" size={16} /> Friends
                {friends.incoming.length > 0 && (
                  <span className="badge">{friends.incoming.length}</span>
                )}
              </button>
            </div>

            {homeTab === "hangout" ? (
              <Hangout
                me={identity}
                myConfig={configs[identity]}
                friends={friends.friends}
                configs={configs}
                statuses={statuses}
                isOnline={isOnline}
                onProfile={setProfile}
                onDM={(f) => setView({ type: "dm", id: f })}
                onAddFriend={() => setHomeTab("friends")}
                active={homeTab === "hangout"}
                villageHost={villageHost ?? undefined}
              />
            ) : (
              <FriendsPanel
                identity={identity}
                friends={friends}
                isOnline={isOnline}
                avatars={avatars}
                activities={activities}
                openProfile={setProfile}
                addInput={addInput}
                setAddInput={setAddInput}
                addFriend={addFriend}
                addMsg={addMsg}
                adding={adding}
                addOk={addOk}
                resetAddFeedback={() => {
                  setAddMsg("");
                  setAddOk(false);
                }}
                friendAction={friendAction}
                openDM={(f) => setView({ type: "dm", id: f })}
                onNewMessage={() => setRecipientPick(true)}
              />
            )}
          </div>
        ) : view.type === "voice" ? (
          <div className="panel voice-lounge">
            <VoiceSurface
              channelLabel={`${activeGuild?.name ?? "Server"} · lounge`}
              connected={inVoice}
              audioAvailable={voiceAudio}
              participants={participants}
              speakers={speakers}
              muted={muted}
              sharing={sharing}
              screens={screens}
              configs={configs}
              full
              onJoin={() => joinVoice(view.gid)}
              onLeave={leaveVoice}
              onToggleMute={() => setMuted((m) => !m)}
              onToggleShare={() => setSharing((s) => !s)}
            />
          </div>
        ) : (
          <>
            <div
              className="messages"
              ref={messagesRef}
              onScroll={onMessagesScroll}
            >
              {messages.length === 0 ? (
                <div className="empty">
                  {view.type === "dm" ? (
                    <>
                      This is the start of your DMs with{" "}
                      <strong>{view.id}</strong>.
                    </>
                  ) : (
                    <>
                      No messages yet in <strong>#{view.id}</strong>. Say hello!
                    </>
                  )}
                </div>
              ) : (
                messages.map((m, i) => {
                  const prev = messages[i - 1];
                  const grouped =
                    !!prev &&
                    prev.author === m.author &&
                    m.ts - prev.ts < 300000;
                  const mine = m.author === identity;
                  const time = new Date(m.ts).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  return (
                    <div className={`msg${grouped ? " grouped" : ""}`} key={m.id}>
                      {grouped ? (
                        <span className="msg-gutter-time">{time}</span>
                      ) : (
                        <button
                          className="avatar-btn"
                          onClick={() => setProfile(m.author)}
                          title={`View ${m.author}`}
                        >
                          <Avatar
                            handle={m.author}
                            url={avatars[m.author]}
                            size={38}
                          />
                        </button>
                      )}
                      <div className="msg-main">
                        {!grouped && (
                          <div className="msg-head">
                            <button
                              className="msg-author linklike"
                              onClick={() => setProfile(m.author)}
                            >
                              {m.author}
                            </button>
                            <span className="msg-time">{time}</span>
                          </div>
                        )}
                        {editing === m.id ? (
                          <div className="edit-box">
                            <textarea
                              className="edit-input"
                              value={editDraft}
                              autoFocus
                              onChange={(e) => setEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  saveEdit(m);
                                } else if (e.key === "Escape") {
                                  setEditing(null);
                                }
                              }}
                            />
                            <div className="edit-actions">
                              <button onClick={() => saveEdit(m)}>Save</button>
                              <button
                                className="ghost"
                                onClick={() => setEditing(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {m.content && (
                              <div className="msg-content">
                                {renderMarkdown(m.content, identity)}
                                {m.edited && (
                                  <span className="edited-tag"> (edited)</span>
                                )}
                              </div>
                            )}
                            {m.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                className="msg-image"
                                src={m.image}
                                alt="attachment"
                                onClick={() => window.open(m.image, "_blank")}
                              />
                            )}
                            {m.reactions &&
                              Object.keys(m.reactions).length > 0 && (
                                <div className="reactions">
                                  {Object.entries(m.reactions).map(
                                    ([e, users]) => (
                                      <button
                                        key={e}
                                        className={`reaction${users.includes(identity) ? " mine" : ""}`}
                                        onClick={() => toggleReaction(m, e)}
                                        title={users.join(", ")}
                                      >
                                        {e} {users.length}
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                          </>
                        )}
                      </div>
                      {editing !== m.id && (
                        <div className="msg-actions">
                          <button
                            title="React"
                            onClick={() =>
                              setReactFor(reactFor === m.id ? null : m.id)
                            }
                          >
                            <Icon name="smile" size={15} />
                          </button>
                          <button title="Pin" onClick={() => pinMessage(m)}>
                            <Icon name="pin" size={15} />
                          </button>
                          {mine && m.content && (
                            <button
                              title="Edit"
                              onClick={() => {
                                setEditing(m.id);
                                setEditDraft(m.content);
                              }}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                          )}
                          {mine && (
                            <button title="Delete" onClick={() => deleteMsg(m)}>
                              <Icon name="trash" size={15} />
                            </button>
                          )}
                          {reactFor === m.id && (
                            <div className="react-palette">
                              {EMOJI_PALETTE.map((e) => (
                                <button
                                  key={e}
                                  onClick={() => toggleReaction(m, e)}
                                >
                                  {e}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {newMsgs && (
              <button className="new-msgs-pill" onClick={jumpToLatest}>
                <Icon name="arrow-down" size={14} /> New messages
              </button>
            )}

            <div className="composer">
              {sendError && (
                <div className="send-error" role="alert">
                  {sendError}
                  <button
                    type="button"
                    className="send-retry"
                    onClick={(e) => send(e)}
                  >
                    Retry
                  </button>
                </div>
              )}
              {typing.length > 0 && (
                <div className="typing-row">
                  <span className="typing-dots">
                    <span />
                    <span />
                    <span />
                  </span>
                  {typing.slice(0, 3).join(", ")}{" "}
                  {typing.length === 1 ? "is" : "are"} typing…
                </div>
              )}
              <form onSubmit={send}>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={onPickImage}
                />
                <button
                  type="button"
                  className="attach-btn"
                  title="Send an image"
                  disabled={sending}
                  onClick={() => fileRef.current?.click()}
                >
                  {sending ? "…" : <Icon name="plus" size={20} />}
                </button>
                <textarea
                  className="composer-input"
                  value={draft}
                  rows={1}
                  placeholder={
                    view.type === "dm"
                      ? `Message @${view.id}`
                      : `Message #${view.id}`
                  }
                  maxLength={2000}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDraft(v);
                    if (convKey) draftsRef.current[convKey] = v;
                    if (sendError) setSendError("");
                    e.target.style.height = "auto";
                    e.target.style.height =
                      Math.min(e.target.scrollHeight, 180) + "px";
                    sendTyping();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(e);
                    }
                  }}
                />
                <button type="submit" disabled={sending || !draft.trim()}>
                  Send
                </button>
              </form>
            </div>
          </>
        )}
      </main>

      {activeGid && showHangout && view.type === "channel" && (
        <HangoutPanel
          channelLabel={`${activeGuild?.name ?? "Server"} · lounge`}
          connected={inVoice}
          audioAvailable={voiceAudio}
          participants={participants}
          speakers={speakers}
          muted={muted}
          sharing={sharing}
          screens={screens}
          configs={configs}
          avatars={avatars}
          members={members}
          me={identity}
          isOnline={isOnline}
          onJoin={() => joinVoice(activeGid)}
          onLeave={leaveVoice}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleShare={() => setSharing((s) => !s)}
          openProfile={setProfile}
          onCollapse={() => setShowHangout(false)}
        />
      )}
      </div>

      {/* Floating curved navigation hub — Relay's primary global nav */}
      <div className="dock-wrap">
        {createMenuOpen && (
          <>
            <div
              className="popover-scrim"
              onClick={() => setCreateMenuOpen(false)}
            />
            <div
              className="dock-popover create-popover"
              role="menu"
              aria-label="Create"
            >
              <button
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  openDialog("create");
                }}
              >
                <Icon name="plus" size={16} /> Create a server
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  openDialog("join");
                }}
              >
                <Icon name="login" size={16} /> Join a server
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setCreateMenuOpen(false);
                  setRecipientPick(true);
                }}
              >
                <Icon name="message" size={16} /> New message
              </button>
            </div>
          </>
        )}

        {profileMenuOpen && (
          <>
            <div
              className="popover-scrim"
              onClick={() => setProfileMenuOpen(false)}
            />
            <div
              className="dock-popover profile-popover"
              role="menu"
              aria-label="Account"
            >
              <div className="pp-head">
                <Avatar handle={identity} url={avatarUrl} size={40} />
                <div className="pp-id">
                  <span className="pp-name">{identity}</span>
                  <span className="pp-sub">
                    {myActivity
                      ? `Playing ${myActivity}`
                      : myStatus || "Online"}
                  </span>
                </div>
              </div>
              <div className="pp-sep" role="separator" />
              <button
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setProfile(identity);
                }}
              >
                <Icon name="users" size={16} /> My profile
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setStatusPrompt();
                }}
              >
                <Icon name="message" size={16} /> Set status
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  setProfileMenuOpen(false);
                  setEditingAvatar(true);
                }}
              >
                <Icon name="edit" size={16} />{" "}
                {configs[identity] ? "Customize avatar" : "Create 3D avatar"}
              </button>
              {accountControl ? (
                <div className="pp-account">{accountControl}</div>
              ) : (
                onSwitch && (
                  <button role="menuitem" onClick={onSwitch}>
                    <Icon name="logout" size={16} /> {switchLabel ?? "Switch"}
                  </button>
                )
              )}
              <div className="pp-sep" role="separator" />
              <a className="pp-link" href={DOWNLOAD_URL}>
                <Icon name="download" size={15} /> Windows app
              </a>
              <a className="pp-link" href={MAC_DOWNLOAD_URL}>
                <Icon name="download" size={15} /> Mac app
              </a>
              <div className="pp-note">
                {durable === null
                  ? "Connecting…"
                  : durable
                    ? "Synced across everyone"
                    : "In-memory mode (resets on cold starts)"}
              </div>
            </div>
          </>
        )}

        <nav className="dock" aria-label="Primary">
          <button
            className={`dock-item${section === "home" ? " active" : ""}`}
            aria-current={section === "home" ? "page" : undefined}
            aria-label="Home"
            title="Home"
            onClick={goHome}
          >
            <Icon name="home" size={22} />
            <span className="dock-label">Home</span>
            {friends.incoming.length > 0 && (
              <span className="dock-badge">{friends.incoming.length}</span>
            )}
          </button>

          <button
            className={`dock-item${section === "dms" ? " active" : ""}`}
            aria-current={section === "dms" ? "page" : undefined}
            aria-label={
              unreadPeers.size > 0
                ? `Direct messages, ${unreadPeers.size} unread`
                : "Direct messages"
            }
            title="DMs"
            onClick={goDms}
          >
            <Icon name="message" size={22} />
            <span className="dock-label">DMs</span>
            {unreadPeers.size > 0 && (
              <span className="dock-badge">{unreadPeers.size}</span>
            )}
          </button>

          <button
            className="dock-create"
            aria-label="Create"
            aria-haspopup="menu"
            aria-expanded={createMenuOpen}
            title="Create"
            onClick={() => {
              setProfileMenuOpen(false);
              setCreateMenuOpen((v) => !v);
            }}
          >
            <Icon name="plus" size={24} />
          </button>

          <button
            className={`dock-item${section === "servers" ? " active" : ""}`}
            aria-current={section === "servers" ? "page" : undefined}
            aria-label="Servers"
            title="Servers"
            onClick={goServers}
          >
            <Icon name="users" size={22} />
            <span className="dock-label">Servers</span>
          </button>

          <button
            className={`dock-item dock-profile${profileMenuOpen ? " active" : ""}`}
            aria-label="Account"
            aria-haspopup="menu"
            aria-expanded={profileMenuOpen}
            title={identity}
            onClick={() => {
              setCreateMenuOpen(false);
              setProfileMenuOpen((v) => !v);
            }}
          >
            <span className="dock-av">
              <Avatar handle={identity} url={avatarUrl} size={30} />
              <span className="dock-av-dot" />
            </span>
            <span className="dock-label">You</span>
          </button>
        </nav>
      </div>

      {recipientPick && (
        <div className="modal-backdrop" onClick={() => setRecipientPick(false)}>
          <div
            className="create-modal rp-modal"
            role="dialog"
            aria-label="New message"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setRecipientPick(false)}
              aria-label="Close"
            >
              <Icon name="x" size={14} />
            </button>
            <div className="create-head">
              <h3>New message</h3>
              <p>Pick a friend to start a conversation.</p>
            </div>
            {friends.friends.length === 0 ? (
              <div className="home-empty-mini">
                Add a friend first — then you can message them here.
              </div>
            ) : (
              <div className="rp-list">
                {[...friends.friends]
                  .sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)))
                  .map((f) => (
                    <button
                      key={f}
                      className="rp-row"
                      onClick={() => {
                        setRecipientPick(false);
                        setView({ type: "dm", id: f });
                      }}
                    >
                      <span className="fcard-av" style={{ pointerEvents: "none" }}>
                        <Avatar handle={f} url={avatars[f]} size={34} />
                        <span
                          className={`fcard-dot ${isOnline(f) ? "on" : "off"}`}
                        />
                      </span>
                      <span className="rp-name">{f}</span>
                      <span className="rp-presence">
                        {isOnline(f) ? "Online" : "Offline"}
                      </span>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {statusOpen && (
        <div className="modal-backdrop" onClick={() => setStatusOpen(false)}>
          <div
            className="create-modal"
            role="dialog"
            aria-label="Set a custom status"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setStatusOpen(false)}
              aria-label="Close"
            >
              <Icon name="x" size={14} />
            </button>
            <div className="create-head">
              <h3>Set a custom status</h3>
              <p>Let people know what you&apos;re up to.</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveStatus();
              }}
            >
              <label className="create-label" htmlFor="status-input">
                Status
              </label>
              <input
                id="status-input"
                className="create-input"
                autoFocus
                value={statusDraft}
                maxLength={80}
                placeholder="e.g. Shipping Relay v2 🚀"
                onChange={(e) => {
                  setStatusDraft(e.target.value);
                  if (statusSaved) setStatusSaved(false);
                }}
              />
              <div className="create-foot">
                {statusSaved && <span className="ok-text">Saved ✓</span>}
                {statusDraft && (
                  <button
                    type="button"
                    className="btnp"
                    onClick={() => setStatusDraft("")}
                  >
                    Clear
                  </button>
                )}
                <button type="submit" className="btnp primary">
                  Save status
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {profile && (
        <ProfileCard
          handle={profile}
          me={identity}
          avatarUrl={avatars[profile]}
          config={configs[profile]}
          online={isOnline(profile)}
          activity={activities[profile]}
          status={statuses[profile]}
          relation={
            profile === identity
              ? "self"
              : friends.friends.includes(profile)
                ? "friend"
                : friends.incoming.includes(profile)
                  ? "incoming"
                  : friends.outgoing.includes(profile)
                    ? "outgoing"
                    : "none"
          }
          onClose={() => setProfile(null)}
          onMessage={() => {
            setView({ type: "dm", id: profile });
            setProfile(null);
          }}
          onAction={(action) => friendAction(action, profile)}
          onEditAvatar={() => {
            setProfile(null);
            setEditingAvatar(true);
          }}
        />
      )}

      {editingAvatar && (
        <AvatarEditor
          me={identity}
          initial={configs[identity]}
          onClose={() => setEditingAvatar(false)}
          onSaved={(config) => {
            setConfigs((prev) => ({
              ...prev,
              [identity]: JSON.stringify(config),
            }));
            sync();
          }}
        />
      )}

      {dialog && dialog.kind === "create" && (
        <div
          className="modal-backdrop"
          onClick={() => !creating && setDialog(null)}
        >
          <div
            className="create-modal"
            role="dialog"
            aria-label="Create a server"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setDialog(null)}
              disabled={creating}
              aria-label="Close"
            >
              <Icon name="x" size={14} />
            </button>
            <div className="create-head">
              <h3>Create a server</h3>
              <p>Create a space for your community.</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createServer();
              }}
            >
              <label className="create-label" htmlFor="server-name">
                Server name
              </label>
              <input
                id="server-name"
                className="create-input"
                autoFocus
                value={dialogInput}
                maxLength={40}
                placeholder="What's your server called?"
                disabled={creating}
                onChange={(e) => {
                  setDialogInput(e.target.value);
                  if (dialogError) setDialogError("");
                }}
              />
              {dialogError && <div className="create-error">{dialogError}</div>}
              <div className="create-foot">
                <button
                  type="button"
                  className="btnp"
                  onClick={() => setDialog(null)}
                  disabled={creating}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btnp primary"
                  disabled={creating || !dialogInput.trim()}
                >
                  {creating ? (
                    <>
                      <span className="spinner" /> Creating…
                    </>
                  ) : (
                    "Create server"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {dialog && dialog.kind !== "create" && (
        <div className="modal-backdrop" onClick={() => setDialog(null)}>
          <div className="dialog-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setDialog(null)}>
              <Icon name="x" size={14} />
            </button>
            {dialog.kind === "invite" ? (
              <>
                <h3>Invite to {activeGuild?.name ?? "server"}</h3>
                <p className="muted">
                  Share this code — anyone can join the server with it.
                </p>
                <div className="invite-code">{dialog.code}</div>
                <button
                  onClick={() =>
                    navigator.clipboard?.writeText(dialog.code).catch(() => {})
                  }
                >
                  Copy code
                </button>
              </>
            ) : (
              <>
                <h3>{dialog.kind === "join" ? "Join a server" : "New channel"}</h3>
                <form
                  className="add-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (dialog?.kind === "join") joinServer();
                    else if (dialog?.kind === "addChannel") createChannel();
                  }}
                >
                  <input
                    autoFocus
                    value={dialogInput}
                    maxLength={40}
                    placeholder={
                      dialog.kind === "join" ? "invite code" : "channel-name"
                    }
                    onChange={(e) => setDialogInput(e.target.value)}
                  />
                  <button type="submit">
                    {dialog.kind === "join" ? "Join" : "Add"}
                  </button>
                </form>
                {dialogError && <div className="add-msg">{dialogError}</div>}
              </>
            )}
          </div>
        </div>
      )}

      {sourcePick && (
        <div className="modal-backdrop" onClick={() => chooseSource(null)}>
          <div
            className="dialog-card source-picker"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => chooseSource(null)}>
              <Icon name="x" size={14} />
            </button>
            <h3>Share your screen</h3>
            <p className="muted">Pick a screen or window to share.</p>
            <div className="source-grid">
              {sourcePick.map((s) => (
                <button
                  key={s.id}
                  className="source-tile"
                  onClick={() => chooseSource(s.id)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={s.thumbnail} alt={s.name} />
                  <span className="source-name">{s.name}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {pins && (
        <div className="modal-backdrop" onClick={() => setPins(null)}>
          <div
            className="dialog-card source-picker"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setPins(null)}>
              <Icon name="x" size={14} />
            </button>
            <h3>
              <Icon name="pin" size={16} /> Pinned messages
            </h3>
            {pins.length === 0 ? (
              <p className="muted">No pinned messages yet.</p>
            ) : (
              <div className="pins-list">
                {pins.map((m) => (
                  <div className="pin-item" key={m.id}>
                    <div className="pin-head">
                      <strong>{m.author}</strong>
                      <button
                        className="ghost"
                        onClick={() => unpinMessage(m.id)}
                      >
                        Unpin
                      </button>
                    </div>
                    {m.content && (
                      <div className="msg-content">
                        {renderMarkdown(m.content, identity)}
                      </div>
                    )}
                    {m.image && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="msg-image" src={m.image} alt="" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {search && (
        <div className="modal-backdrop" onClick={() => setSearch(null)}>
          <div
            className="dialog-card source-picker"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={() => setSearch(null)}>
              <Icon name="x" size={14} />
            </button>
            <h3>
              <Icon name="search" size={16} /> Search this conversation
            </h3>
            <form
              className="add-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (search.q.trim()) runSearch(search.q.trim());
              }}
            >
              <input
                autoFocus
                value={search.q}
                placeholder="Search messages…"
                onChange={(e) =>
                  setSearch({ q: e.target.value, results: search.results })
                }
              />
              <button type="submit">Search</button>
            </form>
            {search.results === null ? null : search.results.length === 0 ? (
              <p className="muted" style={{ marginTop: 12 }}>
                No matches.
              </p>
            ) : (
              <div className="pins-list">
                {search.results.map((m) => (
                  <div className="pin-item" key={m.id}>
                    <div className="pin-head">
                      <strong>{m.author}</strong>
                      <span className="msg-time">
                        {new Date(m.ts).toLocaleString()}
                      </span>
                    </div>
                    {m.content && (
                      <div className="msg-content">
                        {renderMarkdown(m.content, identity)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Persistent audio sink — remote voice tracks attach here and keep
          playing across views ("talk while you browse"). */}
      <div ref={voiceSinkRef} className="voice-sink" aria-hidden />
      {live && inVoice && (
        <VoiceConnection
          url={live.url}
          token={live.token}
          muted={muted}
          sharing={sharing}
          audioEl={voiceSinkRef.current}
          onState={(s: VoiceState) => {
            setParticipants(s.participants);
            setSpeakers(s.speakers);
            setScreens(s.screens);
          }}
          onSharing={(actual: boolean) => setSharing(actual)}
        />
      )}
    </div>
  );
}

function ProfileCard(props: {
  handle: string;
  me: string;
  avatarUrl?: string;
  config?: string;
  online: boolean;
  activity?: string;
  status?: string;
  relation: "self" | "friend" | "incoming" | "outgoing" | "none";
  onClose: () => void;
  onMessage: () => void;
  onAction: (action: string) => void;
  onEditAvatar: () => void;
}) {
  const { handle, avatarUrl, config, online, activity, status, relation } =
    props;
  return (
    <div className="modal-backdrop" onClick={props.onClose}>
      <div className="profile-card" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={props.onClose}>
          <Icon name="x" size={14} />
        </button>
        <div className="profile-banner" />
        <div className="profile-body">
          {config ? (
            <div className="profile-avatar-3d">
              <Avatar3D
                config={config}
                size={200}
                spin
                interactive
                fallback={<Avatar handle={handle} url={avatarUrl} size={80} />}
              />
            </div>
          ) : (
            <div className="profile-avatar">
              <Avatar handle={handle} url={avatarUrl} size={80} />
            </div>
          )}
          <div className="profile-name">{handle}</div>
          <div className="profile-status">
            <span className={`dot ${online ? "on" : "off"}`} />
            {online ? "Online" : "Offline"}
          </div>
          {activity && (
            <div className="profile-activity">
              <Icon name="gamepad" size={13} /> Playing {activity}
            </div>
          )}
          {status && (
            <div className="profile-status-text">
              <Icon name="message" size={13} /> {status}
            </div>
          )}

          <div className="profile-actions">
            {relation === "self" && (
              <button onClick={props.onEditAvatar}>Edit avatar</button>
            )}
            {relation === "friend" && (
              <>
                <button onClick={props.onMessage}>Message</button>
                <button
                  className="ghost"
                  onClick={() => props.onAction("remove")}
                >
                  Remove friend
                </button>
              </>
            )}
            {relation === "incoming" && (
              <>
                <button onClick={() => props.onAction("accept")}>
                  Accept request
                </button>
                <button
                  className="ghost"
                  onClick={() => props.onAction("decline")}
                >
                  Decline
                </button>
              </>
            )}
            {relation === "outgoing" && (
              <span className="muted">Friend request sent.</span>
            )}
            {relation === "none" && (
              <button onClick={() => props.onAction("request")}>
                Add friend
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function FriendsPanel(props: {
  identity: string;
  friends: FriendState;
  isOnline: (u: string) => boolean;
  avatars: Record<string, string>;
  activities: Record<string, string>;
  openProfile: (h: string) => void;
  addInput: string;
  setAddInput: (v: string) => void;
  addFriend: (e: React.FormEvent) => void;
  addMsg: string;
  adding: boolean;
  addOk: boolean;
  resetAddFeedback: () => void;
  friendAction: (action: string, target: string) => void;
  openDM: (f: string) => void;
  onNewMessage: () => void;
}) {
  const { identity, friends, isOnline, avatars, activities, openProfile } =
    props;
  const [tab, setTab] = useState<"online" | "all" | "pending">("online");
  const [addOpen, setAddOpen] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const addTriggerRef = useRef<HTMLElement | null>(null);

  const online = friends.friends.filter((u) => isOnline(u));
  const offline = friends.friends.filter((u) => !isOnline(u));
  const pendingCount = friends.incoming.length + friends.outgoing.length;
  const hasFriends = friends.friends.length > 0;

  const presence = (u: string) =>
    activities[u] ? (
      <>
        <Icon name="gamepad" size={12} /> {activities[u]}
      </>
    ) : isOnline(u) ? (
      "Online"
    ) : (
      "Offline"
    );

  const dotKind = (u: string) =>
    activities[u] ? "dnd" : isOnline(u) ? "on" : "off";

  const FriendCard = ({ u }: { u: string }) => (
    <div className="fcard" key={u}>
      <button className="fcard-av" onClick={() => openProfile(u)} title={u}>
        <Avatar handle={u} url={avatars[u]} size={44} />
        <span className={`fcard-dot ${dotKind(u)}`} />
      </button>
      <button className="fcard-meta" onClick={() => openProfile(u)}>
        <b>{u}</b>
        <span className="fcard-status">{presence(u)}</span>
      </button>
      <div className="fcard-acts">
        <button className="btnp primary" onClick={() => props.openDM(u)}>
          Message
        </button>
        <button className="btnp" onClick={() => openProfile(u)}>
          Profile
        </button>
      </div>
    </div>
  );

  // One consolidated Add-friend flow: a single Relay-styled dialog, opened from
  // whichever primary action is visible in the current state. Replaces the old
  // trio (header pill + empty-state button + always-visible bottom form).
  const openAdd = (e: React.MouseEvent) => {
    addTriggerRef.current = e.currentTarget as HTMLElement;
    props.resetAddFeedback();
    setAddOpen(true);
    requestAnimationFrame(() => addRef.current?.focus());
  };
  const closeAdd = () => {
    setAddOpen(false);
    props.resetAddFeedback();
    // restore focus to the control that opened the dialog
    requestAnimationFrame(() => addTriggerRef.current?.focus());
  };

  useEffect(() => {
    if (!addOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAdd();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addOpen]);

  return (
    <div className="home-screen">
      <div className="home-hero">
        <div className="home-hello">Good to see you, {identity}</div>
        <div className="home-sub">
          {online.length > 0
            ? `${online.length} ${online.length === 1 ? "friend is" : "friends are"} online right now.`
            : "Nobody's online right now — add a friend to get started."}
        </div>
        <div className="quick">
          <button className="qpill" onClick={openAdd}>
            <span className="qic">
              <Icon name="users" size={18} />
            </span>
            <span className="qt">
              <b>Add a friend</b>
              <small>By username</small>
            </span>
          </button>
          {friends.friends.length > 0 && (
            <button className="qpill" onClick={props.onNewMessage}>
              <span className="qic">
                <Icon name="message" size={18} />
              </span>
              <span className="qt">
                <b>New message</b>
                <small>Pick a friend</small>
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="home-body">
        <div className="home-head">
          <h3>Friends</h3>
          <div className="home-seg">
            <button
              className={tab === "online" ? "on" : ""}
              onClick={() => setTab("online")}
            >
              Online · {online.length}
            </button>
            <button
              className={tab === "all" ? "on" : ""}
              onClick={() => setTab("all")}
            >
              All · {friends.friends.length}
            </button>
            <button
              className={tab === "pending" ? "on" : ""}
              onClick={() => setTab("pending")}
            >
              Pending · {pendingCount}
            </button>
          </div>
        </div>

        {tab === "pending" ? (
          <div className="fsection">
            {pendingCount === 0 && (
              <div className="home-empty-mini">No pending requests.</div>
            )}
            {friends.incoming.length > 0 && (
              <>
                <div className="fsection-label">
                  Incoming — {friends.incoming.length}
                </div>
                {friends.incoming.map((u) => (
                  <div className="fcard" key={u}>
                    <button
                      className="fcard-av"
                      onClick={() => openProfile(u)}
                      title={u}
                    >
                      <Avatar handle={u} url={avatars[u]} size={44} />
                      <span className={`fcard-dot ${dotKind(u)}`} />
                    </button>
                    <button
                      className="fcard-meta"
                      onClick={() => openProfile(u)}
                    >
                      <b>{u}</b>
                      <span className="fcard-status">
                        Wants to be friends
                      </span>
                    </button>
                    <div className="fcard-acts">
                      <button
                        className="btnp primary"
                        onClick={() => props.friendAction("accept", u)}
                      >
                        Accept
                      </button>
                      <button
                        className="btnp"
                        onClick={() => props.friendAction("decline", u)}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
            {friends.outgoing.length > 0 && (
              <>
                <div className="fsection-label">
                  Sent — {friends.outgoing.length}
                </div>
                {friends.outgoing.map((u) => (
                  <div className="fcard" key={u}>
                    <button
                      className="fcard-av"
                      onClick={() => openProfile(u)}
                      title={u}
                    >
                      <Avatar handle={u} url={avatars[u]} size={44} />
                      <span className={`fcard-dot ${dotKind(u)}`} />
                    </button>
                    <button
                      className="fcard-meta"
                      onClick={() => openProfile(u)}
                    >
                      <b>{u}</b>
                      <span className="fcard-status">Request pending…</span>
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        ) : !hasFriends ? (
          <div className="home-empty">
            <div className="home-empty-ill">
              <Icon name="users" size={34} />
            </div>
            <h4>Your circle starts here</h4>
            <p>
              Add friends by their Relay username to see who&apos;s around and
              start conversations.
            </p>
            <button className="btnp primary big" onClick={openAdd}>
              + Add your first friend
            </button>
          </div>
        ) : tab === "online" ? (
          <div className="fsection">
            {online.length === 0 ? (
              <div className="home-empty-mini">
                No friends online right now.
              </div>
            ) : (
              online.map((u) => <FriendCard u={u} key={u} />)
            )}
          </div>
        ) : (
          <div className="fsection">
            {online.length > 0 && (
              <div className="fsection-label">Online — {online.length}</div>
            )}
            {online.map((u) => (
              <FriendCard u={u} key={u} />
            ))}
            {offline.length > 0 && (
              <div className="fsection-label">Offline — {offline.length}</div>
            )}
            {offline.map((u) => (
              <FriendCard u={u} key={u} />
            ))}
          </div>
        )}

      </div>

      {addOpen && (
        <div className="modal-backdrop" onClick={closeAdd}>
          <div
            className="create-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Add a friend"
            onClick={(e) => e.stopPropagation()}
          >
            <button className="modal-close" onClick={closeAdd} aria-label="Close">
              <Icon name="x" size={14} />
            </button>
            <div className="create-head">
              <h3>Add a friend</h3>
              <p>Send a friend request by their Relay username.</p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                props.addFriend(e);
              }}
            >
              <label className="create-label" htmlFor="add-friend-input">
                Username
              </label>
              <input
                id="add-friend-input"
                ref={addRef}
                className="create-input"
                value={props.addInput}
                placeholder="Enter a username…"
                maxLength={32}
                autoComplete="off"
                disabled={props.adding}
                onChange={(e) => {
                  props.setAddInput(e.target.value);
                  if (props.addMsg) props.resetAddFeedback();
                }}
              />
              {props.addMsg &&
                (props.addOk ? (
                  <div className="create-ok">{props.addMsg}</div>
                ) : (
                  <div className="create-error">{props.addMsg}</div>
                ))}
              <div className="create-foot">
                <button type="button" className="btnp" onClick={closeAdd}>
                  {props.addOk ? "Done" : "Cancel"}
                </button>
                <button
                  type="submit"
                  className="btnp primary"
                  disabled={props.adding || !props.addInput.trim()}
                >
                  {props.adding ? (
                    <>
                      <span className="spinner" /> Sending…
                    </>
                  ) : (
                    "Send request"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
