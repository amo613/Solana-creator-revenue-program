"use client";

import { useState } from "react";
import Link from "next/link";
import { useCreators } from "@/lib/hooks";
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

export default function CreatorsPage() {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortId>("newest");
  const { data, loading, error } = useCreators(page, sort);

  function handleSort(newSort: SortId) {
    setSort(newSort);
    setPage(1);
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex items-center justify-between mb-8 flex-wrap gap-4">
        <div>
          <h1 className="text-3xl font-bold">All Creators</h1>
          <p className="text-white/50 mt-1">
            Discover and invest in content creators
          </p>
        </div>

        {/* Sort controls */}
        <div className="flex items-center gap-1 p-1 bg-white/5 rounded-xl border border-white/8">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              onClick={() => handleSort(opt.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                sort === opt.id
                  ? "bg-neon-purple/30 text-white border border-neon-purple/40 shadow-[0_0_12px_rgba(139,92,246,0.2)]"
                  : "text-white/40 hover:text-white/70 hover:bg-white/5"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="card animate-pulse">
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {data.creators.map((creator) => {
              const safeHandle = (creator.handle ?? "").trim();
              const displayHandle = safeHandle || "unknown";
              const rank = (creator as any).rank as number | undefined;
              const rankColor =
                rank === 1 ? "text-yellow-400" :
                rank === 2 ? "text-gray-300" :
                rank === 3 ? "text-orange-400" :
                "text-white/25";

              const CardInner = (
                <div>
                  <div className="flex items-center gap-4 mb-4">
                    <div className="relative shrink-0">
                      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-lg font-bold">
                        {displayHandle[0]?.toUpperCase() || "?"}
                      </div>
                      {rank != null && sort !== "newest" && (
                        <div className={`absolute -top-1.5 -left-1.5 text-[10px] font-black leading-none ${rankColor}`}>
                          #{rank}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold text-lg truncate">
                          {creator.displayName}
                        </h3>
                        {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                          <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                        )}
                      </div>
                      <p className="text-white/50 text-sm">@{displayHandle}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <StatusBadge status={creator.status} />
                    <div className="flex items-center gap-2">
                      {sort === "volume" && (creator as any).volume7dLamports != null && (
                        <span className="text-accent-cyan text-xs font-mono bg-accent-cyan/10 px-2 py-0.5 rounded">
                          {(Number((creator as any).volume7dLamports) / 1e9).toFixed(2)} SOL 7d
                        </span>
                      )}
                      {creator.offeredPct != null && (
                        <span className="text-white/40 text-sm">
                          {creator.offeredPct}% offered
                        </span>
                      )}
                    </div>
                  </div>
                  {creator.metrics?.[0] && (
                    <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-3 gap-2 text-center">
                      <div>
                        <div className="text-sm font-medium">
                          {formatNumber(creator.metrics[0].subscribers)}
                        </div>
                        <div className="text-xs text-white/40">Subs</div>
                      </div>
                      <div>
                        <div className="text-sm font-medium">
                          {formatNumber(creator.metrics[0].avgViews)}
                        </div>
                        <div className="text-xs text-white/40">Avg Views</div>
                      </div>
                      <div>
                        <div className="text-sm font-medium">
                          {(creator.metrics[0].engagementRate * 100).toFixed(1)}%
                        </div>
                        <div className="text-xs text-white/40">Engagement</div>
                      </div>
                    </div>
                  )}
                </div>
              );

              if (!safeHandle) {
                // No valid handle: render a non-clickable card to avoid broken links
                return (
                  <div key={creator.id} className="card-hover opacity-60 cursor-default">
                    {CardInner}
                  </div>
                );
              }

              return (
                <Link
                  key={creator.id}
                  href={`/creators/${encodeURIComponent(safeHandle)}`}
                  className="card-hover"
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
