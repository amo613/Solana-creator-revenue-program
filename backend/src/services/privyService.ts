// Privy server-side helpers (Phase 1, NOTIFICATIONS-PRIVY-PLAN.md §5.3).
//
// Verifies the Privy identity token a logged-in user sends from the frontend,
// then extracts privyDid + email from linked_accounts so we can sync those onto
// our wallet-keyed NotificationContact.
//
// Identity tokens are local-verifiable JWTs (ES256, JWKS at auth.privy.io) — no
// rate-limited REST call required. The token itself carries linked_accounts.

import { createRemoteJWKSet } from "jose";
import { verifyIdentityToken } from "@privy-io/node";
import logger from "../config/logger";

const PRIVY_APP_ID = process.env.PRIVY_APP_ID || "";

// Lazily build the JWKS resolver on first use. jose caches the response.
let _jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
function jwks() {
  if (_jwks) return _jwks;
  if (!PRIVY_APP_ID) throw new Error("PRIVY_APP_ID is not set");
  _jwks = createRemoteJWKSet(
    new URL(`https://auth.privy.io/api/v1/apps/${PRIVY_APP_ID}/jwks.json`)
  );
  return _jwks;
}

export interface PrivyContactInfo {
  did: string;
  email: string | null;
  googleEmail: string | null;
  twitterHandle: string | null;
}

/**
 * Verify a Privy identity token and pull the bits we care about for the
 * NotificationContact. Throws if the token is invalid/expired/wrong app.
 */
export async function extractContactFromIdentityToken(identityToken: string): Promise<PrivyContactInfo> {
  if (!PRIVY_APP_ID) throw new Error("PRIVY_APP_ID is not set");
  const user = await verifyIdentityToken({
    identity_token: identityToken,
    app_id: PRIVY_APP_ID,
    verification_key: jwks(),
  });

  const linked = (user as any).linked_accounts ?? [];
  let email: string | null = null;
  let googleEmail: string | null = null;
  let twitterHandle: string | null = null;

  for (const acct of linked) {
    if (!acct || typeof acct !== "object") continue;
    switch (acct.type) {
      case "email":
        // Privy verifies email via OTP — these are pre-verified for us.
        if (typeof acct.address === "string") email = acct.address.toLowerCase().trim();
        break;
      case "google_oauth":
        if (typeof acct.email === "string") googleEmail = acct.email.toLowerCase().trim();
        break;
      case "twitter_oauth":
        if (typeof acct.username === "string") twitterHandle = acct.username;
        break;
    }
  }

  // Prefer the explicit email-login address; fall back to google_oauth email.
  // X/Twitter never gives a reliable email (covered in NOTIFICATIONS-PRIVY-PLAN.md §1.1).
  const resolved = email ?? googleEmail;

  logger.debug(
    { did: user.id, hasEmail: !!resolved },
    "[Privy] identity token verified"
  );

  return {
    did: user.id,
    email: resolved,
    googleEmail,
    twitterHandle,
  };
}
