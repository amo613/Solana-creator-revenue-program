"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getSimilarCreators } from "@/lib/api";
import { CreatorSummary } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";
import { formatNumber } from "@/lib/format";

interface Props {
  handle: string;
}

export default function SimilarCreators({ handle }: Props) {
  const [creators, setCreators] = useState<CreatorSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!handle) return;
    setLoading(true);
    getSimilarCreators(handle)
      .then((res) => setCreators(res.similar ?? []))
      .catch(() => setCreators([]))
      .finally(() => setLoading(false));
  }, [handle]);

  if (loading) {
    return (
      <div className="mt-6">
        <h3 className="text-lg font-bold text-white mb-4">Similar Creators</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="glass-panel rounded-xl p-4 animate-pulse">
              <div className="w-10 h-10 rounded-full bg-white/10 mb-3" />
              <div className="h-3 bg-white/10 rounded w-3/4 mb-2" />
              <div className="h-2.5 bg-white/5 rounded w-1/2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (creators.length === 0) return null;

  return (
    <div className="mt-6">
      <div className="flex items-center gap-3 mb-4">
        <h3 className="text-lg font-bold text-white">Similar Creators</h3>
        <span className="text-white/30 text-xs">You might also like</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {creators.map((creator) => {
          const safeHandle = (creator.handle ?? "").trim();
          const metric = (creator as any).metrics?.[0];
          return (
            <Link
              key={creator.id}
              href={`/creators/${encodeURIComponent(safeHandle)}`}
              className="glass-panel rounded-xl p-4 hover:bg-white/8 border border-white/5 hover:border-neon-purple/20 transition-all group relative overflow-hidden"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-neon-purple/0 group-hover:from-neon-purple/5 to-transparent transition-all pointer-events-none" />
              <div className="relative z-10">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-neon-blue via-neon-purple to-accent-cyan flex items-center justify-center text-sm font-bold mb-3 shadow-glow-purple group-hover:shadow-[0_0_15px_rgba(139,92,246,0.4)] transition-shadow">
                  {safeHandle[0]?.toUpperCase() || "?"}
                </div>

                <div className="flex items-start justify-between gap-1 mb-1">
                  <p className="text-white text-sm font-semibold leading-tight truncate">
                    {creator.displayName}
                  </p>
                  {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                    <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                  )}
                </div>
                <p className="text-white/35 text-xs mb-2 truncate">@{safeHandle}</p>

                <StatusBadge status={creator.status} />

                {metric && (
                  <div className="mt-2 pt-2 border-t border-white/5 flex items-center justify-between">
                    <span className="text-white/40 text-[10px]">{formatNumber(metric.subscribers)} subs</span>
                    <span className="text-accent-cyan text-[10px] font-mono">{(metric.engagementRate * 100).toFixed(1)}%</span>
                  </div>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
