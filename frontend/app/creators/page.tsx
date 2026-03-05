"use client";

import { useState } from "react";
import Link from "next/link";
import { useCreators } from "@/lib/hooks";
import { formatNumber } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";
import * as api from "@/lib/api";

export default function CreatorsPage() {
  const [page, setPage] = useState(1);
  const { data, loading, error } = useCreators(page);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold">All Creators</h1>
          <p className="text-white/50 mt-1">
            Discover and invest in content creators
          </p>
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
            {data.creators.map((creator: api.CreatorSummary) => {
              const safeHandle = (creator.handle ?? "").trim();
              const displayHandle = safeHandle || "unknown";
              const CardInner = (
                <div>
                  <div className="flex items-center gap-4 mb-4">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-lg font-bold">
                      {displayHandle[0]?.toUpperCase() || "?"}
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
                    {creator.offeredPct != null && (
                      <span className="text-white/40 text-sm">
                        {creator.offeredPct}% offered
                      </span>
                    )}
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
