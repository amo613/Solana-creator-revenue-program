"use client";

// Bridges a Privy login into the wallet-adapter signing layer + backend auth.
//
// Two modes, distinguished by the RELIABLE onComplete.wasAlreadyAuthenticated flag
// (a boolean — unlike onComplete.loginAccount, which is timing-flaky on reload):
//
//   • FRESH login: the user just chose a method this tick → drive that wallet
//     (email/social → embedded "Privy"; external → the matched adapter). select it.
//   • RESTORE (page reload / already-authenticated): do NOT switch. External wallets
//     are reconnected on reload by wallet-adapter's autoConnect ALONE — Privy's own
//     connector auto-connect is deliberately OFF (shouldAutoConnect:false, see
//     providers.tsx): two parallel reconnects to the same extension made Solflare
//     invalidate its session and throw "Invalid account" on the next signAndSend.
//     Leave whatever was restored alone and just authenticate it. Only if NOTHING is
//     connected (embedded user, whose "Privy" wallet can't be autoConnect-restored —
//     it registers too late) do we select "Privy"; PrivyWalletStandardBridge's
//     standard:connect brings it up.
//
// We never call connect() ourselves (an explicit connect() on the embedded wallet
// throws WalletAccountError before Privy is ready). The embedded reconnect lives in
// PrivyWalletStandardBridge. We never auth a wallet other than the intended one on a
// fresh login.
import { useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivy, useLogin } from "@privy-io/react-auth";
import { useAuth } from "@/lib/hooks";

const EMBEDDED_WALLET = "Privy"; // wallet-adapter adapter name of the Privy embedded wallet
const MAX_AUTH_ATTEMPTS = 3; // Step 2: stop re-firing the backend challenge after this many fails

type Intent =
  | { mode: "fresh"; embedded: true }
  | { mode: "fresh"; embedded: false; clientType: string }
  | { mode: "restore" };

