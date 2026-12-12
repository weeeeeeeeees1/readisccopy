"use client";

/**
 * VoiceSurface — the shared visual of the voice lounge.
 *
 * A small 3D diorama of the REAL avatars of whoever is connected, any shared
 * screens, and the Join / mute / share / leave controls. Purely presentational:
 * it reads live state reported by the single root VoiceConnection and calls back
 * up. Used both inside the server Hangout panel (compact) and as the dedicated
 * voice view (full). No simulated users.
 */

import { useEffect, useRef } from "react";
import HangoutDiorama, { type DioramaPerson } from "./HangoutDiorama";
import Icon from "./Icon";
import type { ScreenTrack } from "./VoiceConnection";

function ScreenShares({ screens }: { screens: ScreenTrack[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    host.innerHTML = "";
    for (const s of screens) {
      const el = s.track.attach() as HTMLVideoElement;
      el.className = "hangout-screen";
      host.appendChild(el);
    }
    return () => {
      for (const s of screens) s.track.detach().forEach((el) => el.remove());
      if (host) host.innerHTML = "";
    };
  }, [screens]);
  if (screens.length === 0) return null;
  return <div className="hangout-screens" ref={ref} />;
}

export default function VoiceSurface({
  channelLabel,
  connected,
  audioAvailable,
  participants,
  speakers,
  muted,
  sharing,
  screens,
  configs,
  full = false,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleShare,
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
  full?: boolean;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleShare: () => void;
}) {
  const people: DioramaPerson[] = participants.map((h) => ({
    handle: h,
    config: configs[h],
    speaking: speakers.includes(h),
  }));

  return (
    <div className={`voice-surface${full ? " full" : ""}`}>
      <div className="hangout-voice-head">
        <Icon name="volume" size={14} />
        <span className="hangout-voice-chan">{channelLabel}</span>
        <span className="hangout-voice-count">{participants.length}</span>
      </div>

      {participants.length === 0 ? (
        <div className="hangout-lounge-empty">
          <p>Nobody&rsquo;s in the lounge yet.</p>
          {!audioAvailable && (
            <p className="muted-note">
              Voice presence is live; set LiveKit env vars for real audio.
            </p>
          )}
        </div>
      ) : (
        <HangoutDiorama people={people} />
      )}

      <ScreenShares screens={screens} />

      {connected ? (
        <div className="hangout-voice-controls">
          <button
            className={muted ? "ghost" : ""}
            onClick={onToggleMute}
            title={muted ? "Unmute" : "Mute"}
          >
            <Icon name={muted ? "mic-off" : "mic"} size={15} />
            {muted ? "Unmute" : "Mute"}
          </button>
          <button
            className={sharing ? "danger" : ""}
            onClick={onToggleShare}
            title={sharing ? "Stop sharing" : "Share screen"}
          >
            <Icon name="screen" size={15} />
            {sharing ? "Stop share" : "Share"}
          </button>
          <button className="danger" onClick={onLeave} title="Disconnect">
            <Icon name="logout" size={15} /> Leave
          </button>
        </div>
      ) : (
        <button
          className="btnp primary hangout-join"
          onClick={onJoin}
          title={audioAvailable ? "Join voice" : "Join the lounge"}
        >
          <Icon name="volume" size={15} /> Join Voice
        </button>
      )}
    </div>
  );
}
