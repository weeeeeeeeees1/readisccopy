"use client";

/**
 * VoiceConnection — the live LiveKit room, headless and PERSISTENT.
 *
 * Mounted once at the app root whenever the user is connected (live && inVoice),
 * independent of the current view, so audio keeps running while you read and
 * switch text channels ("talk while you browse"). It owns the Room, publishes
 * the mic, and reports participants / active speakers / shared screens upward;
 * mute and screen-share are driven declaratively by props. Audio elements attach
 * to a persistent sink passed in by the parent. Unmounting (leave / disconnect)
 * tears the room down.
 *
 * The presentational layers (the server Hangout panel and the voice view) render
 * from the reported state — they do not own the connection.
 */

import { useEffect, useRef } from "react";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type LocalTrackPublication,
  type Track as TrackType,
} from "livekit-client";

export type ScreenTrack = { sid: string; track: RemoteTrack | TrackType };

export type VoiceState = {
  status: string;
  participants: string[];
  speakers: string[];
  screens: ScreenTrack[];
};

export default function VoiceConnection({
  url,
  token,
  muted,
  sharing,
  audioEl,
  onState,
  onSharing,
}: {
  url: string;
  token: string;
  muted: boolean;
  sharing: boolean;
  audioEl: HTMLElement | null;
  onState: (s: VoiceState) => void;
  onSharing: (actual: boolean) => void;
}) {
  const roomRef = useRef<Room | null>(null);
  const stateRef = useRef<VoiceState>({
    status: "connecting…",
    participants: [],
    speakers: [],
    screens: [],
  });
  const onStateRef = useRef(onState);
  onStateRef.current = onState;
  const onSharingRef = useRef(onSharing);
  onSharingRef.current = onSharing;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const push = (patch: Partial<VoiceState>) => {
    stateRef.current = { ...stateRef.current, ...patch };
    onStateRef.current(stateRef.current);
  };

  useEffect(() => {
    let cancelled = false;
    const room = new Room();
    roomRef.current = room;

    const refresh = () => {
      push({
        participants: [
          room.localParticipant.identity,
          ...Array.from(room.remoteParticipants.values()).map((p) => p.identity),
        ],
      });
    };

    const screens = () => {
      const list: ScreenTrack[] = [];
      const collect = (pubs: Map<string, { track?: RemoteTrack | TrackType | null; source: string }>) => {
        pubs.forEach((pub) => {
          if (pub.track && pub.source === Track.Source.ScreenShare) {
            list.push({ sid: pub.track.sid ?? Math.random().toString(36), track: pub.track });
          }
        });
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      collect(room.localParticipant.trackPublications as any);
      room.remoteParticipants.forEach((p) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        collect(p.trackPublications as any)
      );
      push({ screens: list });
    };

    const attachAudio = (track: RemoteTrack) => {
      if (track.kind === Track.Kind.Audio && audioEl) {
        audioEl.appendChild(track.attach());
      }
    };

    room
      .on(RoomEvent.ParticipantConnected, refresh)
      .on(RoomEvent.ParticipantDisconnected, () => {
        refresh();
        screens();
      })
      .on(RoomEvent.ActiveSpeakersChanged, (list) => {
        if (!cancelled) push({ speakers: list.map((p) => p.identity) });
      })
      .on(RoomEvent.TrackSubscribed, (track) => {
        attachAudio(track as RemoteTrack);
        screens();
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        (track as RemoteTrack).detach().forEach((el) => el.remove());
        screens();
      })
      .on(RoomEvent.LocalTrackPublished, screens)
      .on(RoomEvent.LocalTrackUnpublished, (pub: LocalTrackPublication) => {
        pub.track?.detach().forEach((el) => el.remove());
        screens();
      })
      .on(RoomEvent.Disconnected, () => {
        if (!cancelled) push({ status: "disconnected" });
      });

    (async () => {
      try {
        await room.connect(url, token);
        if (cancelled) {
          room.disconnect();
          return;
        }
        await room.localParticipant.setMicrophoneEnabled(!mutedRef.current);
        push({ status: "connected" });
        refresh();
      } catch (e) {
        if (!cancelled) {
          push({
            status: "error: " + (e instanceof Error ? e.message : "connect failed"),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      room.disconnect();
      roomRef.current = null;
    };
    // url/token identify the connection; reconnect only when they change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, token, audioEl]);

  // declaratively reconcile mute
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    room.localParticipant.setMicrophoneEnabled(!muted).catch(() => {});
  }, [muted]);

  // declaratively reconcile screen share
  useEffect(() => {
    const room = roomRef.current;
    if (!room) return;
    let cancelled = false;
    (async () => {
      try {
        await room.localParticipant.setScreenShareEnabled(sharing);
      } catch {
        if (!cancelled) onSharingRef.current(false); // picker cancelled / failed
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sharing]);

  return null;
}
