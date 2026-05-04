"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { formatSOL } from "@/lib/format";
import { useCountdown } from "@/lib/hooks";
import * as api from "@/lib/api";

function CountdownLabel({ date }: { date: string | null }) {
  const text = useCountdown(date);
  return <>{text}</>;
}

function creatorColor(handle: string): string {
  const colors = [
    "#d2ff3a", "#3ddc97", "#ff7a3d", "#a78bfa", "#38bdf8",
    "#fb7185", "#34d399", "#fbbf24", "#60a5fa", "#f472b6",
  ];
  let hash = 0;
  for (let i = 0; i < handle.length; i++) hash = handle.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

function IpoCard({ creator, featured = false }: { creator: any; featured?: boolean }) {
  const color = creatorColor(creator.handle ?? "x");
  const progressPct = creator.presaleProgressPct ?? 0;
  const router = useRouter();

  // Compute raised from presaleSharesSold × price (API doesn't return presaleSolRaised directly)
  const raisedLamports =
    creator.presaleSharesSold && creator.ipoPricePerShareLamports
      ? Math.floor(Number(creator.presaleSharesSold) * Number(creator.ipoPricePerShareLamports))
      : 0;

  const avatarSize = featured ? 52 : 44;

  return (
    <div
      className="panel rounded-2xl overflow-hidden flex flex-col cursor-pointer group transition-all duration-200"
      style={{
        border: featured ? `1px solid ${color}30` : "1px solid rgba(255,255,255,0.07)",
        boxShadow: featured ? `0 0 40px ${color}10` : "none",
      }}
      onClick={() => router.push(`/ipo/${encodeURIComponent(creator.handle)}`)}
    >
      {/* Top section: gradient bg + avatar + name + stats */}
      <div
        className="flex-1 flex flex-col px-4 pt-4 pb-4"
        style={{ background: `linear-gradient(180deg, ${color}18 0%, transparent 100%)` }}
      >
        {/* Status badge */}
        <div className="flex justify-end mb-3 h-4">
          {creator.status === "IPO_ACTIVE" && (
            <div className="flex items-center gap-1.5">
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: color }} />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5" style={{ background: color }} />
              </span>
              <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color }}>Live</span>
            </div>
          )}
          {creator.status === "VERIFIED_READY_FOR_IPO" && (
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/30">Upcoming</span>
          )}
        </div>

        {/* Avatar */}
        <div
          className="rounded-full p-[2px] mb-3"
          style={{
            width: avatarSize,
            height: avatarSize,
            background: `linear-gradient(135deg, ${color}, ${color}66)`,
            boxShadow: `0 0 16px ${color}30`,
          }}
        >
          <div
            className="w-full h-full rounded-full bg-[#07080a] flex items-center justify-center font-black text-white overflow-hidden"
            style={{ fontSize: featured ? 18 : 15 }}
          >
            {creator.avatarUrl ? (
              <Image
                src={creator.avatarUrl}
                alt={creator.displayName}
                width={avatarSize}
                height={avatarSize}
                className="w-full h-full object-cover"
                unoptimized
              />
            ) : (
              (creator.handle ?? "?")[0]?.toUpperCase()
            )}
          </div>
        </div>

        <div className="mb-1">
          <h3 className="font-bold text-base text-white truncate leading-tight">{creator.displayName}</h3>
          <p className="text-[11px] font-mono" style={{ color: "var(--ink-2)" }}>@{creator.handle}</p>
        </div>

        {/* Stats grid */}
        <div className="grid grid-cols-2 gap-2 mb-3">
          {[
            {
              label: "Price",
              value: creator.ipoPricePerShareLamports ? `${formatSOL(creator.ipoPricePerShareLamports)} SOL` : "—",
            },
            {
              label: "Float",
              value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—",
            },
            {
              label: "Ends In",
              value: creator.ipoEndAt ? <CountdownLabel date={creator.ipoEndAt} /> : "TBD",
            },
            {
              label: "Raised",
              value: raisedLamports > 0 ? `${formatSOL(raisedLamports)} SOL` : "—",
            },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="rounded-lg px-2.5 py-2"
              style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}
            >
              <div className="text-[9px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "var(--ink-3)" }}>{label}</div>
              <div className="text-xs font-mono font-semibold text-white">{value}</div>
            </div>
          ))}
        </div>

        {/* Progress bar */}
        {creator.status === "IPO_ACTIVE" && (
          <div className="mb-3">
            <div className="flex items-center justify-between text-[9px] mb-1">
              <span className="font-bold uppercase tracking-widest" style={{ color: `${color}99` }}>Sold</span>
              <span className="font-mono" style={{ color: "var(--ink-2)" }}>{Math.round(progressPct)}%</span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--bg-3)" }}>
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, progressPct)}%`, background: color }}
              />
            </div>
          </div>
        )}

        <div className="mt-auto flex items-center gap-2">
          <button
            className="flex-1 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all"
            style={{
              background: creator.status === "IPO_ACTIVE" ? color : "var(--bg-3)",
              color: creator.status === "IPO_ACTIVE" ? "#07080a" : "var(--ink-1)",
              border: creator.status !== "IPO_ACTIVE" ? "1px solid var(--line-1)" : "none",
            }}
            onClick={(e) => { e.stopPropagation(); }}
          >
            {creator.status === "IPO_ACTIVE" ? "Buy Shares" : "Details"}
          </button>
        </div>
      </div>
    </div>
  );
}

const SORT_OPTIONS = ["Ending Soon", "Newest", "Most Raised"] as const;
type SortOption = typeof SORT_OPTIONS[number];

export default function IpoPage() {
  const [creators, setCreators] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortOption>("Ending Soon");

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

  const sortedActive = [...active].sort((a, b) => {
    if (sort === "Ending Soon") {
      const aEnd = a.ipoEndAt ? new Date(a.ipoEndAt).getTime() : Infinity;
      const bEnd = b.ipoEndAt ? new Date(b.ipoEndAt).getTime() : Infinity;
      return aEnd - bEnd;
    }
    if (sort === "Newest") {
      return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
    }
    if (sort === "Most Raised") {
      const aRaised = (a.presaleSharesSold ?? 0) * Number(a.ipoPricePerShareLamports ?? 0);
      const bRaised = (b.presaleSharesSold ?? 0) * Number(b.ipoPricePerShareLamports ?? 0);
      return bRaised - aRaised;
    }
    return 0;
  });

  const featured = sortedActive[0] ?? null;
  const rest = sortedActive.slice(1);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-0)" }}>
      {/* Hero header */}
      <div
        className="grid-bg border-b"
        style={{ borderColor: "var(--line-1)" }}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 relative z-10">
          <div className="flex flex-col lg:flex-row lg:items-end gap-8">
            <div className="flex-1">
              <div
                className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-4 px-2.5 py-1 rounded-full"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)" }}
              >
                / IPO Launchpad
              </div>
              <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.05] mb-3">
                Get in{" "}
                <em className="not-italic" style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>
                  first.
                </em>
              </h1>
              <p className="text-base" style={{ color: "var(--ink-2)", maxWidth: 460 }}>
                Buy creator shares at fixed IPO price before they hit the open market. Early investors win big.
              </p>
            </div>

            {/* Stats strip */}
            <div className="flex items-center gap-6 lg:gap-8">
              {[
                { label: "Active IPOs", value: loading ? "—" : active.length },
                { label: "Upcoming", value: loading ? "—" : upcoming.length },
                { label: "Total Raised", value: loading ? "—" : `${(active.reduce((s, c) => s + (c.presaleSharesSold ?? 0) * Number(c.ipoPricePerShareLamports ?? 0), 0) / 1e9).toFixed(2)} SOL` },
              ].map(({ label, value }) => (
                <div key={label} className="text-center">
                  <div className="text-2xl font-black font-mono text-white">{value}</div>
                  <div className="text-[9px] font-bold uppercase tracking-widest mt-0.5" style={{ color: "var(--ink-3)" }}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Loading */}
        {loading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="panel rounded-2xl animate-pulse h-64" />
            ))}
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div className="panel rounded-2xl text-center py-16 border-red-500/20">
            <p className="text-red-400 text-lg mb-2">Could not load IPOs</p>
            <p className="text-sm" style={{ color: "var(--ink-2)" }}>{error}</p>
          </div>
        )}

        {/* Empty */}
        {!loading && !error && active.length === 0 && upcoming.length === 0 && (
          <div className="panel rounded-2xl text-center py-20">
            <div
              className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center"
              style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.12)" }}
            >
              <span className="material-symbols-outlined text-2xl" style={{ color: "var(--lime)" }}>rocket_launch</span>
            </div>
            <p className="text-white/50 text-lg mb-2">No active IPOs right now</p>
            <p className="text-sm mb-6" style={{ color: "var(--ink-3)" }}>Check back soon or list yourself as a creator</p>
            <Link
              href="/creator-onboarding/step-1"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all"
              style={{ background: "var(--lime)", color: "#07080a" }}
            >
              List Yourself
            </Link>
          </div>
        )}

        {/* Featured Card */}
        {!loading && !error && featured && (
          <div className="mb-10">
            <div className="flex items-center gap-3 mb-5">
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--lime)" }}>Featured</span>
              <div className="h-px flex-1" style={{ background: "var(--line-1)" }} />
            </div>
            <IpoCard creator={featured} featured />
          </div>
        )}

        {/* Live Now */}
        {!loading && !error && sortedActive.length > 0 && (
          <div className="mb-12">
            <div className="flex items-center gap-4 mb-5 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: "var(--lime)" }} />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5" style={{ background: "var(--lime)" }} />
                </span>
                <h2 className="text-sm font-bold text-white tracking-tight">Live Now</h2>
                <span className="text-[10px] font-mono" style={{ color: "var(--ink-2)" }}>{active.length} active</span>
              </div>
              <div className="h-px flex-1" style={{ background: "var(--line-1)" }} />
              {/* Sort chips */}
              <div className="flex items-center gap-1.5">
                {SORT_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    onClick={() => setSort(opt)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all"
                    style={
                      sort === opt
                        ? { background: "var(--lime)", color: "#07080a" }
                        : { background: "var(--bg-2)", color: "var(--ink-2)", border: "1px solid var(--line-1)" }
                    }
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rest.map((creator) => (
                <IpoCard key={creator.id} creator={creator} />
              ))}
              {rest.length === 0 && featured && (
                <div
                  className="panel rounded-2xl flex items-center justify-center py-12 text-center col-span-full"
                >
                  <p className="text-sm" style={{ color: "var(--ink-2)" }}>Only one active IPO right now — see the featured card above.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Upcoming IPOs */}
        {!loading && !error && upcoming.length > 0 && (
          <div className="mb-12">
            <div className="flex items-center gap-3 mb-5">
              <h2 className="text-sm font-bold tracking-tight" style={{ color: "var(--ink-1)" }}>Upcoming IPOs</h2>
              <span className="text-[10px] font-mono" style={{ color: "var(--ink-2)" }}>{upcoming.length} queued</span>
              <div className="h-px flex-1" style={{ background: "var(--line-1)" }} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {upcoming.map((creator) => (
                <IpoCard key={creator.id} creator={creator} />
              ))}

              {/* Apply to list dashed card */}
              <Link
                href="/creator-onboarding/step-1"
                className="rounded-2xl flex flex-col items-center justify-center py-10 gap-3 transition-all hover:border-white/20 group"
                style={{ border: "1.5px dashed var(--line-2)", background: "transparent" }}
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center transition-all group-hover:scale-105"
                  style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}
                >
                  <span className="material-symbols-outlined text-lg" style={{ color: "var(--lime)" }}>add</span>
                </div>
                <div className="text-center">
                  <div className="text-sm font-bold text-white mb-0.5">Apply to List</div>
                  <div className="text-[11px]" style={{ color: "var(--ink-2)" }}>Become the next IPO</div>
                </div>
              </Link>
            </div>
          </div>
        )}

        {/* How it works */}
        <div
          className="panel rounded-2xl p-6 sm:p-8"
          style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
        >
          <div className="flex items-center gap-3 mb-8">
            <h2 className="text-sm font-bold text-white uppercase tracking-widest">How an IPO Works</h2>
            <div className="h-px flex-1" style={{ background: "var(--line-1)" }} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-6">
            {[
              { icon: "search", step: "01", title: "Discover", desc: "Browse verified creators with real revenue data and audience metrics." },
              { icon: "payments", step: "02", title: "Buy at IPO Price", desc: "Get shares at a fixed price before free trading begins." },
              { icon: "show_chart", step: "03", title: "Trade Freely", desc: "After IPO ends, shares trade on an AMM — price moves with demand." },
              { icon: "currency_exchange", step: "04", title: "Earn Dividends", desc: "Receive quarterly USDC payouts based on creator revenue." },
              { icon: "trending_up", step: "05", title: "Grow Together", desc: "As the creator grows, so does your investment." },
            ].map(({ icon, step, title, desc }) => (
              <div key={step} className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="text-[9px] font-black font-mono px-1.5 py-0.5 rounded"
                    style={{ background: "rgba(210,255,58,0.08)", color: "var(--lime)", border: "1px solid rgba(210,255,58,0.15)" }}
                  >
                    {step}
                  </span>
                  <span className="material-symbols-outlined text-base" style={{ color: "var(--ink-2)" }}>{icon}</span>
                </div>
                <div>
                  <div className="text-sm font-bold text-white mb-1">{title}</div>
                  <div className="text-[11px] leading-relaxed" style={{ color: "var(--ink-2)" }}>{desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
