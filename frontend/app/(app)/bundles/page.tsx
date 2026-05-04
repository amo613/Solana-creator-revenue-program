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
      className="text-[12px] font-bold tabular-nums px-2 py-0.5 rounded-full"
      style={{
        fontFamily: "var(--font-mono)",
        background: isPos ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)",
        color: isPos ? "var(--up)" : "var(--down)",
        border: `1px solid ${isPos ? "rgba(61,220,151,0.25)" : "rgba(255,90,106,0.25)"}`,
      }}
    >
      {isPos ? "+" : ""}{pct.toFixed(1)}%
    </span>
  );
}

function AvatarStack({ previews }: { previews: BundleSummary["avatarPreviews"] }) {
  return (
    <div className="flex items-center">
      {previews.map((p, i) => (
        <div
          key={p.handle}
          className="w-7 h-7 rounded-full overflow-hidden flex-shrink-0"
          style={{ marginLeft: i === 0 ? 0 : -8, zIndex: previews.length - i, border: "2px solid var(--bg-1)" }}
        >
          {p.avatarUrl ? (
            <Image src={p.avatarUrl} alt={p.handle} width={28} height={28} className="object-cover w-full h-full" />
          ) : (
            <div
              className="w-full h-full"
              style={{ background: `linear-gradient(135deg, hsl(${[...p.handle].reduce((s, c) => s + c.charCodeAt(0), 0) % 360},60%,40%), hsl(${([...p.handle].reduce((s, c) => s + c.charCodeAt(0), 0) + 60) % 360},50%,30%))` }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

const TYPE_META: Record<string, { color: string; label: string }> = {
  CATEGORY:    { color: "#8B5CF6", label: "Category" },
  PERFORMANCE: { color: "var(--lime)", label: "Performance" },
};

function BundleCard({ bundle }: { bundle: BundleSummary }) {
  const meta = TYPE_META[bundle.type] ?? TYPE_META.CATEGORY;
  const hasData = bundle.itemCount > 0;

  return (
    <Link
      href={`/bundles/${bundle.slug}`}
      className="group panel rounded-2xl p-5 flex flex-col gap-4 transition-all duration-200 overflow-hidden cursor-pointer block"
      style={{ background: "var(--bg-1)" }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.borderColor = `${meta.color}30`;
        (e.currentTarget as HTMLElement).style.boxShadow = `0 0 24px ${meta.color}10`;
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.borderColor = "rgba(255,255,255,0.07)";
        (e.currentTarget as HTMLElement).style.boxShadow = "none";
      }}
    >
      {/* Ambient glow */}
      <div
        className="absolute -top-10 -right-10 w-32 h-32 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"
        style={{ background: `${meta.color}12` }}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <span
              className="text-[9px] font-bold uppercase tracking-[0.14em] px-2 py-0.5 rounded-full"
              style={{ color: meta.color, background: `${meta.color}15`, border: `1px solid ${meta.color}28`, fontFamily: "var(--font-mono)" }}
            >
              {meta.label}
            </span>
          </div>
          <h3 className="text-[15px] font-bold leading-tight truncate mb-1" style={{ color: "var(--ink-0)" }}>
            {bundle.name}
          </h3>
          <p className="text-[12px] leading-relaxed line-clamp-2" style={{ color: "var(--ink-2)" }}>
            {bundle.description}
          </p>
        </div>
        <div className="flex-shrink-0">
          {hasData ? <ChangeTag pct={bundle.performance24h} /> : (
            <span className="text-[10px]" style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>no data</span>
          )}
        </div>
      </div>

      <div className="h-px" style={{ background: "var(--line-1)" }} />

      {/* Footer */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {bundle.avatarPreviews.length > 0 ? (
            <AvatarStack previews={bundle.avatarPreviews} />
          ) : (
            <span className="text-[11px]" style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>No creators yet</span>
          )}
          {bundle.itemCount > 0 && (
            <span className="text-[11px]" style={{ color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>
              {bundle.itemCount} creator{bundle.itemCount !== 1 ? "s" : ""}
            </span>
          )}
        </div>
        <span
          className="material-symbols-outlined text-[16px] group-hover:translate-x-1 transition-transform"
          style={{ color: "var(--ink-3)" }}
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
  { id: "PERFORMANCE", label: "Performance" },
] as const;
type FilterId = typeof FILTER_TABS[number]["id"];

export default function BundlesPage() {
  const { bundles, loading, error } = useBundles();
  const [filter, setFilter] = useState<FilterId>("all");

  const filtered = filter === "all" ? bundles : bundles.filter((b) => b.type === filter);
  const categoryBundles = bundles.filter((b) => b.type === "CATEGORY");
  const performanceBundles = bundles.filter((b) => b.type === "PERFORMANCE");

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>

      {/* ── Hero ── */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 relative z-10">
          <div className="flex flex-col lg:flex-row lg:items-end gap-8">
            <div className="flex-1">
              <div
                className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-4 px-2.5 py-1 rounded-full"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)", fontFamily: "var(--font-mono)" }}
              >
                / Bundles
              </div>
              <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.05] mb-3">
                Creator{" "}
                <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>
                  Bundles.
                </em>
              </h1>
              <p className="text-base" style={{ color: "var(--ink-2)", maxWidth: 460 }}>
                Invest in curated baskets of creators — diversified exposure in a single move. Refreshes daily.
              </p>
            </div>

            {/* Stats */}
            <div className="flex items-center gap-6 lg:gap-8">
              {[
                { label: "Bundles", value: loading ? "—" : bundles.length.toString() },
                { label: "Categories", value: loading ? "—" : categoryBundles.length.toString() },
                { label: "Performance", value: loading ? "—" : performanceBundles.length.toString() },
              ].map(({ label, value }) => (
                <div key={label} className="text-center">
                  <div className="text-2xl font-black font-mono" style={{ color: "var(--ink-0)" }}>{value}</div>
                  <div className="text-[9px] font-bold uppercase tracking-widest mt-0.5" style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Filter tabs */}
        <div className="flex gap-2 mb-6">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className="px-4 py-1.5 rounded-lg text-[12px] font-medium transition-all"
                style={{
                  background: active ? "var(--lime)" : "var(--bg-1)",
                  color: active ? "#07080a" : "var(--ink-1)",
                  border: `1px solid ${active ? "var(--lime)" : "var(--line-2)"}`,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Content */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="panel rounded-2xl h-44 animate-pulse" />
            ))}
          </div>
        ) : error ? (
          <div className="panel rounded-2xl p-8 text-center" style={{ borderColor: "rgba(239,68,68,0.2)" }}>
            <p className="text-sm" style={{ color: "var(--down)" }}>{error}</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="panel rounded-2xl p-16 text-center">
            <span className="material-symbols-outlined text-4xl mb-3 block" style={{ color: "var(--ink-3)" }}>inventory_2</span>
            <p className="text-sm" style={{ color: "var(--ink-2)" }}>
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
          <div className="mt-10 panel rounded-2xl p-5" style={{ borderColor: "rgba(139,92,246,0.15)" }}>
            <div className="flex items-start gap-3">
              <span className="material-symbols-outlined text-[20px] mt-0.5 flex-shrink-0" style={{ color: "#8B5CF6" }}>info</span>
              <div>
                <p className="text-[13px] font-medium mb-1" style={{ color: "var(--ink-1)" }}>How bundles work</p>
                <p className="text-[12px] leading-relaxed" style={{ color: "var(--ink-2)" }}>
                  Bundles are automatically curated baskets of creators, refreshed daily. Each bundle holds up to 5 creators with equal weighting.
                  Category bundles group creators by their content vertical; performance bundles rank by metrics like subscriber growth,
                  dividend history, or trading volume. Buy each creator individually through their profile.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
