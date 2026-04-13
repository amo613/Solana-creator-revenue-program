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
    avgLikes?: string | number;
    avgComments?: string | number;
    engagementRate?: number;
    estimatedRevenueUsd?: number | null;
    rpmUsd?: number | null;
    watchTimeHours?: number | null;
    impressions?: string | number | null;
    xVerified?: boolean | null;
    xListedCount?: number | null;
    xAvgRetweets?: number | null;
    tiktokVideoCount?: number | null;
    tiktokTotalHearts?: string | number | null;
    tiktokAvgPlays?: string | number | null;
    tiktokAvgShares?: number | null;
  }> | undefined;

  // Deduplicate: keep only the latest row per platform
  const latestByPlatform = metrics?.reduce((acc, m) => {
    if (m.platform && !acc.has(m.platform)) acc.set(m.platform, m);
    return acc;
  }, new Map<string, typeof metrics[number]>());
  const deduped = latestByPlatform ? Array.from(latestByPlatform.values()) : [];

  return (
    <div
      className="rounded-2xl overflow-hidden flex flex-col h-full"
      style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.18)" }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
        <span
          style={{
            width: 8, height: 8, borderRadius: "50%",
            background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6",
            display: "inline-block", flexShrink: 0,
          }}
        />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">
          Creator Insights
        </span>
      </div>

      <div className="p-5 flex flex-col flex-1">
        {creator.walletAddress && (
          <div
            className="rounded-xl p-3.5 mb-5"
            style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}
          >
            <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">
              Verified Wallet
            </div>
            <a
              href={`https://explorer.solana.com/address/${creator.walletAddress}?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[11px] text-cyan-400/70 hover:text-cyan-300 break-all transition-colors"
            >
              {creator.walletAddress}
            </a>
          </div>
        )}

        {deduped.length > 0 ? (
          <div className="space-y-5 flex-1">
            {deduped.filter((m) => m.platform === "YOUTUBE").map((m, i) => (
              <div key={`yt-${i}`} className="space-y-3">
                {/* Platform header */}
                <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.06]">
                  <div className="flex items-center gap-2">
                    <span style={{ color: "#ef4444", fontSize: "11px" }}>▶</span>
                    <span className="font-bold text-sm text-white/80">YouTube</span>
                  </div>
                  <span
                    className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded"
                    style={{
                      color: "#00ff88",
                      background: "rgba(0,255,136,0.08)",
                      border: "1px solid rgba(0,255,136,0.2)",
                    }}
                  >
                    API Verified
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* Subscribers */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Subscribers</div>
                    <div className="text-xl font-black font-mono text-white/90 tabular-nums leading-none">
                      {formatNumber(m.subscribers ?? 0)}
                    </div>
                  </div>

                  {/* Est. Revenue */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-green-500/[0.04]"
                    style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.15)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-green-400/50 mb-1.5">
                      Est. Revenue (30d)
                    </div>
                    <div className="text-xl font-black font-mono tabular-nums leading-none" style={{ color: "#00ff88" }}>
                      ${m.estimatedRevenueUsd
                        ? (m.estimatedRevenueUsd / 3).toLocaleString(undefined, { maximumFractionDigits: 0 })
                        : "0"}
                    </div>
                  </div>

                  {/* Avg Views */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Views</div>
                    <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                      {formatNumber(m.avgViews ?? 0)}
                    </div>
                  </div>

                  {/* Engagement */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-cyan-500/[0.03]"
                    style={{ background: "rgba(0,242,255,0.04)", border: "1px solid rgba(0,242,255,0.12)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/50 mb-1.5">Engagement</div>
                    <div className="text-xl font-black font-mono tabular-nums leading-none" style={{ color: "#00f2ff" }}>
                      {((m.engagementRate ?? 0) * 100).toFixed(2)}%
                    </div>
                  </div>

                  {/* RPM */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">RPM (Est.)</div>
                    <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                      ${m.rpmUsd ? m.rpmUsd.toFixed(2) : "0.00"}
                    </div>
                  </div>

                  {/* Watch Time */}
                  <div
                    className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Watch Time (h)</div>
                    <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                      {formatNumber(m.watchTimeHours ?? 0)}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {/* X / Twitter section */}
            {deduped.filter((m) => m.platform === "TWITTER").map((m, i) => (
              <div key={`x-${i}`} className="space-y-3 pt-3 border-t border-white/[0.06]">
                <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.06]">
                  <div className="flex items-center gap-2">
                    {/* X logo */}
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="rgba(231,233,234,0.8)">
                      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                    </svg>
                    <span className="font-bold text-sm text-white/80">X / Twitter</span>
                    {creator.xHandle && (
                      <span className="text-[10px] text-white/30 font-mono">@{creator.xHandle}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {m.xVerified && (
                      <span
                        className="text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded"
                        style={{ color: "#60a5fa", background: "rgba(96,165,250,0.1)", border: "1px solid rgba(96,165,250,0.2)" }}
                      >
                        Verified
                      </span>
                    )}
                    <span
                      className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded"
                      style={{ color: "#00ff88", background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.2)" }}
                    >
                      API Verified
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* Followers */}
                  <div className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Followers</div>
                    <div className="text-xl font-black font-mono text-white/90 tabular-nums leading-none">
                      {formatNumber(m.subscribers ?? 0)}
                    </div>
                  </div>

                  {/* Engagement */}
                  <div className="rounded-xl p-3.5 transition-colors hover:bg-cyan-500/[0.03]"
                    style={{ background: "rgba(0,242,255,0.04)", border: "1px solid rgba(0,242,255,0.12)" }}>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/50 mb-1.5">Engagement</div>
                    <div className="text-xl font-black font-mono tabular-nums leading-none" style={{ color: "#00f2ff" }}>
                      {((m.engagementRate ?? 0) * 100).toFixed(2)}%
                    </div>
                  </div>

                  {/* Avg Likes */}
                  <div className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Likes</div>
                    <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                      {formatNumber(m.avgLikes ?? 0)}
                    </div>
                  </div>

                  {/* Avg Retweets */}
                  <div className="rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Retweets</div>
                    <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                      {formatNumber(m.xAvgRetweets ?? 0)}
                    </div>
                  </div>

                  {/* Avg Impressions */}
                  {m.impressions != null && Number(m.impressions) > 0 && (
                    <div className="col-span-2 rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Impressions</div>
                      <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                        {formatNumber(m.impressions ?? 0)}
                      </div>
                    </div>
                  )}

                  {/* Listed Count */}
                  {(m.xListedCount ?? 0) > 0 && (
                    <div className="col-span-2 rounded-xl p-3.5 transition-colors hover:bg-white/[0.04]"
                      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Listed In</div>
                      <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                        {formatNumber(m.xListedCount ?? 0)} <span className="text-[11px] text-white/30 font-medium">lists</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {/* TikTok section — real data if connected, placeholder if not */}
            {deduped.filter((m) => m.platform === "TIKTOK").length > 0
              ? deduped.filter((m) => m.platform === "TIKTOK").map((m, i) => (
                <div key={`tt-${i}`} className="space-y-3 pt-3 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <span style={{ color: "#FF0050", fontSize: "13px" }}>♪</span>
                      <span className="font-bold text-sm text-white/80">TikTok</span>
                    </div>
                    <span
                      className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded"
                      style={{ color: "#00ff88", background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.2)" }}
                    >
                      API Verified
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {/* Followers */}
                    <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Followers</div>
                      <div className="text-xl font-black font-mono text-white/90 tabular-nums leading-none">
                        {formatNumber(m.subscribers ?? 0)}
                      </div>
                    </div>

                    {/* Engagement */}
                    <div className="rounded-xl p-3.5" style={{ background: "rgba(0,242,255,0.04)", border: "1px solid rgba(0,242,255,0.12)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/50 mb-1.5">Engagement</div>
                      <div className="text-xl font-black font-mono tabular-nums leading-none" style={{ color: "#00f2ff" }}>
                        {((m.engagementRate ?? 0) * 100).toFixed(2)}%
                      </div>
                    </div>

                    {/* Total Hearts */}
                    <div className="rounded-xl p-3.5" style={{ background: "rgba(255,0,80,0.04)", border: "1px solid rgba(255,0,80,0.12)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgba(255,0,80,0.5)" }}>Total Hearts</div>
                      <div className="text-xl font-black font-mono tabular-nums leading-none" style={{ color: "#FF0050" }}>
                        {formatNumber(m.tiktokTotalHearts ?? 0)}
                      </div>
                    </div>

                    {/* Videos */}
                    <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Total Videos</div>
                      <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                        {formatNumber(m.tiktokVideoCount ?? 0)}
                      </div>
                    </div>

                    {/* Avg Likes per video */}
                    <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Likes/Video</div>
                      <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                        {formatNumber(m.avgLikes ?? 0)}
                      </div>
                    </div>

                    {/* Avg Plays (if available) */}
                    {Number(m.tiktokAvgPlays ?? 0) > 0 && (
                      <div className="rounded-xl p-3.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                        <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Avg Plays</div>
                        <div className="text-xl font-black font-mono text-white/80 tabular-nums leading-none">
                          {formatNumber(m.tiktokAvgPlays ?? 0)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
              : (
                <div className="flex gap-3 pt-3 border-t border-white/[0.06]">
                  <div
                    className="flex-1 rounded-xl px-3 py-2.5 flex items-center justify-between"
                    style={
                      creator.tiktokOpenId
                        ? { background: "rgba(255,0,80,0.06)", border: "1px solid rgba(255,0,80,0.2)" }
                        : { background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)", opacity: 0.4 }
                    }
                  >
                    <span className="text-sm font-bold" style={{ color: "#FF0050" }}>TikTok</span>
                    {creator.tiktokOpenId ? (
                      <span className="text-[9px] font-black uppercase tracking-widest" style={{ color: "#FF0050" }}>Syncing</span>
                    ) : (
                      <span className="text-[9px] font-black uppercase tracking-widest text-white/25">Soon</span>
                    )}
                  </div>
                  <div
                    className="flex-1 rounded-xl px-3 py-2.5 flex items-center justify-between opacity-40"
                    style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
                  >
                    <span className="text-sm font-bold" style={{ color: "#ec4899" }}>Instagram</span>
                    <span className="text-[9px] font-black uppercase tracking-widest text-white/25">Soon</span>
                  </div>
                </div>
              )
            }
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center min-h-[200px] text-center space-y-3">
            <p className="text-white/30 text-sm">Social metrics will appear here once connected.</p>
            {creator.offeredPct != null && (
              <div
                className="text-sm px-4 py-2 rounded-xl"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.5)" }}
              >
                Offered: <span className="text-white font-bold">{creator.offeredPct}%</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
