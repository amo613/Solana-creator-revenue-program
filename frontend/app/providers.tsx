"use client";

import { useMemo } from "react";
import {
  ConnectionProvider,
  WalletProvider,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { clusterApiUrl } from "@solana/web3.js";
import PriceAlertToast from "@/components/PriceAlertToast";
import { CreatorProvider } from "@/contexts/CreatorContext";

import "@solana/wallet-adapter-react-ui/styles.css";

export function WalletProviderWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const endpoint = useMemo(
    () => process.env.NEXT_PUBLIC_SOLANA_RPC || clusterApiUrl("devnet"),
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>
          <CreatorProvider>
            {children}
            <PriceAlertToast />
          </CreatorProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
