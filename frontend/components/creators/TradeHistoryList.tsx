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
    .slice(0, 20);

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(0,242,255,0.12)" }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
        <span
          style={{
            width: 8, height: 8, borderRadius: "50%",
            background: "#00f2ff", boxShadow: "0 0 8px #00f2ff",
            display: "inline-block", flexShrink: 0,
          }}
        />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">
          Recent Transactions
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <span
            className="animate-pulse"
            style={{
              width: 6, height: 6, borderRadius: "50%",
              background: "#00ff88", boxShadow: "0 0 6px #00ff88",
              display: "inline-block",
            }}
          />
          <span className="text-[10px] font-bold uppercase tracking-widest text-white/20">Live</span>
        </div>
      </div>

      {historyLoading ? (
        <div className="flex items-center justify-center min-h-[200px]">
          <p className="text-white/30 text-sm animate-pulse">Loading trades…</p>
        </div>
      ) : trades.length > 0 ? (
        <div
          className="overflow-y-auto max-h-[350px] divide-y divide-white/[0.04] [&::-webkit-scrollbar]:hidden"
          style={{ scrollbarWidth: "none" }}
        >
          {trades.map((t, i) => {
            const isBuy = t.isBuy;
            const solAmount = Number(t.solAmount) / LAMPORTS_PER_SOL;
            const pricePerTokenSol = Number(t.pricePerToken) / LAMPORTS_PER_SOL;
            const ts = new Date(t.timestamp);
            const rowKey = t.txSignature ?? `tx-${t.timestamp}-${i}`;
            const accentColor = isBuy ? "#00c853" : "#ef4444";
            const accentBg = isBuy ? "rgba(0,200,83,0.025)" : "rgba(239,68,68,0.025)";

            return (
              <div
                key={rowKey}
                className="relative flex items-center gap-3 px-5 py-3 hover:bg-white/[0.025] transition-colors overflow-hidden"
                style={{ background: accentBg }}
              >
                {/* Left accent border */}
                <div
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full"
                  style={{ background: accentColor, boxShadow: `0 0 6px ${accentColor}60` }}
                />

                {/* Type badge */}
                <div
                  className="text-[10px] font-black w-10 text-center py-0.5 rounded flex-shrink-0"
                  style={{
                    color: accentColor,
                    background: isBuy ? "rgba(0,200,83,0.1)" : "rgba(239,68,68,0.1)",
                    border: `1px solid ${accentColor}28`,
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
        <div className="flex items-center justify-center min-h-[200px]">
          <p className="text-white/30 text-sm text-center">No trades recorded yet.</p>
        </div>
      )}
    </div>
  );
}
