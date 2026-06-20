"use client";

import { formatNumber } from "@/lib/format";
import type { Creator } from "@/lib/api";

interface CreatorInsightsCardProps {
  creator: Creator;
}

type MetricRow = {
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
};

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div
      className="flex items-center justify-between py-[9px]"
      style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}
    >
      <span className="font-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: "var(--ink-3)" }}>
        {label}
      </span>
      <span className="font-mono tabular text-[13px] font-medium" style={{ color: "var(--ink-0)" }}>
        {value}
      </span>
    </div>
  );
}

function PlatformSection({ title, badge, color, rows }: { title: string; badge?: string; color: string; rows: { label: string; value: string | number }[] }) {
  return (
    <div className="panel overflow-hidden mb-4">
      <div className="flex items-center justify-between" style={{ padding: "12px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: color }} />
          <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>/ {title}</span>
        </div>
        {badge && (
          <span className="font-mono text-[10px] uppercase tracking-[0.04em] px-2 py-0.5 rounded" style={{ background: "rgba(61,220,151,0.08)", border: "1px solid rgba(61,220,151,0.2)", color: "var(--up)" }}>
            {badge}
          </span>
        )}
      </div>
      <div style={{ padding: "0 18px 4px" }}>
        {rows.map((r) => <StatRow key={r.label} label={r.label} value={r.value} />)}
      </div>
    </div>
  );
}

export default function CreatorInsightsCard({ creator }: CreatorInsightsCardProps) {
  const metrics = creator.metrics as MetricRow[] | undefined;

  const latestByPlatform = metrics?.reduce((acc, m) => {
    if (m.platform && !acc.has(m.platform)) acc.set(m.platform, m);
    return acc;
  }, new Map<string, MetricRow>());
  const deduped = latestByPlatform ? Array.from(latestByPlatform.values()) : [];

  if (deduped.length === 0) {
    return (
      <div className="panel px-5 py-12 text-center">
        <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No social data yet</p>
      </div>
    );
  }

  return (
    <div>
      {creator.walletAddress && (
        <div className="panel overflow-hidden mb-4">
          <div style={{ padding: "12px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
            <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
              / Wallet
            </span>
          </div>
          <div style={{ padding: "12px 18px" }}>
            <a
              href={`https://explorer.solana.com/address/${creator.walletAddress}?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-[11px] break-all hover:text-white transition-colors"
              style={{ color: "var(--ink-2)" }}
            >
              {creator.walletAddress}
            </a>
          </div>
        </div>
      )}

      {deduped.filter(m => m.platform === "YOUTUBE").map((m, i) => (
        <PlatformSection
          key={`yt-${i}`}
          title="YouTube"
          badge="API Verified"
          color="#ef4444"
          rows={[
            { label: "Subscribers",     value: formatNumber(m.subscribers ?? 0) },
            { label: "Avg Views",        value: formatNumber(m.avgViews ?? 0) },
            { label: "Engagement",       value: `${((m.engagementRate ?? 0) * 100).toFixed(2)}%` },
            { label: "Est. Rev. (30d)",  value: `$${m.estimatedRevenueUsd ? (m.estimatedRevenueUsd / 3).toLocaleString(undefined, { maximumFractionDigits: 0 }) : "0"}` },
            { label: "RPM (Est.)",       value: `$${m.rpmUsd ? m.rpmUsd.toFixed(2) : "0.00"}` },
            ...(Number(m.watchTimeHours ?? 0) > 0 ? [{ label: "Watch Time (h)", value: formatNumber(m.watchTimeHours ?? 0) }] : []),
          ]}
        />
      ))}

      {deduped.filter(m => m.platform === "TWITTER").map((m, i) => (
        <PlatformSection
          key={`x-${i}`}
          title={creator.xHandle ? `X / @${creator.xHandle}` : "X / Twitter"}
          badge={m.xVerified ? "Verified" : "API Verified"}
          color="rgba(231,233,234,0.7)"
          rows={[
            { label: "Followers",        value: formatNumber(m.subscribers ?? 0) },
            { label: "Engagement",       value: `${((m.engagementRate ?? 0) * 100).toFixed(2)}%` },
            { label: "Avg Likes",        value: formatNumber(m.avgLikes ?? 0) },
            { label: "Avg Retweets",     value: formatNumber(m.xAvgRetweets ?? 0) },
            ...(Number(m.impressions ?? 0) > 0 ? [{ label: "Avg Impressions", value: formatNumber(m.impressions ?? 0) }] : []),
            ...(Number(m.xListedCount ?? 0) > 0 ? [{ label: "Listed In", value: `${formatNumber(m.xListedCount ?? 0)} lists` }] : []),
          ]}
        />
      ))}

      {deduped.filter(m => m.platform === "TIKTOK").map((m, i) => (
        <PlatformSection
          key={`tt-${i}`}
          title="TikTok"
          badge="API Verified"
          color="#FF0050"
          rows={[
            { label: "Followers",        value: formatNumber(m.subscribers ?? 0) },
            { label: "Engagement",       value: `${((m.engagementRate ?? 0) * 100).toFixed(2)}%` },
            { label: "Total Hearts",     value: formatNumber(m.tiktokTotalHearts ?? 0) },
            { label: "Total Videos",     value: formatNumber(m.tiktokVideoCount ?? 0) },
            { label: "Avg Likes/Video",  value: formatNumber(m.avgLikes ?? 0) },
            ...(Number(m.tiktokAvgPlays ?? 0) > 0 ? [{ label: "Avg Plays", value: formatNumber(m.tiktokAvgPlays ?? 0) }] : []),
          ]}
        />
      ))}

      {deduped.filter(m => m.platform === "INSTAGRAM").map((m, i) => (
        <PlatformSection
          key={`ig-${i}`}
          title={(creator as { instagramHandle?: string | null }).instagramHandle ? `Instagram / @${(creator as { instagramHandle?: string | null }).instagramHandle}` : "Instagram"}
          badge="Public Data"
          color="#E1306C"
          rows={[
            { label: "Followers",    value: formatNumber(m.subscribers ?? 0) },
            { label: "Engagement",   value: `${((m.engagementRate ?? 0) * 100).toFixed(2)}%` },
            { label: "Avg Likes",    value: formatNumber(m.avgLikes ?? 0) },
            { label: "Avg Comments", value: formatNumber(m.avgComments ?? 0) },
            ...(Number(m.avgViews ?? 0) > 0 ? [{ label: "Avg Reach", value: formatNumber(m.avgViews ?? 0) }] : []),
          ]}
        />
      ))}
    </div>
  );
}
