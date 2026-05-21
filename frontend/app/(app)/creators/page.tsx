"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCreators, useWatchlist, useAuth } from "@/lib/hooks";
import { formatNumber, formatSOL } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";
import TrustBadges, { type TrustSignals } from "@/components/TrustBadges";

const SORT_OPTIONS = [
  { id: "newest", label: "Newest" },
  { id: "market_cap", label: "Market Cap" },
  { id: "volume", label: "7d Vol" },
] as const;

type SortId = typeof SORT_OPTIONS[number]["id"];

const CATEGORIES = [
  "Gaming", "Finance", "Lifestyle", "Fitness", "Music", "Education",
  "Tech", "Entertainment", "Beauty", "Food", "Travel", "Comedy",
  "News", "Science", "Art", "Other",
] as const;

function creatorColor(handle: string): string {
  const palette = ["#d2ff3a","#3ddc97","#6aa0ff","#f472b6","#fb923c","#c084fc","#38bdf8","#a3e635","#facc15","#f87171"];
  let h = 0;
  for (const c of handle) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

function miniSparkline(seed: string, w = 64, h = 24): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const pts: [number, number][] = [];
  let y = h / 2;
  for (let i = 0; i < 10; i++) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    y = Math.max(2, Math.min(h - 2, y + ((hash & 0xff) / 255 - 0.5) * (h * 0.6)));
    pts.push([(i / 9) * w, y]);
  }
  return pts.map(([x, yy], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");
}

function PlatformBadge({ platform }: { platform: string }) {
  const map: Record<string, { label: string; color: string; bg: string }> = {
    YOUTUBE:   { label: "YT", color: "#f87171", bg: "rgba(239,68,68,0.12)" },
    TWITTER:   { label: "X",  color: "rgba(255,255,255,0.55)", bg: "rgba(255,255,255,0.06)" },
    TIKTOK:    { label: "TT", color: "#ff4d7d", bg: "rgba(255,0,80,0.1)"  },
    TWITCH:    { label: "TW", color: "#a78bfa", bg: "rgba(139,92,246,0.12)" },
    INSTAGRAM: { label: "IG", color: "#f472b6", bg: "rgba(244,114,182,0.12)" },
  };
  const s = map[platform] ?? { label: platform.slice(0, 2), color: "var(--ink-2)", bg: "rgba(255,255,255,0.05)" };
  return (
    <span style={{
      fontSize: 9, fontFamily: "var(--font-mono)", fontWeight: 700,
      padding: "2px 5px", borderRadius: 3,
      background: s.bg, color: s.color, border: `1px solid ${s.color}40`,
      letterSpacing: "0.04em",
    }}>{s.label}</span>
  );
}

export default function CreatorsPage() {
  const router = useRouter();
  const [page, setPage]         = useState(1);
  const [sort, setSort]         = useState<SortId>("newest");
  const [category, setCategory] = useState<string | null>(null);
  const [view, setView]         = useState<"grid" | "list">("grid");
  const [search, setSearch]     = useState("");

  const { data, loading, error } = useCreators(page, sort, category ?? undefined);
  const { authenticated }        = useAuth();
  const { watchedHandles, toggle: toggleWatch } = useWatchlist();

  const sparklineMap = useMemo(
    () => new Map((data?.creators ?? []).map((c) => {
      const seed = c.handle.split("").reduce((a, ch) => a + ch.charCodeAt(0), 0);
      return [c.handle, { path: miniSparkline(c.handle), isPositive: seed % 5 !== 0 }];
    })),
    [data?.creators]
  );

  const displayCreators = useMemo(() => {
    const list = data?.creators ?? [];
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(c =>
      c.displayName.toLowerCase().includes(q) || c.handle.toLowerCase().includes(q)
    );
  }, [data?.creators, search]);

  function handleSort(s: SortId) { setSort(s); setPage(1); }
  function handleCategory(cat: string | null) { setCategory(cat); setPage(1); }

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>

      {/* ── Header ─────────────────────────────────────────────────── */}
      <section style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 pt-8 sm:pt-10">

          {/* Title + Search */}
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-7">
            <div>
              <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
                / Creators
              </div>
              <h1 style={{ fontSize: "clamp(28px, 5vw, 44px)", fontWeight: 500, letterSpacing: "-0.035em", margin: 0, fontFamily: "var(--font-sans)", color: "var(--ink-0)" }}>
                Browse{" "}
                {data && (
                  <span style={{ fontFamily: "var(--font-mono)", color: "var(--ink-3)", fontSize: "clamp(16px, 3vw, 24px)", fontWeight: 400 }}>
                    [{data.creators.length}{data.pages > 1 ? "+" : ""}]
                  </span>
                )}
              </h1>
            </div>
            <div className="w-full sm:w-[280px]" style={{
              display: "flex", alignItems: "center", gap: 8,
              background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 8, padding: "8px 14px",
            }}>
              <span className="material-symbols-outlined" style={{ fontSize: 16, color: "var(--ink-3)", flexShrink: 0 }}>search</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name or handle…"
                style={{
                  background: "transparent", border: "none", outline: "none",
                  color: "var(--ink-0)", fontSize: 13, width: "100%",
                  fontFamily: "var(--font-sans)",
                }}
              />
            </div>
          </div>

          {/* Category chips */}
          <div className="flex gap-1.5 overflow-x-auto sm:flex-wrap mb-4 pb-1" style={{ scrollbarWidth: "none" }}>
            {(["All", ...CATEGORIES] as string[]).map((cat) => {
              const active = cat === "All" ? category === null : category === cat;
              return (
                <span
                  key={cat}
                  onClick={() => handleCategory(cat === "All" ? null : cat)}
                  style={{
                    display: "inline-flex", alignItems: "center", padding: "4px 10px", flexShrink: 0,
                    borderRadius: 6, fontSize: 12, fontWeight: 500, cursor: "pointer",
                    transition: "all 0.1s",
                    background: active ? "var(--lime)" : "var(--bg-1)",
                    color: active ? "var(--bg-0)" : "var(--ink-1)",
                    border: `1px solid ${active ? "var(--lime)" : "rgba(255,255,255,0.08)"}`,
                  }}
                >{cat}</span>
              );
            })}
          </div>

          {/* Sort + View toggle */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingBottom: 16 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Sort by
              </span>
              <div style={{ display: "flex", gap: 2, background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 6, padding: 2 }}>
                {SORT_OPTIONS.map((opt) => (
                  <span
                    key={opt.id}
                    onClick={() => handleSort(opt.id)}
                    style={{
                      padding: "6px 12px", fontSize: 12, cursor: "pointer", borderRadius: 4,
                      background: sort === opt.id ? "var(--bg-3)" : "transparent",
                      color: sort === opt.id ? "var(--ink-0)" : "var(--ink-2)",
                      transition: "all 0.1s",
                    }}
                  >{opt.label}</span>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", gap: 2, background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 6, padding: 2 }}>
              {(["grid", "list"] as const).map((v) => (
                <span
                  key={v}
                  onClick={() => setView(v)}
                  style={{
                    padding: "6px 10px", cursor: "pointer", borderRadius: 4, display: "inline-flex", alignItems: "center",
                    background: view === v ? "var(--bg-3)" : "transparent",
                    color: view === v ? "var(--ink-0)" : "var(--ink-2)",
                  }}
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                    {v === "grid" ? "grid_view" : "view_list"}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Results ────────────────────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-7 px-4 sm:px-8 pb-20">

        {/* Loading */}
        {loading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="panel" style={{ height: 260, opacity: 0.5 }} />
            ))}
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div style={{ borderRadius: 10, textAlign: "center", padding: "64px 20px", background: "rgba(255,90,106,0.04)", border: "1px solid rgba(255,90,106,0.2)" }}>
            <p style={{ color: "var(--down)", fontSize: 14 }}>Failed to load creators: {error}</p>
          </div>
        )}

        {/* Empty */}
        {!loading && !error && displayCreators.length === 0 && (
          <div className="panel" style={{ textAlign: "center", padding: "80px 20px" }}>
            <p style={{ color: "var(--ink-3)", fontSize: 16, marginBottom: 16 }}>
              {search ? `No creators matching "${search}"` : "No creators listed yet"}
            </p>
            {!search && (
              <Link href="/creator-onboarding/step-1" style={{
                display: "inline-flex", padding: "10px 20px", borderRadius: 8,
                background: "var(--lime)", color: "var(--bg-0)", fontWeight: 700, fontSize: 13,
                textDecoration: "none",
              }}>
                Be the first →
              </Link>
            )}
          </div>
        )}

        {/* ── GRID VIEW ──────────────────────────────────────────── */}
        {!loading && !error && displayCreators.length > 0 && view === "grid" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {displayCreators.map((creator) => {
              const safeHandle = (creator.handle ?? "").trim();
              if (!safeHandle) return null;
              const color = creatorColor(safeHandle);
              const rank = creator.rank as number | undefined;
              const isWatched = watchedHandles.has(safeHandle);
              const { path: sparkPath, isPositive } = sparklineMap.get(safeHandle) ?? { path: "", isPositive: true };
              const metric = creator.metrics?.[0];
              const totalSubscribers = (() => {
                if (!creator.metrics?.length) return null;
                const seen = new Set<string>();
                let sum = 0;
                for (const m of creator.metrics) {
                  if (m.platform && !seen.has(m.platform)) { seen.add(m.platform); sum += Number(m.subscribers ?? 0); }
                }
                return sum > 0 ? sum : null;
              })();
              const canTrade = creator.status === "IPO_ACTIVE" || creator.status === "LISTED";
              const platforms = [...new Set((creator.metrics ?? []).map((m: any) => m.platform).filter(Boolean))] as string[];

              return (
                <Link key={creator.id} href={`/creators/${encodeURIComponent(safeHandle)}`} style={{ textDecoration: "none", color: "inherit" }}>
                  <div
                    className="panel"
                    style={{ padding: 0, overflow: "hidden", cursor: "pointer", transition: "border-color 0.15s" }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.borderColor = "rgba(255,255,255,0.16)"; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.borderColor = "rgba(255,255,255,0.07)"; }}
                  >
                    {/* Color header */}
                    <div style={{
                      padding: "16px 16px 12px",
                      background: `linear-gradient(180deg, ${color}18, transparent 80%)`,
                      borderBottom: "1px solid rgba(255,255,255,0.06)",
                    }}>
                      {/* Avatar row */}
                      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                        <div style={{ position: "relative", flexShrink: 0 }}>
                          <div style={{
                            width: 38, height: 38, borderRadius: "50%", padding: 2,
                            background: `linear-gradient(135deg, ${color}60, ${color})`,
                          }}>
                            <div style={{
                              width: "100%", height: "100%", borderRadius: "50%",
                              background: "var(--bg-1)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
                            }}>
                              {creator.avatarUrl ? (
                                <Image src={creator.avatarUrl} alt={creator.displayName} width={38} height={38}
                                  style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} unoptimized />
                              ) : (
                                <span style={{ fontSize: 14, fontWeight: 700, color }}>{safeHandle[0]?.toUpperCase()}</span>
                              )}
                            </div>
                          </div>
                          {rank != null && rank <= 3 && sort !== "newest" && (
                            <div style={{
                              position: "absolute", top: -4, left: -4, width: 16, height: 16, borderRadius: "50%",
                              fontSize: 8, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center",
                              background: "var(--bg-0)",
                              border: `1px solid ${rank === 1 ? "#fbbf24" : rank === 2 ? "#d1d5db" : "#fb923c"}`,
                              color: rank === 1 ? "#fbbf24" : rank === 2 ? "#d1d5db" : "#fb923c",
                            }}>{rank}</div>
                          )}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
                            <div style={{ fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: "var(--ink-0)" }}>
                              {creator.displayName}
                            </div>
                            {creator.revenueVerificationLevel && creator.revenueVerificationLevel !== "NONE" && (
                              <RevenueVerifiedBadge level={creator.revenueVerificationLevel} size="sm" />
                            )}
                          </div>
                          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--ink-3)" }}>${safeHandle}</div>
                          <div style={{ marginTop: 3 }}>
                            <TrustBadges signals={creator as TrustSignals} size="sm" max={2} />
                          </div>
                        </div>
                        {authenticated && (
                          <button
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleWatch(safeHandle); }}
                            style={{ background: "none", border: "none", cursor: "pointer", padding: 2, flexShrink: 0, color: isWatched ? "#fbbf24" : "rgba(255,255,255,0.15)" }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill={isWatched ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                          </button>
                        )}
                      </div>

                      {/* Stats: subscribers / avg views / engagement — kept per user request */}
                      <div style={{ display: "flex", gap: 5 }}>
                        {[
                          { label: "Subs",  value: totalSubscribers !== null ? formatNumber(totalSubscribers) : "—", c: "var(--lime)" },
                          { label: "Views", value: metric ? formatNumber(metric.avgViews) : "—", c: "var(--up)" },
                          { label: "Eng.",  value: metric ? `${((metric.engagementRate ?? 0) * 100).toFixed(1)}%` : "—", c: "var(--ink-0)" },
                        ].map(({ label, value, c }) => (
                          <div key={label} style={{
                            flex: 1, padding: "5px 0", textAlign: "center",
                            background: "rgba(255,255,255,0.03)", borderRadius: 5,
                            border: "1px solid rgba(255,255,255,0.05)",
                          }}>
                            <div style={{ fontSize: 9, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{label}</div>
                            <div style={{ fontSize: 11, fontWeight: 600, fontFamily: "var(--font-mono)", color: c, marginTop: 1 }}>{value}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Body */}
                    <div style={{ padding: "12px 14px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
                        <div>
                          <div style={{ fontFamily: "var(--font-mono)", fontSize: 18, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1, color: "var(--ink-0)", fontVariantNumeric: "tabular-nums" }}>
                            {creator.ipoPricePerShareLamports
                              ? formatSOL(creator.ipoPricePerShareLamports)
                              : "—"}
                          </div>
                          <div style={{ fontSize: 9, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>SOL / share</div>
                        </div>
                        <svg width="72" height="26" style={{ overflow: "visible", opacity: 0.8 }}>
                          <path d={sparkPath} fill="none"
                            stroke={isPositive ? "var(--up)" : "var(--down)"}
                            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>

                      {/* Footer */}
                      <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.05)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                          {platforms.slice(0, 3).map((p) => <PlatformBadge key={p} platform={p} />)}
                          {creator.offeredPct != null && (
                            <span style={{ fontSize: 9, fontFamily: "var(--font-mono)", color: "var(--ink-3)", marginLeft: 2 }}>{creator.offeredPct}% float</span>
                          )}
                        </div>
                        {canTrade ? (
                          <span style={{
                            fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 700, textTransform: "uppercase",
                            padding: "4px 10px", borderRadius: 4, background: "var(--lime)", color: "var(--bg-0)",
                          }}>
                            {creator.status === "IPO_ACTIVE" ? "IPO →" : "Trade →"}
                          </span>
                        ) : (
                          <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--ink-3)", textTransform: "uppercase" }}>
                            {creator.status === "VERIFIED_READY_FOR_IPO" ? "Soon" : (creator.status ?? "—").replace(/_/g, " ")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* ── LIST VIEW ──────────────────────────────────────────── */}
        {!loading && !error && displayCreators.length > 0 && view === "list" && (
          <div className="panel" style={{ overflow: "hidden", padding: 0 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--ink-3)", fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  {["#", "Creator", "Platforms", "Price / Share", "Float", "Status", "Subscribers", "Chart", ""].map((h, i) => (
                    <th key={i} style={{
                      textAlign: i <= 2 || i === 8 ? "left" : "right",
                      padding: "12px 16px", fontWeight: 400,
                      borderBottom: "1px solid rgba(255,255,255,0.06)",
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {displayCreators.map((creator, i) => {
                  const safeHandle = (creator.handle ?? "").trim();
                  if (!safeHandle) return null;
                  const color = creatorColor(safeHandle);
                  const { path: sparkPath, isPositive } = sparklineMap.get(safeHandle) ?? { path: "", isPositive: true };
                  const totalSubscribers = (() => {
                    if (!creator.metrics?.length) return null;
                    const seen = new Set<string>();
                    let sum = 0;
                    for (const m of creator.metrics) {
                      if (m.platform && !seen.has(m.platform)) { seen.add(m.platform); sum += Number(m.subscribers ?? 0); }
                    }
                    return sum > 0 ? sum : null;
                  })();
                  const platforms = [...new Set((creator.metrics ?? []).map((m: any) => m.platform).filter(Boolean))] as string[];
                  const rank = (creator.rank as number | undefined) ?? (i + 1);

                  return (
                    <tr
                      key={creator.id}
                      onClick={() => router.push(`/creators/${encodeURIComponent(safeHandle)}`)}
                      style={{ cursor: "pointer", borderTop: "1px solid rgba(255,255,255,0.04)" }}
                      onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--bg-2)"; }}
                      onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                    >
                      <td style={{ padding: "12px 16px", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 11 }}>
                        {String(rank).padStart(2, "0")}
                      </td>
                      <td style={{ padding: "10px 16px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{
                            width: 28, height: 28, borderRadius: "50%", flexShrink: 0,
                            background: `${color}22`, border: `1px solid ${color}44`,
                            display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
                          }}>
                            {creator.avatarUrl ? (
                              <Image src={creator.avatarUrl} alt={creator.displayName} width={28} height={28}
                                style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} unoptimized />
                            ) : (
                              <span style={{ fontSize: 11, fontWeight: 700, color }}>{safeHandle[0]?.toUpperCase()}</span>
                            )}
                          </div>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 500, color: "var(--ink-0)" }}>{creator.displayName}</div>
                            <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--ink-3)" }}>${safeHandle}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ display: "flex", gap: 4 }}>
                          {platforms.slice(0, 3).map((p) => <PlatformBadge key={p} platform={p} />)}
                        </div>
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 500, fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                        {creator.ipoPricePerShareLamports
                          ? `${(Number(creator.ipoPricePerShareLamports) / 1e9).toFixed(6)} SOL`
                          : "—"}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>
                        {creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        <StatusBadge status={creator.status} />
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--ink-1)", fontVariantNumeric: "tabular-nums" }}>
                        {totalSubscribers !== null ? formatNumber(totalSubscribers) : "—"}
                      </td>
                      <td style={{ padding: "8px 16px", textAlign: "right" }}>
                        <svg width="64" height="22" style={{ overflow: "visible", opacity: 0.7, display: "block", marginLeft: "auto" }}>
                          <path d={sparkPath} fill="none"
                            stroke={isPositive ? "var(--up)" : "var(--down)"}
                            strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        {(creator.status === "IPO_ACTIVE" || creator.status === "LISTED") && (
                          <span style={{
                            fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 700, textTransform: "uppercase",
                            padding: "4px 10px", borderRadius: 4, background: "var(--lime)", color: "var(--bg-0)", cursor: "pointer",
                          }}>
                            {creator.status === "IPO_ACTIVE" ? "IPO" : "Trade"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data && data.pages > 1 && (
          <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 40 }}>
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              style={{
                padding: "8px 18px", borderRadius: 6, fontSize: 13, fontWeight: 500,
                background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)",
                color: page === 1 ? "var(--ink-3)" : "var(--ink-0)", cursor: page === 1 ? "default" : "pointer",
              }}
            >← Prev</button>
            <span style={{ padding: "8px 16px", fontSize: 13, fontFamily: "var(--font-mono)", color: "var(--ink-2)" }}>
              {page} / {data.pages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
              disabled={page === data.pages}
              style={{
                padding: "8px 18px", borderRadius: 6, fontSize: 13, fontWeight: 500,
                background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)",
                color: page === data.pages ? "var(--ink-3)" : "var(--ink-0)", cursor: page === data.pages ? "default" : "pointer",
              }}
            >Next →</button>
          </div>
        )}
      </section>
    </div>
  );
}
