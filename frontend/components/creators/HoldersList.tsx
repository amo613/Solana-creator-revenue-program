"use client";

import { formatShares, shortenAddress } from "@/lib/format";

const SHARES_DECIMALS = 1e6;

interface Holder {
  wallet: string;
  balanceRaw: string;
  label: string | null;
}

interface HoldersListProps {
  holdersData: { holders?: Holder[]; totalHolders?: number } | null;
  holdersLoading: boolean;
}

export default function HoldersList({
  holdersData,
  holdersLoading,
}: HoldersListProps) {
  return (
    <div className="card lg:col-span-1">
      <h2 className="font-semibold text-lg mb-4">Top Holders</h2>
      {holdersLoading ? (
        <p className="text-white/40 text-sm">Loading holders…</p>
      ) : holdersData?.holders?.length ? (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {holdersData.holders.map((h, i) => {
            const balanceShares = Number(h.balanceRaw) / SHARES_DECIMALS;
            return (
              <div
                key={h.wallet}
                className="flex items-center justify-between py-2 border-b border-white/5 last:border-0 text-sm"
              >
                <div className="flex flex-col min-w-0">
                  <span className="text-white/90 font-mono text-xs truncate" title={h.wallet}>
                    {shortenAddress(h.wallet)}
                  </span>
                  {h.label && (
                    <span className="text-white/40 text-xs">{h.label}</span>
                  )}
                </div>
                <div className="text-right shrink-0 ml-2">
                  <span className="text-white/80">{formatShares(balanceShares)}</span>
                  <span className="text-white/40 text-xs ml-1">shares</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-white/40 text-sm">
          No holders yet. After the IPO or first trades, top holders will appear here.
        </p>
      )}
    </div>
  );
}
