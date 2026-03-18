"use client";

import Link from "next/link";
import { formatShares, shortenAddress } from "@/lib/format";

interface Holder {
  wallet: string;
  balanceRaw: string;
  label: string | null;
}

interface HoldersListProps {
  holdersData: { holders?: Holder[]; totalHolders?: number } | null;
  holdersLoading: boolean;
}

const TOTAL_SUPPLY = 1_000_000_000;

export default function HoldersList({
  holdersData,
  holdersLoading,
}: HoldersListProps) {
  return (
    <div className="rounded-2xl overflow-hidden flex flex-col h-full" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.15)" }}>
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06] flex-shrink-0">
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block", flexShrink: 0 }} />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Top Holders</span>
        {holdersData?.totalHolders != null && holdersData.totalHolders > 0 && (
          <span className="ml-auto text-[10px] text-violet-400/50 font-mono">{holdersData.totalHolders} total</span>
        )}
      </div>

      {holdersLoading ? (
        <div className="divide-y divide-white/[0.04]">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-5 py-3">
              <div className="w-5 h-3 bg-white/5 rounded animate-pulse flex-shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-2.5 bg-white/5 rounded animate-pulse w-28" />
                <div className="h-2 bg-white/5 rounded animate-pulse w-16" />
              </div>
              <div className="h-3 bg-white/5 rounded animate-pulse w-14" />
            </div>
          ))}
        </div>
      ) : holdersData?.holders?.length ? (
        <div className="divide-y divide-white/[0.04] overflow-y-auto max-h-[350px] [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
          {holdersData.holders.map((h, i) => {
            const balanceShares = Number(h.balanceRaw);
            const percentage = ((balanceShares / TOTAL_SUPPLY) * 100).toFixed(2);
            const rankColor =
              i === 0 ? "#fbbf24" :
              i === 1 ? "#d1d5db" :
              i === 2 ? "#fb923c" :
              "rgba(255,255,255,0.25)";

            return (
              <div
                key={h.wallet}
                className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.02] transition-colors"
              >
                {/* Rank */}
                <div className="w-5 text-center flex-shrink-0 text-[11px] font-black" style={{ color: rankColor }}>
                  #{i + 1}
                </div>

                {/* Wallet + label */}
                <div className="flex-1 min-w-0">
                  <Link href={`/user/${h.wallet}`} className="font-mono text-sm text-white/80 truncate hover:text-neon-cyan transition-colors" title={h.wallet}>
                    {shortenAddress(h.wallet)}
                  </Link>
                  {h.label && (
                    <div className="text-[10px] font-bold uppercase tracking-wider mt-0.5" style={{ color: "#00f2ff", opacity: 0.7 }}>
                      {h.label}
                    </div>
                  )}
                </div>

                {/* Balance + % */}
                <div className="text-right flex-shrink-0">
                  <div className="text-sm font-bold font-mono text-white/90">{formatShares(balanceShares)}</div>
                  <div className="text-[10px] font-mono text-white/30">{percentage}%</div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center min-h-[180px] px-6">
          <p className="text-white/25 text-sm text-center">No holders yet — appears after first trades.</p>
        </div>
      )}
    </div>
  );
}
