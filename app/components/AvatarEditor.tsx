"use client";

import { useMemo, useState } from "react";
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

type Tab = "appearance" | "hair" | "face" | "outfit" | "accessories";

const TABS: { id: Tab; label: string }[] = [
  { id: "appearance", label: "Appearance" },
  { id: "hair", label: "Hair" },
  { id: "face", label: "Face" },
  { id: "outfit", label: "Outfit" },
  { id: "accessories", label: "Accessories" },
];

const LABELS: Record<string, string> = {
  none: "None",
  short: "Short",
  buzz: "Buzz",
  long: "Long",
  ponytail: "Ponytail",
  spiky: "Spiky",
  mohawk: "Mohawk",
  afro: "Afro",
  bun: "Bun",
  stubble: "Stubble",
  mustache: "Mustache",
  beard: "Beard",
  neutral: "Neutral",
  smile: "Smile",
  frown: "Frown",
  glasses: "Glasses",
  hat: "Hat",
  headphones: "Headphones",
  earrings: "Earrings",
};
const cap = (s: string) => LABELS[s] ?? s.charAt(0).toUpperCase() + s.slice(1);

/* ------------------------------------------------------------------ */
/* Color swatches — circular, purple selection ring, keyboard-friendly */
/* ------------------------------------------------------------------ */
function Swatches({
  colors,
  value,
  onChange,
  label,
}: {
  colors: string[];
  value: string;
  onChange: (c: string) => void;
  label: string;
}) {
  return (
    <div className="ae-swatches" role="radiogroup" aria-label={label}>
      {colors.map((c) => {
        const on = value.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={on}
            className={`ae-swatch${on ? " on" : ""}`}
            style={{ background: c }}
            onClick={() => onChange(c)}
            aria-label={c}
          />
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Option cards — dark card with a small glyph of the actual option    */
/* ------------------------------------------------------------------ */
function Cards<T extends string>({
  options,
  value,
  onChange,
  render,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  render: (v: T) => JSX.Element;
  label: string;
}) {
  return (
    <div className="ae-cards" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = value === o;
        return (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={on}
            className={`ae-card${on ? " on" : ""}`}
            onClick={() => onChange(o)}
          >
            <span className="ae-card-glyph" aria-hidden>
              {render(o)}
            </span>
            <span className="ae-card-label">{cap(o)}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Glyphs — tiny representations of each option (no emoji)             */
/* ------------------------------------------------------------------ */
const HAIR = "#d8d9e1";
const SKIN = "#54555f";
const INK = "#1d1e24";
const LINE = "#9a9ba3";

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 48 48" width="30" height="30" aria-hidden>
      {children}
    </svg>
  );
}

const Head = () => <circle cx="24" cy="27" r="11" fill={SKIN} />;
const Ban = () => (
  <>
    <circle cx="24" cy="24" r="12" fill="none" stroke={LINE} strokeWidth="2" />
    <line x1="16" y1="32" x2="32" y2="16" stroke={LINE} strokeWidth="2" />
  </>
);

function HairGlyph(style: AvatarConfig["hair"]) {
  switch (style) {
    case "none":
      return <Svg><Ban /></Svg>;
    case "short":
      return (
        <Svg>
          <Head />
          <path d="M13 27 C13 15 35 15 35 27 C35 21 31 19 24 19 C17 19 13 21 13 27 Z" fill={HAIR} />
        </Svg>
      );
    case "buzz":
      return (
        <Svg>
          <Head />
          <path d="M14 25 C14 18 34 18 34 25 C30 22 18 22 14 25 Z" fill={HAIR} opacity="0.85" />
        </Svg>
      );
    case "long":
      return (
        <Svg>
          <Head />
          <path d="M13 27 C13 15 35 15 35 27 C35 21 31 19 24 19 C17 19 13 21 13 27 Z" fill={HAIR} />
          <path d="M13 24 C11 24 11 38 14 39 L15 25 Z" fill={HAIR} />
          <path d="M35 24 C37 24 37 38 34 39 L33 25 Z" fill={HAIR} />
        </Svg>
      );
    case "ponytail":
      return (
        <Svg>
          <Head />
          <path d="M13 27 C13 15 35 15 35 27 C35 21 31 19 24 19 C17 19 13 21 13 27 Z" fill={HAIR} />
          <path d="M34 20 C41 22 41 32 37 37" stroke={HAIR} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </Svg>
      );
    case "spiky":
      return (
        <Svg>
          <Head />
          <path d="M14 23 L17 12 L21 22 L24 11 L27 22 L31 12 L34 23 Z" fill={HAIR} />
        </Svg>
      );
    case "mohawk":
      return (
        <Svg>
          <Head />
          <path d="M21 24 L22 9 L26 9 L27 24 Z" fill={HAIR} />
        </Svg>
      );
    case "afro":
      return (
        <Svg>
          <circle cx="24" cy="22" r="14" fill={HAIR} />
          <Head />
        </Svg>
      );
    case "bun":
      return (
        <Svg>
          <circle cx="24" cy="12" r="4.5" fill={HAIR} />
          <Head />
          <path d="M13 27 C13 16 35 16 35 27 C35 21 31 19 24 19 C17 19 13 21 13 27 Z" fill={HAIR} />
        </Svg>
      );
  }
}

function FacialGlyph(kind: AvatarConfig["facialHair"]) {
  const base = (
    <>
      <Head />
      <circle cx="20" cy="25" r="1.4" fill={INK} />
      <circle cx="28" cy="25" r="1.4" fill={INK} />
    </>
  );
  switch (kind) {
    case "none":
      return (
        <Svg>
          {base}
          <line x1="21" y1="31" x2="27" y2="31" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
        </Svg>
      );
    case "stubble":
      return (
        <Svg>
          {base}
          {[18, 21, 24, 27, 30].map((x) => (
            <circle key={x} cx={x} cy="33" r="0.9" fill={HAIR} />
          ))}
          {[19.5, 22.5, 25.5, 28.5].map((x) => (
            <circle key={x} cx={x} cy="35" r="0.9" fill={HAIR} />
          ))}
        </Svg>
      );
    case "mustache":
      return (
        <Svg>
          {base}
          <path d="M18 30 Q24 28 30 30 Q24 33 18 30 Z" fill={HAIR} />
        </Svg>
      );
    case "beard":
      return (
        <Svg>
          {base}
          <path d="M15 28 C15 40 33 40 33 28 C33 36 15 36 15 28 Z" fill={HAIR} />
          <path d="M18 29 Q24 27 30 29 Q24 32 18 29 Z" fill={HAIR} />
        </Svg>
      );
  }
}

function ExprGlyph(kind: AvatarConfig["expression"]) {
  const eyes = (
    <>
      <circle cx="20" cy="24" r="1.6" fill={INK} />
      <circle cx="28" cy="24" r="1.6" fill={INK} />
    </>
  );
  const mouth =
    kind === "smile"
      ? "M19 30 Q24 35 29 30"
      : kind === "frown"
      ? "M19 33 Q24 28 29 33"
      : "M20 31 L28 31";
  return (
    <Svg>
      <Head />
      {eyes}
      <path d={mouth} stroke={INK} strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </Svg>
  );
}

function AccessoryGlyph(kind: AvatarConfig["accessory"]) {
  switch (kind) {
    case "none":
      return <Svg><Ban /></Svg>;
    case "glasses":
      return (
        <Svg>
          <circle cx="17" cy="24" r="6" fill="none" stroke={HAIR} strokeWidth="2" />
          <circle cx="31" cy="24" r="6" fill="none" stroke={HAIR} strokeWidth="2" />
          <line x1="23" y1="24" x2="25" y2="24" stroke={HAIR} strokeWidth="2" />
          <line x1="11" y1="23" x2="8" y2="21" stroke={HAIR} strokeWidth="2" strokeLinecap="round" />
          <line x1="37" y1="23" x2="40" y2="21" stroke={HAIR} strokeWidth="2" strokeLinecap="round" />
        </Svg>
      );
    case "hat":
      return (
        <Svg>
          <Head />
          <rect x="11" y="18" width="26" height="3.5" rx="1.5" fill={HAIR} />
          <path d="M16 18 C16 10 32 10 32 18 Z" fill={HAIR} />
        </Svg>
      );
    case "headphones":
      return (
        <Svg>
          <Head />
          <path d="M12 26 C12 13 36 13 36 26" fill="none" stroke={HAIR} strokeWidth="2.4" />
          <rect x="9.5" y="24" width="5" height="9" rx="2" fill={HAIR} />
          <rect x="33.5" y="24" width="5" height="9" rx="2" fill={HAIR} />
        </Svg>
      );
    case "earrings":
      return (
        <Svg>
          <Head />
          <circle cx="13.5" cy="30" r="2" fill="#e5b84b" />
          <circle cx="34.5" cy="30" r="2" fill="#e5b84b" />
        </Svg>
      );
  }
}

/* ------------------------------------------------------------------ */
/* Icons for tabs / controls                                           */
/* ------------------------------------------------------------------ */
const ic = {
  stroke: "#c9cad3",
};
function TabIcon({ tab }: { tab: Tab }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (tab) {
    case "appearance":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <circle cx="12" cy="8.5" r="4" {...p} />
          <path d="M5 20 c0-4 3.5-6 7-6s7 2 7 6" {...p} />
        </svg>
      );
    case "hair":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <path d="M4 18 C4 7 20 7 20 18" {...p} />
          <path d="M4 18 c0 2 2 3 3 3 M20 18 c0 2-2 3-3 3" {...p} />
        </svg>
      );
    case "face":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <circle cx="12" cy="12" r="8.5" {...p} />
          <circle cx="9" cy="10.5" r="0.6" fill="currentColor" stroke="none" />
          <circle cx="15" cy="10.5" r="0.6" fill="currentColor" stroke="none" />
          <path d="M8.5 15 c1.5 2 5.5 2 7 0" {...p} />
        </svg>
      );
    case "outfit":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <path d="M8 4 l4 2 4-2 4 3-3 3v10H7V10L4 7z" {...p} />
        </svg>
      );
    case "accessories":
      return (
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden>
          <circle cx="7" cy="14" r="3.5" {...p} />
          <circle cx="17" cy="14" r="3.5" {...p} />
          <path d="M10.5 13 h3 M3.5 13 L2 11 M20.5 13 L22 11" {...p} />
        </svg>
      );
  }
}

const ChevronLeft = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
    <path d="M15 5 l-7 7 7 7" fill="none" stroke={ic.stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ChevronRight = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
    <path d="M9 5 l7 7-7 7" fill="none" stroke={ic.stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ResetIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M4 10 a8 8 0 1 1 1.5 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 5 v5 h5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/* ------------------------------------------------------------------ */
/* Section column helper                                               */
/* ------------------------------------------------------------------ */
function Col({ title, children, span }: { title: string; children: React.ReactNode; span?: boolean }) {
  return (
    <section className={`ae-col${span ? " span" : ""}`}>
      <h4 className="ae-col-title">{title}</h4>
      {children}
    </section>
  );
}

/* ================================================================== */
export default function AvatarEditor({ me, initial, onClose, onSaved }: Props) {
  const initialConfig = useMemo(
    () => sanitizeConfig(initial ?? null) ?? DEFAULT_AVATAR,
    [initial]
  );
  const [config, setConfig] = useState<AvatarConfig>(initialConfig);
  const [tab, setTab] = useState<Tab>("appearance");
  const [yaw, setYaw] = useState(0);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");

  const set = <K extends keyof AvatarConfig>(k: K, v: AvatarConfig[K]) =>
    setConfig((c) => ({ ...c, [k]: v }));

  const rotate = (dir: number) => setYaw((y) => y + (dir * Math.PI) / 4);
  const reset = () => setConfig(initialConfig);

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
      <div
        className="avatar-editor"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Customize your avatar"
      >
        <button className="ae-close" onClick={onClose} aria-label="Close">
          ✕
        </button>

        <header className="ae-head">
          <h3>Customize your avatar</h3>
          <p>Build a 3D avatar — style it your way.</p>
        </header>

        <div className="ae-stage">
          <button
            type="button"
            className="ae-rotate left"
            onClick={() => rotate(1)}
            aria-label="Rotate left"
          >
            <ChevronLeft />
          </button>

          <div className="ae-preview">
            <Avatar3D
              config={config}
              size={340}
              height={440}
              framing="full"
              interactive
              yaw={yaw}
            />
          </div>

          <button
            type="button"
            className="ae-rotate right"
            onClick={() => rotate(-1)}
            aria-label="Rotate right"
          >
            <ChevronRight />
          </button>

          <div className="ae-stage-actions">
            <button type="button" className="ae-randomize" onClick={() => setConfig(randomConfig())}>
              Randomize
            </button>
            <button type="button" className="ae-reset" onClick={reset} aria-label="Reset" title="Reset">
              <ResetIcon />
            </button>
          </div>
        </div>

        <div className="ae-panel">
          <nav className="ae-tabs" role="tablist" aria-label="Customization sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`ae-tab${tab === t.id ? " on" : ""}`}
                onClick={() => setTab(t.id)}
              >
                <TabIcon tab={t.id} />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="ae-panel-body">
            {tab === "appearance" && (
              <div className="ae-cols appearance">
                <Col title="Skin tone">
                  <Swatches label="Skin tone" colors={SKIN_TONES} value={config.skin} onChange={(c) => set("skin", c)} />
                </Col>
                <Col title="Hair color">
                  <Swatches label="Hair color" colors={HAIR_COLORS} value={config.hairColor} onChange={(c) => set("hairColor", c)} />
                </Col>
                <Col title="Hair style" span>
                  <Cards label="Hair style" options={HAIR_STYLES} value={config.hair} onChange={(v) => set("hair", v)} render={HairGlyph} />
                </Col>
              </div>
            )}

            {tab === "hair" && (
              <div className="ae-cols hair">
                <Col title="Hair style" span>
                  <Cards label="Hair style" options={HAIR_STYLES} value={config.hair} onChange={(v) => set("hair", v)} render={HairGlyph} />
                </Col>
                <Col title="Hair color">
                  <Swatches label="Hair color" colors={HAIR_COLORS} value={config.hairColor} onChange={(c) => set("hairColor", c)} />
                </Col>
              </div>
            )}

            {tab === "face" && (
              <div className="ae-cols face">
                <Col title="Eye color">
                  <Swatches label="Eye color" colors={EYE_COLORS} value={config.eyes} onChange={(c) => set("eyes", c)} />
                </Col>
                <Col title="Facial hair">
                  <Cards label="Facial hair" options={FACIAL_HAIR} value={config.facialHair} onChange={(v) => set("facialHair", v)} render={FacialGlyph} />
                </Col>
                <Col title="Expression">
                  <Cards label="Expression" options={EXPRESSIONS} value={config.expression} onChange={(v) => set("expression", v)} render={ExprGlyph} />
                </Col>
              </div>
            )}

            {tab === "outfit" && (
              <div className="ae-cols outfit">
                <Col title="Outfit color">
                  <Swatches label="Outfit color" colors={OUTFIT_COLORS} value={config.outfit} onChange={(c) => set("outfit", c)} />
                </Col>
              </div>
            )}

            {tab === "accessories" && (
              <div className="ae-cols accessories">
                <Col title="Accessory" span>
                  <Cards label="Accessory" options={ACCESSORIES} value={config.accessory} onChange={(v) => set("accessory", v)} render={AccessoryGlyph} />
                </Col>
              </div>
            )}
          </div>
        </div>

        <footer className="ae-foot">
          {status === "saving" && <span className="ae-status muted">Saving…</span>}
          {status === "saved" && <span className="ae-status ok-text">Saved!</span>}
          {status === "error" && <span className="ae-status danger-text">{error}</span>}
          <button type="button" className="ae-cancel" onClick={onClose}>
            {status === "saved" ? "Close" : "Cancel"}
          </button>
          <button type="button" className="ae-save" onClick={save} disabled={status === "saving"}>
            Save avatar
          </button>
        </footer>
      </div>
    </div>
  );
}
