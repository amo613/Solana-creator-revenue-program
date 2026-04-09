"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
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
        setCreators([...(activeData.creators ?? []), ...(upcomingData.creators ?? [])]);
      })
      .catch((err) => {
        setError(err?.message ?? "Failed to load IPOs");
        setCreators([]);
      })
      .finally(() => setLoading(false));
  }, []);

  const active = creators.filter((c) => c.status === "IPO_ACTIVE");
  const upcoming = creators.filter((c) => c.status === "VERIFIED_READY_FOR_IPO");

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="mb-10">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #00ff88, #00c853)", boxShadow: "0 0 12px rgba(0,255,136,0.5)" }} />
          <h1 className="text-3xl font-black tracking-tight logo-shimmer">IPO Launchpad</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Participate in creator IPOs at fixed prices before free trading begins</p>
      </div>

      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="glass-panel rounded-2xl p-6 animate-pulse h-56 border border-white/5" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="glass-panel rounded-2xl text-center py-16 border border-red-500/20">
          <p className="text-red-400 text-lg mb-2">Could not load IPOs</p>
          <p className="text-white/40 text-sm">{error}</p>
        </div>
      )}

      {!loading && !error && active.length === 0 && upcoming.length === 0 && (
        <div className="glass-panel rounded-2xl text-center py-20 border border-white/5">
          <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
            style={{ background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.15)" }}>
            <span className="material-symbols-outlined text-3xl" style={{ fontFamily: "Material Symbols Outlined", color: "#00ff88" }}>rocket_launch</span>
          </div>
          <p className="text-white/50 text-lg mb-2">No active IPOs right now</p>
          <p className="text-white/25 text-sm">Check back soon or list yourself as a creator</p>
        </div>
      )}

      {/* Active IPOs */}
      {active.length > 0 && (
        <div className="mb-12">
          <div className="flex items-center gap-3 mb-5">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: "#00ff88", boxShadow: "0 0 6px #00ff88" }} />
              <h2 className="text-lg font-bold text-white tracking-tight">Active IPOs</h2>
            </div>
            <div className="h-px flex-1" style={{ background: "linear-gradient(90deg, rgba(0,255,136,0.2), transparent)" }} />
            <span className="text-xs font-mono text-neon-green/50">{active.length} live</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {active.map((creator) => {
              const progressPct = creator.presaleProgressPct ?? 0;
              const soldLabel = creator.presaleProgressPct != null ? `${Math.round(progressPct)}%` : "—";

              return (
                <Link
                  key={creator.id}
                  href={`/ipo/${encodeURIComponent(creator.handle)}`}
                  className="glass-panel neon-border-card rounded-2xl overflow-hidden group block"
                  style={{ "--hover-color": "rgba(0,255,136,0.25)" } as any}
                >
                  {/* Neon green top border accent */}
                  <div className="h-[2px] w-full" style={{ background: "linear-gradient(90deg, #00ff88, #00c853, transparent)" }} />

                  <div className="p-5">
                    {/* Creator row */}
                    <div className="flex items-center gap-4 mb-5">
                      <div
                        className="w-14 h-14 rounded-full p-[2px] flex-shrink-0"
                        style={{ background: "linear-gradient(135deg, #00ff88, #00c853)", boxShadow: "0 0 20px rgba(0,255,136,0.3)" }}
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
                            creator.handle[0]?.toUpperCase()
                          )}
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-lg text-white truncate">{creator.displayName}</h3>
                        <p className="text-white/40 text-sm font-mono">@{creator.handle}</p>
                      </div>
                      <StatusBadge status={creator.status} />
                    </div>

                    {/* Stats grid */}
                    <div className="grid grid-cols-3 gap-3 mb-5">
                      {[
                        {
                          label: "Price / Share",
                          value: creator.ipoPricePerShareLamports ? `${formatSOL(creator.ipoPricePerShareLamports)} SOL` : "—",
                          color: "#00f2ff",
                        },
                        {
                          label: "Float",
                          value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—",
                          color: "#8B5CF6",
                        },
                        {
                          label: "Ends In",
                          value: <CountdownLabel date={creator.ipoEndAt} />,
                          color: "#fbbf24",
                        },
                      ].map(({ label, value, color }) => (
                        <div
                          key={label}
                          className="rounded-xl px-3 py-2.5 text-center"
                          style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
                        >
                          <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: `${color}60` }}>{label}</div>
                          <div className="text-sm font-mono font-semibold text-white">{value}</div>
                        </div>
                      ))}
                    </div>

                    {/* Progress bar */}
                    <div>
                      <div className="flex items-center justify-between text-[10px] mb-1.5">
                        <span className="font-bold uppercase tracking-widest" style={{ color: "rgba(0,255,136,0.6)" }}>Sold</span>
                        <span className="font-mono text-white/40">{soldLabel} of 100%</span>
                      </div>
                      <div className="h-2 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, progressPct)}%`,
                            background: "linear-gradient(90deg, #00ff88, #00c853)",
                            boxShadow: "0 0 10px rgba(0,255,136,0.5)",
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* CTA footer */}
                  <div
                    className="px-5 py-3 flex items-center justify-between transition-all"
                    style={{ background: "rgba(0,255,136,0.04)", borderTop: "1px solid rgba(0,255,136,0.08)" }}
                  >
                    <span className="text-xs text-white/30">Click to participate</span>
                    <div
                      className="text-xs font-bold px-4 py-1.5 rounded-lg text-black transition-all"
                      style={{ background: "linear-gradient(135deg, #00ff88, #00c853)", boxShadow: "0 0 12px rgba(0,255,136,0.35)" }}
                    >
                      JOIN IPO →
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* Upcoming IPOs */}
      {upcoming.length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-5">
            <h2 className="text-lg font-bold text-white/70 tracking-tight">Upcoming IPOs</h2>
            <div className="h-px flex-1" style={{ background: "linear-gradient(90deg, rgba(139,92,246,0.15), transparent)" }} />
            <span className="text-xs font-mono text-neon-purple/40">{upcoming.length} queued</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {upcoming.map((creator) => (
              <div
                key={creator.id}
                className="glass-panel rounded-2xl p-5 flex items-center gap-4"
                style={{ border: "1px solid rgba(139,92,246,0.12)", opacity: 0.8 }}
              >
                <div
                  className="w-12 h-12 rounded-full p-[2px] flex-shrink-0"
                  style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }}
                >
                  <div className="w-full h-full rounded-full bg-[#0a0a14] flex items-center justify-center text-lg font-black text-white">
                    {creator.handle[0]?.toUpperCase()}
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-white/90 truncate">{creator.displayName}</h3>
                  <p className="text-white/35 text-sm font-mono">@{creator.handle}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusBadge status={creator.status} />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-neon-purple/40">Coming Soon</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
