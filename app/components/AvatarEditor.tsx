"use client";

import { useState } from "react";
import Avatar3D from "./Avatar3D";
import {
  ACCESSORIES,
  DEFAULT_AVATAR,
  EXPRESSIONS,
  EYE_COLORS,
  FACIAL_HAIR,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_COLORS,
  SKIN_TONES,
  randomConfig,
  sanitizeConfig,
  type AvatarConfig,
} from "../lib/avatar";

type Props = {
  me: string;
  initial?: AvatarConfig | string | null;
  onClose: () => void;
  onSaved?: (config: AvatarConfig) => void;
};

function Swatches({
  colors,
  value,
  onChange,
}: {
  colors: string[];
  value: string;
  onChange: (c: string) => void;
}) {
  return (
    <div className="swatches">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch${value.toLowerCase() === c.toLowerCase() ? " on" : ""}`}
          style={{ background: c }}
          onClick={() => onChange(c)}
          aria-label={c}
        />
      ))}
    </div>
  );
}

export default function AvatarEditor({ me, initial, onClose, onSaved }: Props) {
  const [config, setConfig] = useState<AvatarConfig>(
    () => sanitizeConfig(initial ?? null) ?? DEFAULT_AVATAR
  );
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const [error, setError] = useState("");

  const set = <K extends keyof AvatarConfig>(k: K, v: AvatarConfig[K]) =>
    setConfig((c) => ({ ...c, [k]: v }));

  async function save() {
    setStatus("saving");
    setError("");
    try {
      const res = await fetch("/api/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ me, config }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        config?: AvatarConfig;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setStatus("error");
        setError(data.error || "Couldn't save your avatar.");
        return;
      }
      setStatus("saved");
      onSaved?.(data.config ?? config);
    } catch {
      setStatus("error");
      setError("Network error while saving.");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="avatar-editor" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>
          ✕
        </button>
        <div className="avatar-editor-head">
          <h3>Customize your avatar</h3>
          <p className="muted">Build a 3D avatar — drag the preview to spin it.</p>
        </div>

        <div className="avatar-editor-body">
          <div className="avatar-editor-preview">
            <Avatar3D config={config} size={260} spin interactive />
          </div>

          <div className="avatar-editor-controls">
            <label>Skin</label>
            <Swatches colors={SKIN_TONES} value={config.skin} onChange={(c) => set("skin", c)} />

            <label>Hair style</label>
            <div className="chip-row">
              {HAIR_STYLES.map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`chip${config.hair === h ? " on" : ""}`}
                  onClick={() => set("hair", h)}
                >
                  {h}
                </button>
              ))}
            </div>

            <label>Hair color</label>
            <Swatches
              colors={HAIR_COLORS}
              value={config.hairColor}
              onChange={(c) => set("hairColor", c)}
            />

            <label>Facial hair</label>
            <div className="chip-row">
              {FACIAL_HAIR.map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`chip${config.facialHair === f ? " on" : ""}`}
                  onClick={() => set("facialHair", f)}
                >
                  {f}
                </button>
              ))}
            </div>

            <label>Eyes</label>
            <Swatches colors={EYE_COLORS} value={config.eyes} onChange={(c) => set("eyes", c)} />

            <label>Outfit</label>
            <Swatches
              colors={OUTFIT_COLORS}
              value={config.outfit}
              onChange={(c) => set("outfit", c)}
            />

            <label>Accessory</label>
            <div className="chip-row">
              {ACCESSORIES.map((a) => (
                <button
                  key={a}
                  type="button"
                  className={`chip${config.accessory === a ? " on" : ""}`}
                  onClick={() => set("accessory", a)}
                >
                  {a}
                </button>
              ))}
            </div>

            <label>Expression</label>
            <div className="chip-row">
              {EXPRESSIONS.map((e) => (
                <button
                  key={e}
                  type="button"
                  className={`chip${config.expression === e ? " on" : ""}`}
                  onClick={() => set("expression", e)}
                >
                  {e}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="ghost randomize"
              onClick={() => setConfig(randomConfig())}
            >
              🎲 Randomize
            </button>
          </div>
        </div>

        <div className="avatar-editor-foot">
          {status === "saving" && <span className="muted">Saving…</span>}
          {status === "saved" && (
            <span className="ok-text">Saved! Your avatar is updated.</span>
          )}
          {status === "error" && <span className="danger-text">{error}</span>}
          <button className="ghost" onClick={onClose}>
            {status === "saved" ? "Close" : "Cancel"}
          </button>
          <button onClick={save} disabled={status === "saving"}>
            Save avatar
          </button>
        </div>
      </div>
    </div>
  );
}
