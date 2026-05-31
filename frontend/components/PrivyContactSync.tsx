"use client";

// Phase 1 — once both Privy AND our backend wallet-auth are green, pull Privy's
// identity token and POST it to /api/notifications/privy-link. The backend
// verifies it via JWKS, extracts linked email + DID, and attaches them to the
// wallet-keyed NotificationContact (email is alreadyVerified=true → no second
// verify mail). Idempotent on the server side; the ref guards against duplicate
// posts within the same browser session.
//
// Mount once inside PrivyProvider + after the wallet-auth hook is reachable.
// Returns null.

import { useEffect, useRef } from "react";
import { usePrivy, useIdentityToken } from "@privy-io/react-auth";
import { useAuth } from "@/lib/hooks";
import * as api from "@/lib/api";

export function PrivyContactSync() {
  const { ready, authenticated: privyAuthed } = usePrivy();
  const { identityToken } = useIdentityToken();
  const { authenticated: backendAuthed } = useAuth();
  const lastSyncedToken = useRef<string | null>(null);

  useEffect(() => {
    if (!ready || !privyAuthed || !backendAuthed) return;
    if (!identityToken) return;
    if (lastSyncedToken.current === identityToken) return; // already pushed this token

    lastSyncedToken.current = identityToken;
    api.linkPrivyContact(identityToken).catch((err) => {
      // Reset the ref so we'll retry on next state change.
      lastSyncedToken.current = null;
      // Silent — server logs the detail; user-facing "you're logged in" doesn't depend on this.
      // eslint-disable-next-line no-console
      console.warn("[PrivyContactSync] link failed", err);
    });
  }, [ready, privyAuthed, backendAuthed, identityToken]);

  return null;
}
