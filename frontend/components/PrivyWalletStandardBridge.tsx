"use client";

// Registers Privy's embedded Solana wallet as a Wallet-Standard wallet so the
// surrounding @solana/wallet-adapter-react's useWallet() discovers it alongside
// Phantom etc. Once registered + connected, ALL existing signing code paths
// (frontend/lib/solana/*) work unchanged ("Variante B").
//
// RELOAD RECONNECT (the hard part): on a fresh login Privy actively *connects* the
// embedded wallet, so it has an account and wallet-adapter reflects it. On a page
// reload Privy restores the SESSION (authenticated=true) but does NOT auto-connect
// the embedded wallet — it has no account, so wallet-adapter shows "not connected".
// Per Privy's docs (recipes/solana/standard-wallets) we must wait for `ready` and
// then call the wallet's `standard:connect` feature. Calling it before `ready`/before
// the wallet exists throws WalletAccountError — which is exactly what broke earlier.
//
// So: once `ready`, if we're authenticated and the embedded wallet has no account
// (the reload case), connect it once. On fresh login it already has an account →
// skipped → no interference with the working path.

import { useEffect, useRef } from "react";
import { useStandardWallets } from "@privy-io/react-auth/solana";
import { usePrivy } from "@privy-io/react-auth";

type StdWallet = {
  name?: string;
  accounts?: unknown[];
  features?: Record<string, unknown> & {
    "standard:connect"?: { connect: () => Promise<unknown> };
  };
};

// wallet-adapter persists the last-selected wallet under localStorage "walletName".
// We only run the embedded reconnect for an embedded/email session (see #5 below).
function lastSelectedWalletName(): string | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem("walletName") : null;
    return raw ? (JSON.parse(raw) as string) : null;
  } catch {
    return null;
  }
}

export function PrivyWalletStandardBridge() {
  const { ready, wallets } = useStandardWallets();
  const { authenticated } = usePrivy();
  const reconnectTried = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!ready || !wallets || wallets.length === 0) return; // wait for Privy to be ready

    const privy = (wallets as unknown as StdWallet[]).find(
      (w) => w?.name === "Privy" && !!w.features && "privy:" in w.features
    );
    if (!privy) return;

    // Register into wallet-adapter (idempotent — re-dispatching is a no-op for the app).
    try {
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", {
          detail: ({ register }: { register: (w: unknown) => void }) => register(privy),
        })
      );
    } catch (err) {
      console.warn("[PrivyWalletStandardBridge] register failed", err);
    }

    // Reload reconnect: authenticated but the embedded wallet has no account yet →
    // connect it at the Privy/standard level so wallet-adapter can use it. Once per
    // session (ref-guarded — no loop). Skipped on fresh login (already has an account).
    // #5 — only reconnect the EMBEDDED wallet for an embedded/email session. In an
    // external-wallet session (walletName = "Solflare" etc.) connecting the account-less
    // embedded wallet just throws WalletAccountError (console noise) + risks adapter churn.
    const last = lastSelectedWalletName();
    const embeddedSession = !last || last === "Privy";
    if (
      embeddedSession &&
      authenticated &&
      !reconnectTried.current &&
      (!privy.accounts || privy.accounts.length === 0) &&
      privy.features?.["standard:connect"]?.connect
    ) {
      reconnectTried.current = true;
      privy.features["standard:connect"].connect().catch((e: unknown) => {
        console.warn("[PrivyWalletStandardBridge] standard:connect failed", e);
      });
    }
  }, [ready, wallets, authenticated]);

  // Allow a fresh reconnect attempt after a logout/login cycle.
  useEffect(() => {
    if (!authenticated) reconnectTried.current = false;
  }, [authenticated]);

  return null;
}
