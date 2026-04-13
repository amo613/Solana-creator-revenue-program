"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useCreators, useWatchlist, useAuth } from "@/lib/hooks";
import { formatNumber, formatSOL } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";
import * as api from "@/lib/api";

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "market_cap", label: "Market Cap" },
  { id: "volume", label: "7d Volume" },
] as const;

type SortId = typeof SORT_OPTIONS[number]["id"];

const CATEGORIES = [
  "Gaming", "Finance", "Lifestyle", "Fitness", "Music", "Education",
  "Tech", "Entertainment", "Beauty", "Food", "Travel", "Comedy",
  "News", "Science", "Art", "Other",
] as const;

// Deterministic sparkline path from a seed string
function miniSparkline(seed: string, w = 60, h = 24): string {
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
  const [category, setCategory] = useState<string | null>(null);
  const { data, loading, error } = useCreators(page, sort, category ?? undefined);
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

  function handleCategory(cat: string | null) {
    setCategory(cat);
    setPage(1);
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header — matches IPO page style with vertical accent bar */}
      <div className="mb-10">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-2">
          <div className="flex items-center gap-3">
            <div
              className="w-1 h-7 rounded-full"
              style={{
                background: "linear-gradient(180deg, #00f2ff, #8B5CF6)",
                boxShadow: "0 0 12px rgba(0,242,255,0.5)",
              }}
            />
            <h1 className="text-3xl font-black tracking-tight logo-shimmer">All Creators</h1>
          </div>

          {/* Sort controls */}
          <div
            className="flex items-center gap-1 p-1 rounded-xl"
            style={{ background: "rgba(18,20,30,0.8)", border: "1px solid rgba(255,255,255,0.08)" }}
          >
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
        <p className="text-white/35 text-sm ml-4">Discover and invest in content creators</p>
      </div>

      {/* Category filter pills */}
      <div className="flex items-center gap-2 mb-6 overflow-x-auto no-scrollbar">
        <button
          onClick={() => handleCategory(null)}
          className={`flex-shrink-0 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
            category === null
              ? "text-neon-cyan"
              : "text-white/40 hover:text-white/70 hover:bg-white/5"
          }`}
          style={category === null ? {
            background: "rgba(0,242,255,0.08)",
            border: "1px solid rgba(0,242,255,0.25)",
            boxShadow: "0 0 10px rgba(0,242,255,0.1)",
          } : { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
        >
          All
        </button>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => handleCategory(cat)}
            className={`flex-shrink-0 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
              category === cat
                ? "text-neon-cyan"
                : "text-white/40 hover:text-white/70 hover:bg-white/5"
            }`}
            style={category === cat ? {
              background: "rgba(0,242,255,0.08)",
              border: "1px solid rgba(0,242,255,0.25)",
              boxShadow: "0 0 10px rgba(0,242,255,0.1)",
            } : { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
          >
            {cat}
          </button>
        ))}
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className="rounded-2xl animate-pulse h-64"
              style={{ background: "rgba(8,8,20,0.92)", border: "1px solid rgba(139,92,246,0.08)" }}
            />
          ))}
        </div>
      )}

      {error && (
        <div
          className="rounded-2xl text-center py-12"
          style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.2)" }}
        >
          <p className="text-red-400">Failed to load creators: {error}</p>
        </div>
      )}

      {data && data.creators.length === 0 && (
        <div
          className="rounded-2xl text-center py-20"
          style={{ background: "rgba(8,8,20,0.92)", border: "1px solid rgba(255,255,255,0.06)" }}
        >
          <p className="text-white/40 text-lg mb-4">No creators listed yet</p>
          <Link
            href="/creator-onboarding/step-1"
            className="text-sm font-bold px-6 py-2.5 rounded-xl"
            style={{
              background: "linear-gradient(135deg, #00f2ff, #8B5CF6)",
              color: "#000",
              boxShadow: "0 0 16px rgba(0,242,255,0.3)",
            }}
          >
            Be the first to list
          </Link>
        </div>
      )}

      {data && data.creators.length > 0 && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {data.creators.map((creator) => {
              const safeHandle = (creator.handle ?? "").trim();
              const displayHandle = safeHandle || "unknown";
              const rank = creator.rank as number | undefined;
              const { path: sparkPath, isPositive } = sparklineMap.get(safeHandle) ?? { path: "", isPositive: true };
              const isWatched = watchedHandles.has(safeHandle);
              // Sum subscribers across all platforms (deduplicated), use first for other stats
              const metric = creator.metrics?.[0];
              const totalSubscribers = (() => {
                if (!creator.metrics?.length) return null;
                const seen = new Set<string>();
                let sum = 0;
                for (const m of creator.metrics) {
                  if (m.platform && !seen.has(m.platform)) {
                    seen.add(m.platform);
                    sum += Number(m.subscribers ?? 0);
                  }
                }
                return sum > 0 ? sum : null;
              })();
              const canTrade = safeHandle && (creator.status === "IPO_ACTIVE" || creator.status === "LISTED");

              const rankColors: Record<number, { text: string; glow: string }> = {
                1: { text: "#fbbf24", glow: "rgba(251,191,36,0.6)" },
                2: { text: "#d1d5db", glow: "rgba(209,213,219,0.5)" },
                3: { text: "#fb923c", glow: "rgba(251,146,60,0.5)" },
              };
              const rankStyle = rank != null && rank <= 3 ? rankColors[rank] : null;

              const CardContent = (
                <div
                  className="rounded-2xl overflow-hidden group transition-all duration-200"
                  style={{ background: "rgba(8,8,20,0.92)", border: "1px solid rgba(139,92,246,0.1)" }}
                  onMouseEnter={(e) => { const el = e.currentTarget as HTMLDivElement; el.style.border = "1px solid rgba(0,242,255,0.25)"; el.style.boxShadow = "0 0 0 1px rgba(0,242,255,0.08), 0 4px 24px rgba(0,242,255,0.07)"; }}
                  onMouseLeave={(e) => { const el = e.currentTarget as HTMLDivElement; el.style.border = "1px solid rgba(139,92,246,0.1)"; el.style.boxShadow = "none"; }}
                >

                  {/* Cyan/purple top accent line — mirrors IPO green top line */}
                  <div
                    className="h-[2px] w-full"
                    style={{ background: "linear-gradient(90deg, #00f2ff, #8B5CF6, transparent)" }}
                  />

                  <div className="p-5">
                    {/* Creator row: avatar + name + status + watchlist */}
                    <div className="flex items-center gap-4 mb-5 relative">
                      {/* Avatar with gradient ring */}
                      <div className="relative flex-shrink-0">
                        <div
                          className="w-14 h-14 rounded-full p-[2px]"
                          style={{
                            background: "linear-gradient(135deg, #00f2ff, #8B5CF6)",
                            boxShadow: "0 0 20px rgba(0,242,255,0.25)",
                          }}
                        >
                          <div className="w-full h-full rounded-full bg-[#0a0a14] flex items-center justify-center text-xl font-black text-white">
                            {creator.avatarUrl ? (
                              <Image
                                src={creator.avatarUrl}
                                alt={creator.displayName}
                                width={56} height={56}
                                className="w-full h-full rounded-full object-cover"
                                unoptimized
                              />
                            ) : (
                              displayHandle[0]?.toUpperCase() || "?"
                            )}
                          </div>
                        </div>
                        {/* Rank badge */}
                        {rank != null && sort !== "newest" && rankStyle && (
                          <div
                            className="absolute -top-1.5 -left-1.5 text-[9px] font-black leading-none w-5 h-5 rounded-full flex items-center justify-center"
                            style={{
                              color: rankStyle.text,
                              background: "rgba(10,10,15,0.95)",
                              border: `1px solid ${rankStyle.text}`,
                              boxShadow: `0 0 8px ${rankStyle.glow}`,
                            }}
                          >
                            #{rank}
                          </div>
                        )}
                        {rank != null && sort !== "newest" && !rankStyle && (
                          <div className="absolute -top-1.5 -left-1.5 text-[9px] font-black text-white/20 leading-none">
                            #{rank}
                          </div>
                        )}
                      </div>

                      {/* Name + handle */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <h3 className="font-bold text-base text-white truncate group-hover:text-cyan-300 transition-colors">
                            {creator.displayName}
                          </h3>
                          {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                            <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                          )}
                        </div>
                        <p className="text-white/35 text-xs font-mono">@{displayHandle}</p>
                      </div>

                      {/* Right side: status + watchlist */}
                      <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                        <StatusBadge status={creator.status} />
                        {authenticated && safeHandle && (
                          <button
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(safeHandle); }}
                            title={isWatched ? "Remove from watchlist" : "Add to watchlist"}
                            className="transition-all"
                            style={isWatched
                              ? { color: "#fbbf24", filter: "drop-shadow(0 0 4px rgba(251,191,36,0.7))" }
                              : { color: "rgba(255,255,255,0.15)" }
                            }
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill={isWatched ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Stats grid — dark chips, same as IPO */}
                    <div className="grid grid-cols-3 gap-2.5 mb-5">
                      {[
                        {
                          label: "Subscribers",
                          value: totalSubscribers !== null ? formatNumber(totalSubscribers) : "—",
                          color: "#00f2ff",
                        },
                        {
                          label: "Avg Views",
                          value: metric ? formatNumber(metric.avgViews) : "—",
                          color: "#8B5CF6",
                        },
                        {
                          label: "Engagement",
                          value: metric ? `${(metric.engagementRate * 100).toFixed(1)}%` : "—",
                          color: "#00ff88",
                        },
                      ].map(({ label, value, color }) => (
                        <div
                          key={label}
                          className="rounded-xl px-3 py-2.5 text-center"
                          style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                        >
                          <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: `${color}70` }}>
                            {label}
                          </div>
                          <div className="text-sm font-mono font-black tabular-nums" style={{ color }}>{value}</div>
                        </div>
                      ))}
                    </div>

                    {/* Sparkline row */}
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5">
                        {creator.offeredPct != null && (
                          <span
                            className="text-[10px] font-mono px-2 py-0.5 rounded"
                            style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.35)" }}
                          >
                            {creator.offeredPct}% float
                          </span>
                        )}
                        {sort === "volume" && creator.volume7dLamports != null && (
                          <span className="text-[10px] font-mono" style={{ color: "#00f2ff" }}>
                            {(Number(creator.volume7dLamports) / 1e9).toFixed(2)} SOL vol
                          </span>
                        )}
                      </div>
                      <svg width="60" height="24" className="overflow-visible opacity-70">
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
                    </div>
                  </div>

                  {/* CTA footer — mirrors IPO card footer */}
                  {canTrade ? (
                    <div
                      className="px-5 py-3 flex items-center justify-between"
                      style={{
                        background: "rgba(0,242,255,0.04)",
                        borderTop: "1px solid rgba(0,242,255,0.08)",
                      }}
                    >
                      {creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports != null ? (
                        <span className="text-[10px] font-mono text-white/30">
                          {(Number(creator.ipoPricePerShareLamports) / 1e9).toFixed(6)} SOL / share
                        </span>
                      ) : (
                        <span className="text-xs text-white/25">Click to view</span>
                      )}
                      <div
                        className="text-xs font-black px-4 py-1.5 rounded-lg text-black"
                        style={{
                          background: "linear-gradient(135deg, #00f2ff, #8B5CF6)",
                          boxShadow: "0 0 12px rgba(0,242,255,0.3)",
                        }}
                      >
                        {creator.status === "IPO_ACTIVE" ? "JOIN IPO →" : "TRADE →"}
                      </div>
                    </div>
                  ) : (
                    <div
                      className="px-5 py-3"
                      style={{ borderTop: "1px solid rgba(255,255,255,0.04)", background: "rgba(255,255,255,0.01)" }}
                    >
                      <span className="text-[10px] text-white/20 uppercase tracking-widest font-bold">
                        {creator.status === "VERIFIED_READY_FOR_IPO" ? "Coming Soon" : creator.status?.replace(/_/g, " ") ?? "—"}
                      </span>
                    </div>
                  )}
                </div>
              );

              if (!safeHandle) {
                return <div key={creator.id} className="opacity-60 cursor-default">{CardContent}</div>;
              }

              return (
                <Link
                  key={creator.id}
                  href={`/creators/${encodeURIComponent(safeHandle)}`}
                  className="block"
                >
                  {CardContent}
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
