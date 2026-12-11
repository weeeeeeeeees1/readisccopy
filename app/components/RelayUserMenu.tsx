"use client";

import { useEffect, useRef, useState } from "react";
import { useClerk, useUser } from "@clerk/nextjs";

/**
 * A native, Relay-themed account menu that replaces Clerk's default (white)
 * <UserButton> popover while still using Clerk for everything underneath.
 *
 * - "Manage account" opens Clerk's managed account UI (clerk.openUserProfile()).
 * - "Sign out" calls Clerk's supported signOut().
 *
 * Clerk stays the auth provider; we only restyle the trigger + popover so they
 * match Relay's dark theme. The Clerk-managed modal is themed via the
 * ClerkProvider `appearance` in app/layout.tsx.
 */
export default function RelayUserMenu() {
  const { user } = useUser();
  const { signOut, openUserProfile } = useClerk();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const name = user?.fullName || user?.username || "Account";
  const sub =
    user?.username ||
    user?.primaryEmailAddress?.emailAddress ||
    "Signed in";

  return (
    <div className="rum" ref={wrapRef}>
      <button
        className="rum-trigger"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        title="Account"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.2A1.6 1.6 0 0 0 6.6 19l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 13.4H3a2 2 0 1 1 0-4h.2A1.6 1.6 0 0 0 4.9 6.6l-.1-.1A2 2 0 1 1 7.6 3.7l.1.1A1.6 1.6 0 0 0 10 3h0a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 2.7 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 21 10.6h0a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4.9z" />
        </svg>
      </button>

      {open && (
        <div className="rum-pop" role="menu">
          <div className="rum-head">
            {user?.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="rum-avatar" src={user.imageUrl} alt="" />
            ) : (
              <div className="rum-avatar rum-avatar-fallback">
                {name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="rum-id">
              <b>{name}</b>
              <span>{sub}</span>
            </div>
          </div>
          <div className="rum-divider" />
          <button
            className="rum-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              openUserProfile();
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="8" r="4" />
              <path d="M6 20c0-3 3-5 6-5s6 2 6 5" />
            </svg>
            Manage account
          </button>
          <button
            className="rum-item danger"
            role="menuitem"
            onClick={() => signOut({ redirectUrl: "/" })}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <path d="M16 17l5-5-5-5" />
              <path d="M21 12H9" />
            </svg>
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
