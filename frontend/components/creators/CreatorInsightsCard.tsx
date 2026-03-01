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
    <div className="card lg:col-span-1">
      <h2 className="font-semibold text-lg mb-4">Creator Insights</h2>
      {creator.walletAddress && (
        <div className="bg-white/5 rounded-lg p-3 mb-4">
          <div className="text-xs text-white/40 mb-1">Creator Wallet</div>
          <a
            href={`https://explorer.solana.com/address/${creator.walletAddress}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-mono text-sm text-primary break-all hover:underline"
          >
            {creator.walletAddress}
          </a>
        </div>
      )}
      {(metrics?.length ?? 0) > 0 ? (
        <div className="space-y-6">
          {metrics?.filter((m) => m.platform === "YOUTUBE").map((m, i) => (
            <div key={`yt-${i}`} className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-red-500 font-bold">▶ YouTube</span>
                <span className="text-xs text-white/40 border border-white/10 px-2 py-0.5 rounded">
                  Verified via API
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">Subscribers</div>
                  <div className="text-lg font-semibold">{formatNumber(m.subscribers)}</div>
                </div>
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">Est. Revenue (30d)</div>
                  <div className="text-lg font-semibold text-green-400">
                    ${m.estimatedRevenueUsd ? (m.estimatedRevenueUsd / 3).toLocaleString(undefined, { maximumFractionDigits: 0 }) : "0"}
                  </div>
                </div>
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">Avg Views (30d)</div>
                  <div className="text-lg font-semibold">{formatNumber(m.avgViews)}</div>
                </div>
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">Engagement Rate</div>
                  <div className="text-lg font-semibold">{((m.engagementRate ?? 0) * 100).toFixed(2)}%</div>
                </div>
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">RPM (Est.)</div>
                  <div className="text-lg font-semibold">${m.rpmUsd ? m.rpmUsd.toFixed(2) : "0.00"}</div>
                </div>
                <div className="bg-white/5 rounded-lg p-3">
                  <div className="text-xs text-white/40 mb-1">Watchtime (Hours)</div>
                  <div className="text-lg font-semibold">{m.watchTimeHours ? formatNumber(m.watchTimeHours) : "0"}</div>
                </div>
              </div>
            </div>
          ))}
          <div className="opacity-50 pt-4 border-t border-white/10">
            <div className="flex items-center gap-2 mb-2">
              <span className="font-bold text-pink-500">Instagram</span>
              <span className="text-xs border border-white/10 px-2 py-0.5 rounded">Coming Soon</span>
            </div>
          </div>
          <div className="opacity-50 pt-2">
            <div className="flex items-center gap-2 mb-2">
              <span className="font-bold text-cyan-400">TikTok</span>
              <span className="text-xs border border-white/10 px-2 py-0.5 rounded">Coming Soon</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="text-white/40">Social metrics will appear here once connected.</p>
          {creator.offeredPct != null && (
            <div className="text-white/60">
              Offered: <span className="text-white">{creator.offeredPct}%</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
