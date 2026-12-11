"use client";

import { useEffect, useRef, useState } from "react";

// Ready Player Me serves the creator per subdomain. "demo" works out of the
// box; set NEXT_PUBLIC_RPM_SUBDOMAIN to your own RPM app subdomain for custom
// branding/assets. `frameApi` turns on the postMessage event stream.
const SUBDOMAIN = process.env.NEXT_PUBLIC_RPM_SUBDOMAIN || "demo";
const IFRAME_SRC = `https://${SUBDOMAIN}.readyplayer.me/avatar?frameApi&clearCache`;

type Props = {
  me: string;
  onClose: () => void;
  onSaved?: (assets: { model: string; image: string }) => void;
};

type RpmEvent = {
  source?: string;
  eventName?: string;
  data?: { url?: string };
};

export default function AvatarEditor({ me, onClose, onSaved }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [error, setError] = useState("");

  useEffect(() => {
    async function save(avatarUrl: string) {
      setStatus("saving");
      setError("");
      try {
        const res = await fetch("/api/avatar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ me, avatarId: avatarUrl }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          model?: string;
          image?: string;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          setStatus("error");
          setError(data.error || "Couldn't save that avatar.");
          return;
        }
        setStatus("saved");
        if (data.model && data.image) {
          onSaved?.({ model: data.model, image: data.image });
        }
      } catch {
        setStatus("error");
        setError("Network error while saving.");
      }
    }

    function onMessage(event: MessageEvent) {
      // Only trust messages from the RPM frame itself.
      let host = "";
      try {
        host = new URL(event.origin).hostname;
      } catch {
        return;
      }
      if (host !== "readyplayer.me" && !host.endsWith(".readyplayer.me")) return;

      // RPM posts JSON strings. Ignore everything else (other frames/origins).
      let json: RpmEvent | null = null;
      try {
        json =
          typeof event.data === "string"
            ? (JSON.parse(event.data) as RpmEvent)
            : (event.data as RpmEvent);
      } catch {
        return;
      }
      if (!json || json.source !== "readyplayerme") return;

      // Subscribe to all v1 events once the frame signals it's ready.
      if (json.eventName === "v1.frame.ready") {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({
            target: "readyplayerme",
            type: "subscribe",
            eventName: "v1.**",
          }),
          "*"
        );
      }

      // Avatar finished: data.url is the GLB (models.readyplayer.me/<id>.glb).
      if (json.eventName === "v1.avatar.exported" && json.data?.url) {
        void save(json.data.url);
      }
    }

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [me, onSaved]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="avatar-editor" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>
          ✕
        </button>
        <div className="avatar-editor-head">
          <h3>Customize your avatar</h3>
          <p className="muted">
            Build a 3D avatar — when you finish in the editor it saves to your
            profile automatically.
          </p>
        </div>
        <iframe
          ref={iframeRef}
          title="Avatar creator"
          className="avatar-editor-frame"
          src={IFRAME_SRC}
          allow="camera *; microphone *; clipboard-write"
        />
        <div className="avatar-editor-foot">
          {status === "saving" && <span className="muted">Saving…</span>}
          {status === "saved" && (
            <span className="ok-text">Saved! Your avatar is updated.</span>
          )}
          {status === "error" && <span className="danger-text">{error}</span>}
          {status === "saved" ? (
            <button onClick={onClose}>Done</button>
          ) : (
            <button className="ghost" onClick={onClose}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
