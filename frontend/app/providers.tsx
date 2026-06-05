"use client";

import { useMemo } from "react";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { clusterApiUrl } from "@solana/web3.js";
import { PrivyProvider } from "@privy-io/react-auth";
import { toSolanaWalletConnectors } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import PriceAlertToast from "@/components/PriceAlertToast";
import { PrivyWalletStandardBridge } from "@/components/PrivyWalletStandardBridge";
import { PrivyAuthBridge } from "@/components/PrivyAuthBridge";
import { PrivyContactSync } from "@/components/PrivyContactSync";
import { CreatorProvider } from "@/contexts/CreatorContext";

const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID || "";

export function WalletProviderWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const endpoint = useMemo(
    () => process.env.NEXT_PUBLIC_SOLANA_RPC || clusterApiUrl("devnet"),
    []
  );

  // Privy needs its OWN RPC config for the embedded-wallet UIs (sign/send).
  // Reuse our existing Helius devnet URL; public mainnet endpoint is fine as a
  // fallback until we add NEXT_PUBLIC_SOLANA_RPC_MAINNET (Phase 3).
  const privyConfig: import("@privy-io/react-auth").PrivyClientConfig = useMemo(() => {
    const devnetHttp = process.env.NEXT_PUBLIC_SOLANA_RPC || clusterApiUrl("devnet");
    const mainnetHttp = process.env.NEXT_PUBLIC_SOLANA_RPC_MAINNET || "https://api.mainnet-beta.solana.com";
    return {
      loginMethods: ["email", "google", "twitter", "instagram", "wallet"],
      embeddedWallets: {
        // No Privy "Confirm transaction" modal for embedded wallets — our own UI is the
        // confirmation (web2-friendly). This also unblocks multi-signer txs (e.g. the LP
        // position-NFT mint keypair) that Privy's modal flagged as "will likely fail"
        // and disabled Approve for.
        showWalletUIs: false,
        solana: { createOnLogin: "users-without-wallets" },
      },
      externalWallets: {
        // shouldAutoConnect:false — Privy's connector defaults to auto-reconnecting
        // external wallets on page load. wallet-adapter's <WalletProvider autoConnect>
        // ALSO reconnects the persisted wallet → two connect() calls hit the same
        // extension per reload. Phantom tolerates it; Solflare invalidates its session
        // on the 2nd connect, so the account wallet-adapter cached goes stale and
        // signAndSendTransaction throws "Invalid account". Disabling Privy's auto-connect
        // leaves wallet-adapter as the single reconnection path (the pre-Privy behavior
        // that worked). Fresh login (modal connect) + embedded wallet are unaffected.
        solana: { connectors: toSolanaWalletConnectors({ shouldAutoConnect: false }) },
      },
      solana: {
        rpcs: {
          "solana:devnet": {
            rpc: createSolanaRpc(devnetHttp),
            rpcSubscriptions: createSolanaRpcSubscriptions(devnetHttp.replace(/^http/, "ws")),
          },
          "solana:mainnet": {
            rpc: createSolanaRpc(mainnetHttp),
            rpcSubscriptions: createSolanaRpcSubscriptions(mainnetHttp.replace(/^http/, "ws")),
          },
        },
      },
      appearance: {
        theme: "dark",
        accentColor: "#d2ff3a",
        // CRITICAL: Privy defaults to 'ethereum-only' — without this it tries SIWE
        // for wallet logins (Phantom shown as Ethereum wallet) and the whole flow
        // is in the wrong chain mode. We're Solana-only.
        walletChainType: "solana-only",
      },
    };
  }, []);

  // PrivyProvider wraps the existing wallet-adapter tree. Embedded wallets are
  // registered into wallet-adapter via the standard-wallet bridge below — so
  // useWallet() in existing code (frontend/lib/solana/*) sees both Phantom and
  // Privy embedded wallets without any changes.
  return (
    <PrivyProvider appId={PRIVY_APP_ID} config={privyConfig}>
      <ConnectionProvider endpoint={endpoint}>
        <WalletProvider wallets={[]} autoConnect>
          <PrivyWalletStandardBridge />
          <PrivyAuthBridge />
          <PrivyContactSync />
          <CreatorProvider>
            {children}
            <PriceAlertToast />
          </CreatorProvider>
        </WalletProvider>
      </ConnectionProvider>
    </PrivyProvider>
  );
}
