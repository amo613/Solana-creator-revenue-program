"use client";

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
    <div className="glass-panel p-6 rounded-2xl flex flex-col h-full">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="font-bold text-xl text-white">Top Holders</h2>
        {holdersData?.totalHolders != null && holdersData.totalHolders > 0 && (
          <span className="text-xs font-semibold text-accent-cyan bg-accent-cyan/10 px-2 py-1 rounded">
            {holdersData.totalHolders} Total
          </span>
        )}
      </div>

      {holdersLoading ? (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/40 text-sm animate-pulse">Loading holders…</p>
        </div>
      ) : holdersData?.holders?.length ? (
        <div className="space-y-3 overflow-y-auto max-h-[350px] [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
          {holdersData.holders.map((h, i) => {
            const balanceShares = Number(h.balanceRaw); // Token has 0 decimals
            const percentage = ((balanceShares / TOTAL_SUPPLY) * 100).toFixed(2);

            // Highlight top 3 ranks
            const rankStyle =
              i === 0 ? "text-yellow-400 font-bold" :
                i === 1 ? "text-gray-300 font-bold" :
                  i === 2 ? "text-orange-400 font-bold" :
                    "text-white/40 text-xs";

            return (
              <div
                key={h.wallet}
                className="flex items-center justify-between py-3 px-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 transition-colors group"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-5 text-center shrink-0 ${rankStyle}`}>
                    #{i + 1}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-white font-mono text-sm truncate" title={h.wallet}>
                      {shortenAddress(h.wallet)}
                    </span>
                    {h.label && (
                      <span className="text-accent-cyan/80 text-[10px] font-semibold tracking-wider uppercase">{h.label}</span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <div className="text-white font-bold font-mono">
                    {formatShares(balanceShares)}
                  </div>
                  <div className="text-white/40 text-xs mt-0.5 font-mono">
                    {percentage}%
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/40 text-sm text-center">
            No holders yet. After the IPO or first trades, top holders will appear here.
          </p>
        </div>
      )}
    </div>
  );
}
