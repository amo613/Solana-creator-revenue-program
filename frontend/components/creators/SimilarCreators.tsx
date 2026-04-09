"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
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
        <div className="flex items-center gap-2 mb-4">
          <span
            style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }}
          />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Similar Creators</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <div
              key={i}
              className="rounded-xl p-4 animate-pulse"
              style={{ background: "rgba(8,8,20,0.92)", border: "1px solid rgba(139,92,246,0.08)" }}
            >
              <div className="w-10 h-10 rounded-full bg-white/8 mb-3" />
              <div className="h-3 bg-white/6 rounded w-3/4 mb-2" />
              <div className="h-2.5 bg-white/4 rounded w-1/2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (creators.length === 0) return null;

  return (
    <div className="mt-6">
      {/* Section header */}
      <div className="flex items-center gap-2 mb-4">
        <span
          style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block", flexShrink: 0 }}
        />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Similar Creators</span>
        <span className="ml-auto text-[10px] text-white/20">You might also like</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {creators.map((creator) => {
          const safeHandle = (creator.handle ?? "").trim();
          const metric = (creator as any).metrics?.[0];
          return (
            <Link
              key={creator.id}
              href={`/creators/${encodeURIComponent(safeHandle)}`}
              className="rounded-xl p-4 flex flex-col group transition-all"
              style={{
                background: "rgba(8,8,20,0.92)",
                border: "1px solid rgba(139,92,246,0.1)",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.border = "1px solid rgba(0,242,255,0.22)";
                (e.currentTarget as HTMLElement).style.boxShadow = "0 0 18px rgba(0,242,255,0.06)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.border = "1px solid rgba(139,92,246,0.1)";
                (e.currentTarget as HTMLElement).style.boxShadow = "none";
              }}
            >
              {/* Avatar */}
              <div
                className="w-10 h-10 rounded-full p-[2px] flex-shrink-0 mb-3"
                style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }}
              >
                <div className="w-full h-full rounded-full bg-[#0a0a14] flex items-center justify-center text-sm font-black text-white">
                  {creator.avatarUrl ? (
                    <Image
                      src={creator.avatarUrl}
                      alt={creator.displayName}
                      width={40} height={40}
                      className="w-full h-full rounded-full object-cover"
                      unoptimized
                    />
                  ) : (
                    safeHandle[0]?.toUpperCase() || "?"
                  )}
                </div>
              </div>

              {/* Name + verified */}
              <div className="flex items-start justify-between gap-1 mb-0.5">
                <p className="text-white text-sm font-semibold leading-tight truncate group-hover:text-cyan-300 transition-colors">
                  {creator.displayName}
                </p>
                {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                  <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                )}
              </div>
              <p className="text-white/30 text-[10px] mb-2 font-mono truncate">@{safeHandle}</p>

              <StatusBadge status={creator.status} />

              {metric && (
                <div className="mt-2.5 pt-2.5 border-t border-white/[0.06] flex items-center justify-between">
                  <span className="text-white/35 text-[10px] font-mono">{formatNumber(metric.subscribers)} subs</span>
                  <span className="text-[10px] font-mono font-bold" style={{ color: "#00f2ff" }}>
                    {(metric.engagementRate * 100).toFixed(1)}%
                  </span>
                </div>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
