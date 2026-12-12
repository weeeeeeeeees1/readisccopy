"use client";

/**
 * HangoutPanel — the right-hand social column of a server (Option 6).
 *
 * Replaces the plain member list with a live social presence area: the shared
 * VoiceSurface (a 3D diorama of the REAL avatars of whoever is in the voice
 * lounge, screen shares, and Join / mute / share / leave controls) above a
 * compact member roster. All data is real presence — no simulated users. The
 * panel is collapsible; when collapsed the parent unmounts it so the diorama
 * stops rendering, while the root VoiceConnection keeps the call alive.
 */

import VoiceSurface from "./VoiceSurface";
import Avatar from "./Avatar";
import Icon from "./Icon";
import type { ScreenTrack } from "./VoiceConnection";

export default function HangoutPanel({
  channelLabel,
  connected,
  audioAvailable,
  participants,
  speakers,
  muted,
  sharing,
  screens,
  configs,
  avatars,
  members,
  me,
  isOnline,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleShare,
  openProfile,
  onCollapse,
}: {
  channelLabel: string;
  connected: boolean;
  audioAvailable: boolean;
  participants: string[];
  speakers: string[];
  muted: boolean;
  sharing: boolean;
  screens: ScreenTrack[];
  configs: Record<string, string>;
  avatars: Record<string, string>;
  members: string[];
  me: string;
  isOnline: (h: string) => boolean;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleShare: () => void;
  openProfile: (h: string) => void;
  onCollapse: () => void;
}) {
  const onlineM = members.filter((u) => isOnline(u));
  const offlineM = members.filter((u) => !isOnline(u));

  return (
    <aside className="hangout-panel" aria-label="Hangout">
      <div className="hangout-panel-head">
        <span className="hangout-panel-title">
          <Icon name="gamepad" size={15} /> Hangout
        </span>
        <button
          className="hangout-collapse"
          onClick={onCollapse}
          title="Collapse Hangout"
          aria-label="Collapse Hangout panel"
        >
          <Icon name="x" size={15} />
        </button>
      </div>

      <VoiceSurface
        channelLabel={channelLabel}
        connected={connected}
        audioAvailable={audioAvailable}
        participants={participants}
        speakers={speakers}
        muted={muted}
        sharing={sharing}
        screens={screens}
        configs={configs}
        onJoin={onJoin}
        onLeave={onLeave}
        onToggleMute={onToggleMute}
        onToggleShare={onToggleShare}
      />

      <div className="hangout-members">
        <div className="hangout-members-label">Members — {members.length}</div>
        {[...onlineM, ...offlineM].map((u) => (
          <button
            key={u}
            className="hangout-member"
            onClick={() => openProfile(u)}
            title={`View ${u}`}
          >
            <Avatar handle={u} url={avatars[u]} size={26} />
            <span className="hangout-member-name">
              {u}
              {u === me ? " (you)" : ""}
            </span>
            <span className={`rv-dot ${isOnline(u) ? "on" : "off"}`} />
          </button>
        ))}
      </div>
    </aside>
  );
}
