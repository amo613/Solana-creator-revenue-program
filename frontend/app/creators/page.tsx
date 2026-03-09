"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useCreators, useWatchlist, useAuth } from "@/lib/hooks";
import { formatNumber } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";
import * as api from "@/lib/api";

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "market_cap", label: "Market Cap" },
  { id: "volume", label: "7d Volume" },
] as const;

type SortId = typeof SORT_OPTIONS[number]["id"];

// Deterministic sparkline path from a seed string
function miniSparkline(seed: string, w = 80, h = 28): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const points: [number, number][] = [];
  let y = h / 2;
  for (let i = 0; i < 10; i++) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    const step = ((hash & 0xff) / 255 - 0.5) * (h * 0.6);
    y = Math.max(2, Math.min(h - 2, y + step));
    points.push([(i / 9) * w, y]);
  }
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

export default function CreatorsPage() {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortId>("newest");
  const { data, loading, error } = useCreators(page, sort);
  const { authenticated } = useAuth();
  const { watchedHandles, toggle: toggleWatch } = useWatchlist();

  const sparklineMap = useMemo(
    () => new Map((data?.creators ?? []).map((c) => {
      const seed = c.handle.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      return [c.handle, { path: miniSparkline(c.handle), isPositive: seed % 5 !== 0 }];
    })),
    [data?.creators]
  );

  function handleSort(newSort: SortId) {
    setSort(newSort);
    setPage(1);
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            <span className="logo-shimmer">All Creators</span>
          </h1>
          <p className="text-white/40 mt-1 text-sm">Discover and invest in content creators</p>
        </div>

        {/* Sort controls */}
        <div className="flex items-center gap-1 p-1 rounded-xl border border-white/8" style={{ background: "rgba(18,20,30,0.8)" }}>
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => handleSort(opt.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                sort === opt.id
                  ? "text-neon-cyan"
                  : "text-white/40 hover:text-white/70 hover:bg-white/5"
              }`}
              style={sort === opt.id ? {
                background: "rgba(0,242,255,0.08)",
                border: "1px solid rgba(0,242,255,0.25)",
                boxShadow: "0 0 12px rgba(0,242,255,0.12)",
              } : {}}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="glass-panel rounded-2xl p-6 animate-pulse border border-white/5">
              <div className="h-12 w-12 bg-white/10 rounded-full mb-4" />
              <div className="h-5 bg-white/10 rounded w-1/2 mb-2" />
              <div className="h-4 bg-white/10 rounded w-1/3" />
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="card border-red-500/30">
          <p className="text-red-400">Failed to load creators: {error}</p>
        </div>
      )}

      {data && data.creators.length === 0 && (
        <div className="card text-center py-16">
          <p className="text-white/50 text-lg mb-4">No creators listed yet</p>
          <Link href="/creator-onboarding/step-1" className="btn-primary">
            Be the first to list
          </Link>
        </div>
      )}

      {data && data.creators.length > 0 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {data.creators.map((creator) => {
              const safeHandle = (creator.handle ?? "").trim();
              const displayHandle = safeHandle || "unknown";
              const rank = (creator as any).rank as number | undefined;

              const rankColors: Record<number, { text: string; glow: string }> = {
                1: { text: "#fbbf24", glow: "rgba(251,191,36,0.6)" },
                2: { text: "#d1d5db", glow: "rgba(209,213,219,0.5)" },
                3: { text: "#fb923c", glow: "rgba(251,146,60,0.5)" },
              };
              const rankStyle = rank != null && rank <= 3 ? rankColors[rank] : null;

              const { path: sparkPath, isPositive } = sparklineMap.get(safeHandle) ?? { path: "", isPositive: true };

              const isWatched = watchedHandles.has(safeHandle);

              const CardInner = (
                <div className="relative flex flex-col h-full">
                  {/* Watchlist star (top-right absolute) */}
                  {authenticated && safeHandle && (
                    <button
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(safeHandle); }}
                      title={isWatched ? "Remove from watchlist" : "Add to watchlist"}
                      className="absolute top-0 right-0 z-10 p-1 rounded-full transition-all"
                      style={isWatched
                        ? { color: "#fbbf24", filter: "drop-shadow(0 0 4px rgba(251,191,36,0.7))" }
                        : { color: "rgba(255,255,255,0.18)" }
                      }
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill={isWatched ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </button>
                  )}
                  {/* Top row: avatar + rank + price/volume */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="relative">
                      {/* Gradient avatar ring */}
                      <div
                        className="w-13 h-13 rounded-full p-[2px]"
                        style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff, #8B5CF6)", padding: "2px" }}
                      >
                        <div className="w-12 h-12 rounded-full bg-gradient-to-br from-neon-blue via-neon-purple to-accent-cyan flex items-center justify-center text-lg font-bold">
                          {displayHandle[0]?.toUpperCase() || "?"}
                        </div>
                      </div>
                      {/* Rank badge */}
                      {rank != null && sort !== "newest" && rankStyle && (
                        <div
                          className="absolute -top-1.5 -left-1.5 text-[11px] font-black leading-none w-5 h-5 rounded-full flex items-center justify-center"
                          style={{
                            color: rankStyle.text,
                            background: "rgba(10,10,15,0.9)",
                            border: `1px solid ${rankStyle.text}`,
                            boxShadow: `0 0 8px ${rankStyle.glow}`,
                            fontSize: "9px",
                          }}
                        >
                          #{rank}
                        </div>
                      )}
                      {rank != null && sort !== "newest" && !rankStyle && (
                        <div className="absolute -top-1.5 -left-1.5 text-[9px] font-black text-white/25 leading-none">
                          #{rank}
                        </div>
                      )}
                    </div>

                    {/* Sparkline chart */}
                    <div className="flex flex-col items-end gap-1">
                      <svg width="80" height="28" className="overflow-visible">
                        <defs>
                          <linearGradient id={`spark-${creator.id}`} x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor={isPositive ? "#00ff88" : "#ef4444"} stopOpacity="0.2" />
                            <stop offset="100%" stopColor={isPositive ? "#00ff88" : "#ef4444"} stopOpacity="1" />
                          </linearGradient>
                        </defs>
                        <path
                          d={sparkPath}
                          fill="none"
                          stroke={`url(#spark-${creator.id})`}
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      {sort === "volume" && (creator as any).volume7dLamports != null && (
                        <span className="text-[10px] text-neon-cyan font-mono">
                          {(Number((creator as any).volume7dLamports) / 1e9).toFixed(2)} SOL
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Name + handle */}
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <h3 className="font-semibold text-base text-white truncate">{creator.displayName}</h3>
                    {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                      <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                    )}
                  </div>
                  <p className="text-white/35 text-xs mb-3 font-mono">@{displayHandle}</p>

                  {/* Status + offered */}
                  <div className="flex items-center justify-between mb-4">
                    <StatusBadge status={creator.status} />
                    {creator.offeredPct != null && (
                      <span className="text-white/30 text-xs">{creator.offeredPct}% offered</span>
                    )}
                  </div>

                  {/* Metrics row */}
                  {creator.metrics?.[0] && (
                    <div className="grid grid-cols-3 gap-2 text-center mb-4 pt-3 border-t border-white/5">
                      <div>
                        <div className="text-sm font-medium font-mono text-white">{formatNumber(creator.metrics[0].subscribers)}</div>
                        <div className="text-[10px] text-white/35">Subs</div>
                      </div>
                      <div>
                        <div className="text-sm font-medium font-mono text-white">{formatNumber(creator.metrics[0].avgViews)}</div>
                        <div className="text-[10px] text-white/35">Avg Views</div>
                      </div>
                      <div>
                        <div className="text-sm font-medium font-mono text-neon-cyan">{(creator.metrics[0].engagementRate * 100).toFixed(1)}%</div>
                        <div className="text-[10px] text-white/35">Engagement</div>
                      </div>
                    </div>
                  )}

                  {/* TRADE button */}
                  {safeHandle && (creator.status === "IPO_ACTIVE" || creator.status === "LISTED") && (
                    <div className="mt-auto">
                      <div
                        className="w-full py-2.5 rounded-lg text-center text-sm font-bold text-black tracking-wide transition-all"
                        style={{
                          background: "linear-gradient(135deg, #00f2ff, #00c8d4)",
                          boxShadow: "0 0 16px rgba(0,242,255,0.35)",
                        }}
                      >
                        {creator.status === "IPO_ACTIVE" ? "JOIN IPO →" : "TRADE →"}
                      </div>
                    </div>
                  )}
                </div>
              );

              if (!safeHandle) {
                return (
                  <div key={creator.id} className="glass-panel rounded-2xl p-6 border border-white/5 opacity-60 cursor-default">
                    {CardInner}
                  </div>
                );
              }

              return (
                <Link
                  key={creator.id}
                  href={`/creators/${encodeURIComponent(safeHandle)}`}
                  className="glass-panel neon-border-card rounded-2xl p-6 flex flex-col group"
                  style={{ minHeight: "220px" }}
                >
                  {CardInner}
                </Link>
              );
            })}
          </div>

          {data.pages > 1 && (
            <div className="flex justify-center gap-2 mt-10">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="btn-secondary text-sm"
              >
                Previous
              </button>
              <span className="px-4 py-2 text-white/50">
                Page {page} of {data.pages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
                disabled={page === data.pages}
                className="btn-secondary text-sm"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
