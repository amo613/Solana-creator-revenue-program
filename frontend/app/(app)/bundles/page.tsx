"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useBundles } from "@/lib/hooks";
import type { BundleSummary } from "@/lib/api";

function ChangeTag({ pct }: { pct: number }) {
  const isPos = pct >= 0;
  return (
    <span
      className="text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded-full"
      style={{
        background: isPos ? "rgba(0,200,83,0.12)" : "rgba(239,68,68,0.12)",
        color: isPos ? "#00c853" : "#ef4444",
        border: `1px solid ${isPos ? "rgba(0,200,83,0.25)" : "rgba(239,68,68,0.25)"}`,
      }}
    >
      {isPos ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}

function AvatarStack({ previews }: { previews: BundleSummary["avatarPreviews"] }) {
  return (
    <div className="flex items-center">
      {previews.map((p, i) => (
        <div
          key={p.handle}
          className="w-7 h-7 rounded-full border-2 border-[#0B0E14] overflow-hidden flex-shrink-0"
          style={{ marginLeft: i === 0 ? 0 : -8, zIndex: previews.length - i }}
        >
          {p.avatarUrl ? (
            <Image src={p.avatarUrl} alt={p.handle} width={28} height={28} className="object-cover w-full h-full" />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background: `linear-gradient(135deg, hsl(${[...p.handle].reduce((s, c) => s + c.charCodeAt(0), 0) % 360},60%,40%), hsl(${([...p.handle].reduce((s, c) => s + c.charCodeAt(0), 0) + 60) % 360},50%,30%))`,
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

const TYPE_META: Record<string, { color: string; label: string }> = {
  CATEGORY:    { color: "#8B5CF6", label: "Category" },
  PERFORMANCE: { color: "#00f2ff", label: "Performance" },
};

function BundleCard({ bundle }: { bundle: BundleSummary }) {
  const meta = TYPE_META[bundle.type] ?? TYPE_META.CATEGORY;
  const hasData = bundle.itemCount > 0;

  return (
    <Link
      href={`/bundles/${bundle.slug}`}
      className="group relative rounded-2xl p-5 flex flex-col gap-4 transition-all duration-300 overflow-hidden cursor-pointer"
      style={{
        background: "rgba(11,14,20,0.9)",
        border: "1px solid rgba(255,255,255,0.07)",
        boxShadow: "0 0 0 1px rgba(255,255,255,0.04)",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.border = `1px solid ${meta.color}33`;
        (e.currentTarget as HTMLElement).style.boxShadow = `0 0 24px ${meta.color}14, 0 0 0 1px ${meta.color}22`;
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.border = "1px solid rgba(255,255,255,0.07)";
        (e.currentTarget as HTMLElement).style.boxShadow = "0 0 0 1px rgba(255,255,255,0.04)";
      }}
    >
      {/* Ambient glow blob */}
      <div
        className="absolute -top-10 -right-10 w-32 h-32 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: `${meta.color}18` }}
      />

      {/* Header row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          {/* Type badge */}
          <div className="flex items-center gap-2 mb-1.5">
            <span
              className="text-[9px] font-bold uppercase tracking-[0.16em] px-2 py-0.5 rounded-full font-mono"
              style={{
                color: meta.color,
                background: `${meta.color}18`,
                border: `1px solid ${meta.color}30`,
              }}
            >
              {meta.label}
            </span>
          </div>
          <h3 className="text-base font-bold text-white leading-tight truncate group-hover:text-neon-cyan transition-colors">
            {bundle.name}
          </h3>
          <p className="text-[11px] text-white/35 mt-0.5 leading-relaxed line-clamp-2">
            {bundle.description}
          </p>
        </div>

        {/* 24h change */}
        <div className="flex-shrink-0 text-right">
          {hasData ? (
            <ChangeTag pct={bundle.performance24h} />
          ) : (
            <span className="text-[10px] text-white/20 font-mono">no data</span>
          )}
        </div>
      </div>

      {/* Divider */}
      <div className="h-px" style={{ background: "rgba(255,255,255,0.05)" }} />

      {/* Footer: avatars + count */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {bundle.avatarPreviews.length > 0 ? (
            <AvatarStack previews={bundle.avatarPreviews} />
          ) : (
            <div className="text-[10px] text-white/20 font-mono">No creators yet</div>
          )}
          {bundle.itemCount > 0 && (
            <span className="text-[10px] text-white/35 font-mono">
              {bundle.itemCount} creator{bundle.itemCount !== 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* Arrow */}
        <span
          className="material-symbols-outlined text-[16px] text-white/20 group-hover:text-neon-cyan group-hover:translate-x-1 transition-all"
        >
          arrow_forward
        </span>
      </div>
    </Link>
  );
}

const FILTER_TABS = [
  { id: "all",         label: "All" },
  { id: "CATEGORY",   label: "Categories" },
  { id: "PERFORMANCE",label: "Performance" },
] as const;
type FilterId = typeof FILTER_TABS[number]["id"];

export default function BundlesPage() {
  const { bundles, loading, error } = useBundles();
  const [filter, setFilter] = useState<FilterId>("all");

  const filtered = filter === "all" ? bundles : bundles.filter((b) => b.type === filter);

  const categoryBundles = bundles.filter((b) => b.type === "CATEGORY");
  const performanceBundles = bundles.filter((b) => b.type === "PERFORMANCE");

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div
            className="w-1 h-7 rounded-full"
            style={{
              background: "linear-gradient(180deg, #8B5CF6, #00f2ff)",
              boxShadow: "0 0 12px rgba(139,92,246,0.5)",
            }}
          />
          <h1 className="text-3xl font-black tracking-tight logo-shimmer">Creator Bundles</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">
          Invest in curated baskets of creators — diversified exposure in a single move.
          Refreshes daily.
        </p>
      </div>

      {/* Stats bar */}
      <div
        className="grid grid-cols-3 gap-4 mb-8 p-4 rounded-2xl"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
      >
        <div className="text-center">
          <p className="text-xl font-black text-white">{bundles.length}</p>
          <p className="text-[10px] uppercase tracking-[0.15em] text-white/30 font-mono mt-0.5">Bundles</p>
        </div>
        <div className="text-center">
          <p className="text-xl font-black text-white">{categoryBundles.length}</p>
          <p className="text-[10px] uppercase tracking-[0.15em] text-white/30 font-mono mt-0.5">Categories</p>
        </div>
        <div className="text-center">
          <p className="text-xl font-black text-white">{performanceBundles.length}</p>
          <p className="text-[10px] uppercase tracking-[0.15em] text-white/30 font-mono mt-0.5">Performance</p>
        </div>
      </div>

      {/* Filter tabs */}
      <div
        className="flex items-center gap-1 p-1 rounded-xl w-fit mb-6"
        style={{ background: "rgba(18,20,30,0.8)", border: "1px solid rgba(255,255,255,0.08)" }}
      >
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
              filter === tab.id
                ? "text-neon-cyan"
                : "text-white/40 hover:text-white/70 hover:bg-white/5"
            }`}
            style={filter === tab.id ? {
              background: "rgba(0,242,255,0.08)",
              border: "1px solid rgba(0,242,255,0.25)",
              boxShadow: "0 0 12px rgba(0,242,255,0.12)",
            } : {}}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="rounded-2xl p-5 animate-pulse h-44"
              style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)" }}
            />
          ))}
        </div>
      ) : error ? (
        <div
          className="rounded-2xl p-8 text-center"
          style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)" }}
        >
          <p className="text-red-400/70 text-sm">{error}</p>
        </div>
      ) : filtered.length === 0 ? (
        <div
          className="rounded-2xl p-12 text-center"
          style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
        >
          <span className="material-symbols-outlined text-4xl text-white/20 mb-3 block">
            inventory_2
          </span>
          <p className="text-white/30 text-sm">
            {bundles.length === 0
              ? "No bundles available yet. Check back once more creators are listed."
              : "No bundles match this filter."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((bundle) => (
            <BundleCard key={bundle.slug} bundle={bundle} />
          ))}
        </div>
      )}

      {/* Explainer */}
      {!loading && bundles.length > 0 && (
        <div
          className="mt-10 rounded-2xl p-5"
          style={{ background: "rgba(139,92,246,0.04)", border: "1px solid rgba(139,92,246,0.12)" }}
        >
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-neon-purple text-[20px] mt-0.5 flex-shrink-0">
              info
            </span>
            <div>
              <p className="text-sm font-medium text-white/70 mb-1">How bundles work</p>
              <p className="text-[12px] text-white/35 leading-relaxed">
                Bundles are automatically curated baskets of creators, refreshed daily. Each bundle
                holds up to 5 creators with equal weighting. Category bundles group creators by their
                content vertical; performance bundles rank by metrics like subscriber growth, dividend
                history, or trading volume. Buy each creator individually through their profile.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
