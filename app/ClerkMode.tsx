"use client";

import { SignedIn, SignedOut, SignIn, useUser } from "@clerk/nextjs";
import ChatApp from "./ChatApp";
import RelayUserMenu from "./components/RelayUserMenu";
import { clerkAppearance } from "./lib/clerkAppearance";

function deriveHandle(user: ReturnType<typeof useUser>["user"]): string {
  if (!user) return "user";
  return (
    user.username ||
    user.primaryEmailAddress?.emailAddress?.split("@")[0] ||
    user.firstName ||
    user.id.slice(0, 8)
  );
}

function SignedInApp() {
  const { user, isLoaded } = useUser();
  if (!isLoaded) {
    return (
      <div className="gate">
        <div className="gate-card">
          <div className="brand big">
            <span className="brand-dot" />
            Relay
          </div>
          <p className="gate-sub">Loading…</p>
        </div>
      </div>
    );
  }
  const identity = deriveHandle(user);
  return (
    <ChatApp
      identity={identity}
      avatarUrl={user?.imageUrl}
      accountControl={<RelayUserMenu />}
    />
  );
}

export default function ClerkMode() {
  return (
    <>
      <SignedOut>
        <div className="gate">
          <div className="gate-hero">
            <div className="brand big">
              <span className="brand-dot" />
              Relay
            </div>
            <p className="gate-sub">Chat, voice, and servers for your crew.</p>
            <SignIn routing="hash" appearance={clerkAppearance} />
          </div>
        </div>
      </SignedOut>
      <SignedIn>
        <SignedInApp />
      </SignedIn>
    </>
  );
}
