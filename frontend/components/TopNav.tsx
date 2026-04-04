"use client";

import dynamic from "next/dynamic";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useEffect, useState } from "react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";

const WalletMultiButton = dynamic(
    () => import("@solana/wallet-adapter-react-ui").then((mod) => mod.WalletMultiButton),
    { ssr: false }
);

export default function TopNav() {
    const { connection } = useConnection();
    const { publicKey } = useWallet();
    const [balance, setBalance] = useState<number | null>(null);

    useEffect(() => {
        if (!publicKey) {
            setBalance(null);
            return;
        }
        // Fetch initial balance
        connection.getBalance(publicKey).then((lamports) => {
            setBalance(lamports / LAMPORTS_PER_SOL);
        }).catch(() => { });

        // Subscribe to balance changes
        const id = connection.onAccountChange(publicKey, (info) => {
            setBalance(info.lamports / LAMPORTS_PER_SOL);
        });
        return () => { connection.removeAccountChangeListener(id); };
    }, [publicKey, connection]);

    return (
        <div className="flex flex-col w-full z-30">
            <header className="relative z-50 glass-panel border-b border-card-border px-4 sm:px-8 h-16 flex items-center justify-end shrink-0">
                <div className="flex items-center space-x-3 pr-2">
                    <div className="flex items-center gap-3">
                        {balance !== null && (
                            <span className="text-sm font-bold text-white">
                                {balance.toFixed(2)} SOL
                            </span>
                        )}
                        <WalletMultiButton />
                    </div>
                </div>
            </header>

        </div>
    );
}