export function PrivyAuthBridge() {
  const { ready, authenticated: privyAuthed } = usePrivy();
  const { wallets, wallet, publicKey, connected, connecting, select, signMessage } = useWallet();
  const { authenticated: backendAuthed, login, loading: authLoading } = useAuth();

  const [intent, setIntent] = useState<Intent | null>(null);
  useLogin({
    onComplete: (params) => {
      if (params.wasAlreadyAuthenticated) { setIntent({ mode: "restore" }); return; }
      const acct = params.loginAccount as { type?: string; walletClientType?: string } | null;
      if (acct?.type === "wallet") {
        setIntent({ mode: "fresh", embedded: false, clientType: (acct.walletClientType ?? "").toLowerCase() });
      } else {
        setIntent({ mode: "fresh", embedded: true }); // email / google / etc.
      }
    },
  });
  useEffect(() => { if (!privyAuthed) setIntent(null); }, [privyAuthed]);

  // For a fresh login: the wallet-adapter adapter name we drive. (restore uses no target.)
  const freshTarget = useMemo<string | null>(() => {
    if (!intent || intent.mode !== "fresh") return null;
    if (intent.embedded) return EMBEDDED_WALLET;
    const ct = intent.clientType;
    const exact = wallets.find((w) => w.adapter.name.toLowerCase() === ct);
    if (exact) return exact.adapter.name;
    // #4 — Privy's walletClientType isn't guaranteed to be an exact lowercase match of
    // the adapter name (branding/spacing drift). Fall back to a contains-match either way.
    const fuzzy = wallets.find((w) => {
      const n = w.adapter.name.toLowerCase();
      return ct.length > 1 && (n.includes(ct) || ct.includes(n));
    });
    return fuzzy?.adapter.name ?? null;
  }, [intent, wallets]);

  // Step 1 — select. Once per session (`acted`), reset on logout.
  const acted = useRef(false);
  useEffect(() => {
    if (!ready || !privyAuthed || !intent) { acted.current = false; return; }
    if (acted.current || connecting) return;

    if (intent.mode === "fresh") {
      if (!freshTarget) return; // wait for the target to resolve / register
      if (wallet?.adapter.name === freshTarget) { acted.current = true; return; } // already right
      const target = wallets.find((w) => w.adapter.name === freshTarget);
      if (!target) return;
      acted.current = true;
      select(target.adapter.name);
    } else {
      // restore: never switch away from a restored (external) wallet.
      if (wallet || connected) { acted.current = true; return; }
      const embedded = wallets.find((w) => w.adapter.name === EMBEDDED_WALLET);
      if (!embedded) return; // embedded not registered yet — wait
      acted.current = true;
      select(embedded.adapter.name);
    }
  }, [ready, privyAuthed, intent, freshTarget, wallet, wallets, connected, connecting, select]);

  // Step 2 — run the backend challenge once a wallet is connected. Fresh: only the
  // chosen wallet. Restore: whatever was restored/brought up.
  const didAuth = useRef(false);
  const authAttempts = useRef(0); // #2 — cap retries so a persistent failure can't hammer the backend
  useEffect(() => {
    if (!ready || !privyAuthed) { didAuth.current = false; authAttempts.current = 0; return; }
    if (backendAuthed) { didAuth.current = true; authAttempts.current = 0; return; } // success refills budget
    if (didAuth.current || authLoading) return;
    if (!connected || !publicKey || !signMessage) return;
    if (intent?.mode === "fresh" && freshTarget && wallet?.adapter.name !== freshTarget) return;
    if (authAttempts.current >= MAX_AUTH_ATTEMPTS) return; // gave up after repeated failures
    didAuth.current = true;
    authAttempts.current += 1;
    login().catch(() => { didAuth.current = false; });
  }, [ready, privyAuthed, intent, freshTarget, wallet, connected, publicKey, signMessage, backendAuthed, authLoading, login]);

  // Step 3 — reconnect an external wallet that spontaneously dropped mid-session.
  // Solflare briefly clears its wallet-standard account right after a
  // signAndSendTransaction → the StandardWalletAdapter emits 'disconnect' →
  // WalletProvider sets walletName=null → the wallet is fully DESELECTED and does NOT
  // self-recover (the adapter won't reconnect a null #account). Symptom: after the 1st
  // tx the address chip empties and nothing else signs. Phantom/MetaMask don't drop.
  // Privy's own auto-reconnect is off (shouldAutoConnect:false, to avoid the reload
  // double-connect), so we re-select the wallet here to force ONE clean wallet-adapter
  // reconnect. Budget-capped so a wallet that genuinely refuses to reconnect can't loop.
  // Gated on privyAuthed → logout (which calls privyLogout first) is never fought.
  const lastExternal = useRef<string | null>(null);
  const reconnectBudget = useRef(0);
  const [stuck, setStuck] = useState(false);

  // Remember the connected external wallet; a healthy connection refills the budget.
  useEffect(() => {
    if (connected && wallet && wallet.adapter.name !== EMBEDDED_WALLET) {
      lastExternal.current = wallet.adapter.name;
      reconnectBudget.current = 2;
      setStuck(false);
    }
  }, [connected, wallet]);

  // #1 — on logout, clear the session-scoped reconnect state. Otherwise a later login
  // (even to a different wallet or to email/embedded) could re-select the stale external
  // wallet, because privyAuthed flips true again while the new wallet isn't connected yet.
  useEffect(() => {
    if (!privyAuthed) { lastExternal.current = null; reconnectBudget.current = 0; setStuck(false); }
  }, [privyAuthed]);

  // Reconnect on a spontaneous mid-session drop. If the budget is exhausted, surface a
  // recovery banner (#3) instead of dying silently with an empty chip.
  useEffect(() => {
    if (!ready || !privyAuthed) return;
    if (wallet || connected) { setStuck(false); return; }     // reconnected → clear
    const name = lastExternal.current;
    if (!name) return;                                         // never had an external wallet
    if (reconnectBudget.current <= 0) { setStuck(true); return; } // give up → tell the user
    const target = wallets.find((w) => w.adapter.name === name);
    if (!target) return;
    reconnectBudget.current -= 1;
    select(target.adapter.name);
  }, [ready, privyAuthed, wallet, connected, wallets, select]);

  // #3 — manual recovery from the stuck banner: refill budget + re-attempt once.
  const retryConnect = () => {
    const name = lastExternal.current;
    reconnectBudget.current = 2;
    setStuck(false);
    const target = name ? wallets.find((w) => w.adapter.name === name) : undefined;
    if (target) { reconnectBudget.current -= 1; select(target.adapter.name); }
  };

  if (stuck) {
    return (
      <div
        style={{
          position: "fixed", left: "50%", bottom: 20, transform: "translateX(-50%)", zIndex: 9999,
          display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderRadius: 12,
          background: "rgba(20,20,24,0.95)", border: "1px solid rgba(255,255,255,0.12)",
          color: "rgba(255,255,255,0.85)", fontSize: 13, boxShadow: "0 8px 30px rgba(0,0,0,0.4)",
        }}
      >
        <span>Wallet disconnected — Connection lost.</span>
        <button
          onClick={retryConnect}
          style={{
            padding: "5px 10px", borderRadius: 8, background: "#d2ff3a", color: "#0b0b0b",
            border: "none", fontWeight: 600, fontSize: 12, cursor: "pointer",
          }}
        >
          Reconnect
        </button>
      </div>
    );
  }
  return null;
}
