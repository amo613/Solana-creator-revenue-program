"use client";

import { formatShares } from "@/lib/format";

interface Trade {
  isBuy: boolean;
  tokenAmount: string | number;
  solAmount: string | number;
  pricePerToken: string | number;
  timestamp: string;
  txSignature?: string;
}

interface TradeHistoryListProps {
  historyData: { trades?: Trade[] } | null;
  historyLoading: boolean;
}

const LAMPORTS_PER_SOL = 1e9;

export default function TradeHistoryList({
  historyData,
  historyLoading,
}: TradeHistoryListProps) {
  return (
    <div className="card lg:col-span-1">
      <h2 className="font-semibold text-lg mb-4">Recent Transactions</h2>
      {historyLoading ? (
        <p className="text-white/40 text-sm">Loading trades…</p>
      ) : (historyData?.trades?.length ?? 0) > 0 ? (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {(historyData?.trades ?? [])
            .slice()
            .sort(
              (a, b) =>
                new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            )
            .slice(0, 30)
            .map((t, i) => {
              const isBuy = t.isBuy;
              const solAmount =
                typeof t.solAmount === "string"
                  ? Number(t.solAmount) / LAMPORTS_PER_SOL
                  : Number(t.solAmount) / LAMPORTS_PER_SOL;
              const pricePerTokenSol =
                typeof t.pricePerToken === "string"
                  ? Number(t.pricePerToken) / LAMPORTS_PER_SOL
                  : Number(t.pricePerToken) / LAMPORTS_PER_SOL;
              const ts = new Date(t.timestamp);
              const rowKey = t.txSignature ?? `tx-${t.timestamp}-${i}`;

              return (
                <div
                  key={rowKey}
                  className="flex items-center justify-between py-2 border-b border-white/5 last:border-0 text-sm"
                >
                  <div className="flex flex-col">
                    <span
                      className={
                        isBuy ? "text-emerald-400" : "text-red-400"
                      }
                    >
                      {isBuy ? "Buy" : "Sell"}
                    </span>
                    <span className="text-white/40 text-xs">
                      {ts.toLocaleTimeString(undefined, {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div className="text-right space-y-0.5">
                    <div className="text-xs text-white/60">
                      {formatShares(Number(t.tokenAmount) / 1e6)} shares
                    </div>
                    <div className="text-xs text-white/60">
                      {solAmount.toFixed(4)} SOL
                    </div>
                    <div className="text-[11px] text-white/40">
                      {pricePerTokenSol.toFixed(8)} SOL / share
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      ) : (
        <p className="text-white/40 text-sm">
          No trades recorded yet. As soon as on-chain trades happen and the
          Helius webhook is configured, they will appear here.
        </p>
      )}
    </div>
  );
}
