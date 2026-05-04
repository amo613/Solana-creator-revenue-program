"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { getSimilarCreators, CreatorSummary } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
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

  if (loading || creators.length === 0) return null;

  return (
    <div className="panel overflow-hidden">
      <div
        className="flex items-center justify-between"
        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
          / Similar Creators
        </span>
        <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
          You might also like
        </span>
      </div>

      <div style={{ padding: "8px 0" }}>
        {creators.map((creator) => {
          const safeHandle = (creator.handle ?? "").trim();
          const metric = (creator as any).metrics?.[0];
          return (
            <Link
              key={creator.id}
              href={`/creators/${encodeURIComponent(safeHandle)}`}
              className="flex items-center gap-3 transition-colors"
              style={{ padding: "10px 18px" }}
              onMouseEnter={(e) => (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.03)"}
              onMouseLeave={(e) => (e.currentTarget as HTMLElement).style.background = "transparent"}
            >
              <div
                className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center font-mono font-semibold text-[14px]"
                style={{
                  background: "linear-gradient(135deg, rgba(210,255,58,0.22), rgba(210,255,58,0.44))",
                  color: "var(--lime)",
                }}
              >
                {creator.avatarUrl ? (
                  <Image
                    src={creator.avatarUrl}
                    alt={creator.displayName}
                    width={32} height={32}
                    className="w-full h-full object-cover"
                    unoptimized
                  />
                ) : (
                  safeHandle[0]?.toUpperCase() || "?"
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-medium truncate" style={{ color: "var(--ink-0)" }}>
                  {creator.displayName}
                </div>
                <div className="font-mono text-[11px] truncate" style={{ color: "var(--ink-3)" }}>
                  ${safeHandle.toUpperCase().slice(0, 8)}
                </div>
              </div>

              <div className="flex-shrink-0 flex flex-col items-end gap-0.5">
                <StatusBadge status={creator.status} />
                {metric?.subscribers && (
                  <span className="font-mono text-[10px]" style={{ color: "var(--ink-3)" }}>
                    {formatNumber(metric.subscribers)}
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
