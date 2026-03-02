"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { formatSOL, formatNumber } from "@/lib/format";
import { useCountdown } from "@/lib/hooks";
import * as api from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";

function CountdownLabel({ date }: { date: string | null }) {
  const text = useCountdown(date);
  return <>{text}</>;
}

export default function IpoPage() {
  const [creators, setCreators] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    Promise.all([
      api.getCreators(1, 50, "IPO_ACTIVE"),
      api.getCreators(1, 50, "VERIFIED_READY_FOR_IPO"),
    ])
      .then(([activeData, upcomingData]) => {
        const combined = [
          ...(activeData.creators ?? []),
          ...(upcomingData.creators ?? []),
        ];
        setCreators(combined);
      })
      .catch((err) => {
        console.error(err);
        setError(err?.message ?? "Failed to load IPOs");
        setCreators([]);
      })
      .finally(() => setLoading(false));
  }, []);

  const active = creators.filter((c) => c.status === "IPO_ACTIVE");
  const upcoming = creators.filter(
    (c) => c.status === "VERIFIED_READY_FOR_IPO"
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-10">
        <h1 className="text-3xl font-bold">IPO Launchpad</h1>
        <p className="text-white/50 mt-1">
          Participate in creator IPOs at fixed prices before free trading begins
        </p>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="card animate-pulse h-48" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="card text-center py-16 border-red-500/30">
          <p className="text-red-400 text-lg mb-2">Could not load IPOs</p>
          <p className="text-white/50 text-sm">{error}</p>
        </div>
      )}

      {!loading && !error && active.length === 0 && upcoming.length === 0 && (
        <div className="card text-center py-16">
          <p className="text-white/50 text-lg mb-2">No active IPOs right now</p>
          <p className="text-white/30 text-sm">
            Check back soon or list yourself as a creator
          </p>
        </div>
      )}

      {active.length > 0 && (
        <div className="mb-12">
          <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
            <span className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
            Active IPOs
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {active.map((creator) => {
              const progressPct = creator.presaleProgressPct ?? 0;
              const soldLabel =
                creator.presaleProgressPct != null
                  ? `${Math.round(progressPct)}% sold`
                  : "—";
              return (
                <Link
                  key={creator.id}
                  href={`/ipo/${encodeURIComponent(creator.handle)}`}
                  className="card-hover"
                >
                  <div className="flex items-center gap-4 mb-4">
                    <div className="w-14 h-14 rounded-full bg-gradient-to-br from-green-500 to-primary-500 flex items-center justify-center text-xl font-bold">
                      {creator.handle[0]?.toUpperCase()}
                    </div>
                    <div>
                      <h3 className="font-semibold text-lg">
                        {creator.displayName}
                      </h3>
                      <p className="text-white/50 text-sm">@{creator.handle}</p>
                    </div>
                    <div className="ml-auto">
                      <StatusBadge status={creator.status} />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4 text-center text-sm">
                    <div>
                      <div className="font-semibold">
                        {creator.ipoPricePerShareLamports
                          ? formatSOL(creator.ipoPricePerShareLamports)
                          : "—"}
                      </div>
                      <div className="text-white/40">Price/Share</div>
                    </div>
                    <div>
                      <div className="font-semibold">{creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}</div>
                      <div className="text-white/40">Offered</div>
                    </div>
                    <div>
                      <div className="font-semibold">
                        <CountdownLabel date={creator.ipoEndAt} />
                      </div>
                      <div className="text-white/40">Remaining</div>
                    </div>
                  </div>

                  <div className="mt-4 bg-white/5 rounded-full h-2 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-green-500 to-primary-500 rounded-full transition-all"
                      style={{ width: `${Math.min(100, progressPct)}%` }}
                    />
                  </div>
                  <div className="text-xs text-white/30 mt-1 text-right">
                    {soldLabel}
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div>
          <h2 className="text-xl font-semibold mb-4">Upcoming IPOs</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {upcoming.map((creator) => (
              <div key={creator.id} className="card opacity-70">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500 to-accent-500 flex items-center justify-center text-lg font-bold">
                    {creator.handle[0]?.toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-semibold">{creator.displayName}</h3>
                    <p className="text-white/50 text-sm">@{creator.handle}</p>
                  </div>
                  <div className="ml-auto">
                    <StatusBadge status={creator.status} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
