"use client";

import { formatNumber } from "@/lib/format";
import type { Creator } from "@/lib/api";

interface CreatorInsightsCardProps {
  creator: Creator;
}

export default function CreatorInsightsCard({ creator }: CreatorInsightsCardProps) {
  const metrics = creator.metrics as Array<{
    platform?: string;
    subscribers?: string | number;
    avgViews?: string | number;
    engagementRate?: number;
    estimatedRevenueUsd?: number;
    rpmUsd?: number;
    watchTimeHours?: number;
  }> | undefined;

  return (
    <div className="glass-panel p-6 rounded-2xl flex flex-col h-full">
      <h2 className="font-bold text-xl mb-4 text-white">Creator Insights</h2>
      {creator.walletAddress && (
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-6">
          <div className="text-xs text-white/50 mb-1 font-semibold uppercase tracking-wider">Verified Wallet</div>
          <a
            href={`https://explorer.solana.com/address/${creator.walletAddress}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-[13px] text-accent-cyan break-all hover:text-white transition-colors"
          >
            {creator.walletAddress}
          </a>
        </div>
      )}
      {(metrics?.length ?? 0) > 0 ? (
        <div className="space-y-8">
          {metrics?.filter((m) => m.platform === "YOUTUBE").map((m, i) => (
            <div key={`yt-${i}`} className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="text-red-500 font-bold text-lg">▶ YouTube</span>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#00c853] bg-[#00c853]/10 border border-[#00c853]/20 px-2 py-1 rounded">
                  API Verified
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white/5 hover:bg-white/10 transition-colors border border-white/5 rounded-xl p-4">
                  <div className="text-xs text-white/50 mb-2 font-medium">Subscribers</div>
                  <div className="text-2xl font-bold font-mono text-white tracking-tight shadow-glow-white">
                    {formatNumber(m.subscribers ?? 0)}
                  </div>
                </div>

                <div className="bg-[#00c853]/5 border border-[#00c853]/20 hover:bg-[#00c853]/10 transition-colors rounded-xl p-4">
                  <div className="text-xs text-[#00c853]/70 mb-2 font-medium">Est. Revenue (30d)</div>
                  <div className="text-2xl font-bold font-mono text-[#00c853] tracking-tight shadow-[0_0_10px_rgba(0,200,83,0.3)]">
                    ${m.estimatedRevenueUsd ? (m.estimatedRevenueUsd / 3).toLocaleString(undefined, { maximumFractionDigits: 0 }) : "0"}
                  </div>
                </div>

                <div className="bg-white/5 hover:bg-white/10 transition-colors border border-white/5 rounded-xl p-4">
                  <div className="text-xs text-white/50 mb-2 font-medium">Avg Views (30d)</div>
                  <div className="text-xl font-bold font-mono text-white/90 tracking-tight">
                    {formatNumber(m.avgViews ?? 0)}
                  </div>
                </div>

                <div className="bg-white/5 hover:bg-white/10 transition-colors border border-white/5 rounded-xl p-4">
                  <div className="text-xs text-white/50 mb-2 font-medium">Engagement Rate</div>
                  <div className="text-xl font-bold font-mono text-accent-cyan tracking-tight">
                    {((m.engagementRate ?? 0) * 100).toFixed(2)}%
                  </div>
                </div>

                <div className="bg-white/5 hover:bg-white/10 transition-colors border border-white/5 rounded-xl p-4">
                  <div className="text-xs text-white/50 mb-2 font-medium">RPM (Est.)</div>
                  <div className="text-xl font-bold font-mono text-white/90 tracking-tight">
                    ${m.rpmUsd ? m.rpmUsd.toFixed(2) : "0.00"}
                  </div>
                </div>

                <div className="bg-white/5 hover:bg-white/10 transition-colors border border-white/5 rounded-xl p-4">
                  <div className="text-xs text-white/50 mb-2 font-medium">Watchtime (Hours)</div>
                  <div className="text-xl font-bold font-mono text-white/90 tracking-tight">
                    {formatNumber(m.watchTimeHours ?? 0)}
                  </div>
                </div>
              </div>
            </div>
          ))}

          <div className="flex gap-4 pt-4 border-t border-white/10">
            <div className="flex-1 bg-gradient-to-tr from-pink-500/10 to-orange-400/10 border border-white/5 rounded-xl p-3 flex items-center justify-between opacity-50 grayscale">
              <span className="font-bold text-sm text-pink-400">Instagram</span>
              <span className="text-[10px] uppercase font-bold text-white/40">Soon</span>
            </div>
            <div className="flex-1 bg-gradient-to-tr from-cyan-400/10 to-blue-500/10 border border-white/5 rounded-xl p-3 flex items-center justify-between opacity-50 grayscale">
              <span className="font-bold text-sm text-cyan-400">TikTok</span>
              <span className="text-[10px] uppercase font-bold text-white/40">Soon</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center min-h-[200px] text-center space-y-3">
          <p className="text-white/40 text-sm">Social metrics will appear here once connected.</p>
          {creator.offeredPct != null && (
            <div className="text-white/60 text-sm px-4 py-2 bg-white/5 rounded-full">
              Offered: <span className="text-white font-bold">{creator.offeredPct}%</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
