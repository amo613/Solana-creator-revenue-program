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
    <div className="glass-panel p-6 rounded-2xl flex flex-col h-full">
      <h2 className="font-bold text-xl mb-4 text-white">Recent Transactions</h2>
      {historyLoading ? (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/40 text-sm animate-pulse">Loading trades…</p>
        </div>
      ) : (historyData?.trades?.length ?? 0) > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm whitespace-nowrap">
            <thead>
              <tr className="text-white/40 border-b border-white/10 text-xs uppercase tracking-wider">
                <th className="pb-3 font-medium">Time</th>
                <th className="pb-3 font-medium">Type</th>
                <th className="pb-3 text-right font-medium">Price (SOL)</th>
                <th className="pb-3 text-right font-medium">Shares</th>
                <th className="pb-3 text-right font-medium">Total SOL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 font-mono">
              {(historyData?.trades ?? [])
                .slice()
                .sort(
                  (a, b) =>
                    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
                )
                .slice(0, 30)
                .map((t, i) => {
                  const isBuy = t.isBuy;
                  const solAmount = Number(t.solAmount) / LAMPORTS_PER_SOL;
                  const pricePerTokenSol = Number(t.pricePerToken) / LAMPORTS_PER_SOL;
                  const ts = new Date(t.timestamp);
                  const rowKey = t.txSignature ?? `tx-${t.timestamp}-${i}`;

                  // Text colors
                  const rowColor = isBuy ? "text-[#00c853]" : "text-red-500";

                  return (
                    <tr key={rowKey} className="hover:bg-white/5 transition-colors group">
                      <td className="py-2.5 text-white/50 text-xs">
                        {ts.toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit"
                        })}
                      </td>
                      <td className={`py-2.5 font-bold text-xs ${rowColor}`}>
                        {isBuy ? "BUY" : "SELL"}
                      </td>
                      <td className={`py-2.5 text-right ${rowColor}`}>
                        {pricePerTokenSol < 0.00000001 ? "< 0.00000001" : pricePerTokenSol.toFixed(8)}
                      </td>
                      <td className="py-2.5 text-right text-white/90">
                        {formatShares(Number(t.tokenAmount))}
                      </td>
                      <td className="py-2.5 text-right text-white/70">
                        {solAmount.toFixed(4)}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center min-h-[200px]">
          <p className="text-white/40 text-sm text-center">
            No trades recorded yet.
          </p>
        </div>
      )}
    </div>
  );
}
