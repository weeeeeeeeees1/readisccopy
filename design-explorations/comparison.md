# Relay — Redesign Concept Comparison

> **Status:** Exploration only. The production app in `app/` is **not** modified. These are standalone HTML/CSS/JS prototypes with mock data. Nothing here is wired to the backend.

## How to view

Open the landing page in any browser:

```
design-explorations/index.html
```

It shows live scaled previews of all four concepts and links to open each one full-size. Or open a concept directly, e.g. `design-explorations/relay-minimal/index.html`.

Each prototype is built for a ~**1746×864** desktop viewport and has a **Populated / Empty state** toggle (bottom-right) plus a clickable profile popover and working tab/segment switches. Relay Focus also has a collapsible rail (click the logo or ☰).

## Phase 1 — What the current app does (analysis)

- **Stack:** Next.js 14 App Router, React 18, TypeScript. Styling is hand-written CSS in `app/globals.css` using CSS custom properties — no UI framework. Inline SVG line-icons (no emoji in chrome).
- **Current tokens:** `--bg #1a1b1e`, `--bg-sidebar #141517`, `--bg-input #26272b`, `--border #2c2d31`, `--text #e8e8ea`, `--text-muted #9a9ba1`, accent `#5b7cfa` (blue). System font stack.
- **Layout today:** a 68px **Discord-style server rail** + a channel/DM sidebar + main content — the single biggest "Discord clone" tell.
- **Features that must survive any redesign:** messaging, DMs, friends + friend requests, presence, search, typing indicators, pins/reactions, voice (LiveKit), 3D avatar customization, account settings, realtime (Pusher) and the existing API routes.

These prototypes keep the dark identity and the font, but swap the blue accent for a **restrained, recognizable purple** (`#7c5cff`) and remove the server rail in favor of distinct navigation per concept.

## The four concepts

| | Concept | Inspiration | Core idea |
|---|---|---|---|
| **A** | **Relay Minimal** | Linear | One intelligent sidebar; compact, precise, type-led. Segmented Online/All/Pending; dense friend rows; compact profile button → popover. |
| **B** | **Relay Social** | Spotify | Welcoming home (greeting + quick actions), rich presence, recent-conversation preview cards; warmer surfaces, softer corners. |
| **C** | **Relay Focus** | Arc | Collapsible slim rail + inset content canvas; maximum conversation room, ⌘K command bar, keyboard-first. |
| **D** | **Relay Signature** | Original | Dock (squircle icons) + contextual lane + stage. Signature details: squircle avatars, accent spine on active/hover. |

## Comparison

| Category | A · Minimal | B · Social | C · Focus | D · Signature |
|---|---|---|---|---|
| **Originality** (vs. Discord) | Medium-high | High | High | **Highest** |
| **Visual quality** | **Very high** | High | High | High |
| **Usability** | **Highest** (instantly familiar) | High | Medium-high (rewards keyboard) | Medium-high (learning curve) |
| **Personality** | Medium | **Highest** | Medium | High |
| **Implementation effort** | **Lowest** (closest to current DOM) | Medium | Medium | Highest (3-zone restructure) |
| **Scalability** (future features) | High | High | **Highest** | High |

### Strengths & weaknesses

**A · Minimal** — *Strength:* the most usable and the cheapest to build; removing the server rail already de-Discords the app, and the single sidebar maps cleanly onto the current DOM. *Weakness:* understated — on its own it can feel a little quiet/corporate.

**B · Social** — *Strength:* the most human and alive; presence, a greeting, and conversation previews make it feel inhabited. *Weakness:* the home view is new work, and richness must be policed so it doesn't drift toward a social-media feed.

**C · Focus** — *Strength:* beautiful use of space, great for heavy conversation use, strong keyboard story. *Weakness:* collapsible-first navigation can hide everyday actions; less discoverable for new users.

**D · Signature** — *Strength:* the most memorable and the clearest "this is Relay, not Discord"; the dock + lane + stage and squircle identity are distinctive yet practical. *Weakness:* the biggest refactor and a slight learning curve.

## Recommendation

Use **A · Minimal as the structural base** (single sidebar, easy to build on today's codebase, instantly usable) and **layer in B · Social's personality** on the Friends/Home views — richer presence, a light greeting, and conversation previews. That combination scores highest across usability + personality while staying realistic to implement.

**D · Signature** is the strongest pure-identity direction and the best answer to "don't look like Discord" — a good choice if the priority is a distinctive brand over implementation speed.

I'd *not* lead with **C · Focus** as the primary shell: elegant, but collapsible-first risks hiding basic actions.

## Phase 5 — Decision needed

Nothing gets implemented until you pick. Options:

1. **A + B** (recommended) — Minimal shell with Social personality.
2. **A** — Minimal only.
3. **B** — Social only.
4. **D** — Signature (boldest identity, biggest refactor).
5. A different mix or specific elements from several.

Tell me which direction (or combination) and I'll plan the implementation into the real `app/` codebase — preserving all existing behavior — as a **new branch + new PR**.
