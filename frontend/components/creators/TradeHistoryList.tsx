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
  const trades = (historyData?.trades ?? [])
    .slice()
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 30);

  return (
    <div className="glass-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-white/5">
        <div className="flex items-center gap-2">
          <div className="w-1.5 h-4 rounded-full" style={{ background: "#00f2ff", boxShadow: "0 0 8px #00f2ff" }} />
          <h2 className="font-bold text-base text-white tracking-tight">Recent Transactions</h2>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-widest text-white/20">Live</span>
      </div>

      {historyLoading ? (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/30 text-sm animate-pulse">Loading trades…</p>
        </div>
      ) : trades.length > 0 ? (
        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
          {trades.map((t, i) => {
            const isBuy = t.isBuy;
            const solAmount = Number(t.solAmount) / LAMPORTS_PER_SOL;
            const pricePerTokenSol = Number(t.pricePerToken) / LAMPORTS_PER_SOL;
            const ts = new Date(t.timestamp);
            const rowKey = t.txSignature ?? `tx-${t.timestamp}-${i}`;

            const accentColor = isBuy ? "#00c853" : "#ef4444";
            const accentBg = isBuy ? "rgba(0,200,83,0.03)" : "rgba(239,68,68,0.03)";

            return (
              <div
                key={rowKey}
                className="relative flex items-center gap-3 px-5 py-3 hover:bg-white/[0.03] transition-colors"
                style={{ background: accentBg }}
              >
                {/* Left border indicator */}
                <div
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                  style={{ background: accentColor, boxShadow: `0 0 8px ${accentColor}80` }}
                />

                {/* Type badge */}
                <div
                  className="text-[10px] font-black w-10 text-center py-0.5 rounded flex-shrink-0"
                  style={{
                    color: accentColor,
                    background: isBuy ? "rgba(0,200,83,0.12)" : "rgba(239,68,68,0.12)",
                    border: `1px solid ${accentColor}30`,
                    letterSpacing: "0.06em",
                  }}
                >
                  {isBuy ? "BUY" : "SELL"}
                </div>

                {/* Main info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-white/90 text-sm font-mono font-semibold">
                      {formatShares(Number(t.tokenAmount))}
                    </span>
                    <span className="text-white/30 text-[10px]">shares</span>
                  </div>
                  <div className="text-white/30 text-[10px] font-mono">
                    {pricePerTokenSol < 0.00000001 ? "< 0.00000001" : pricePerTokenSol.toFixed(8)} SOL/share
                  </div>
                </div>

                {/* Right: total + time */}
                <div className="text-right flex-shrink-0">
                  <div className="text-sm font-mono font-semibold" style={{ color: accentColor }}>
                    {solAmount.toFixed(4)} SOL
                  </div>
                  <div className="text-white/25 text-[10px]">
                    {ts.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/30 text-sm text-center">No trades recorded yet.</p>
        </div>
      )}
    </div>
  );
}
