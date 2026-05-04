"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useLeaderboard } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";

const PERIOD_OPTIONS = [
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "all", label: "All" },
] as const;

type PeriodId = typeof PERIOD_OPTIONS[number]["id"];

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

const RANK_COLORS: Record<number, { text: string; bg: string }> = {
  1: { text: "#fbbf24", bg: "rgba(251,191,36,0.05)" },
  2: { text: "#d1d5db", bg: "rgba(209,213,219,0.03)" },
  3: { text: "#fb923c", bg: "rgba(251,146,60,0.04)" },
};

export default function LeaderboardPage() {
  const [tab, setTab] = useState<"creators" | "investors">("creators");
  const [period, setPeriod] = useState<PeriodId>("all");
  const { creators, investors, loading } = useLeaderboard(tab, period);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-0)" }}>
      {/* Header */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-end gap-5">
            <div className="flex-1">
              <div
                className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-3 px-2.5 py-1 rounded-full"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)" }}
              >
                / Leaderboard
              </div>
              <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white leading-tight">
                Top{" "}
                <em className="not-italic" style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>
                  performers.
                </em>
              </h1>
            </div>

            {/* Period filter */}
            <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setPeriod(opt.id)}
                  className="px-4 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all"
                  style={period === opt.id
                    ? { background: "var(--lime)", color: "#07080a" }
                    : { color: "var(--ink-2)" }
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Tab buttons */}
        <div className="flex items-center gap-1 p-1 rounded-xl w-fit mb-6" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
          {(["creators", "investors"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className="px-5 py-2 rounded-lg text-[12px] font-bold uppercase tracking-wider transition-all"
              style={tab === t
                ? { background: "var(--lime)", color: "#07080a" }
                : { color: "var(--ink-2)" }
              }
            >
              {t === "creators" ? "Top Creators" : "Top Investors"}
            </button>
          ))}
        </div>

        {/* Loading */}
        {loading && (
          <div className="space-y-2">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="rounded-xl animate-pulse h-14" style={{ background: "var(--bg-2)" }} />
            ))}
          </div>
        )}

        {/* Creators table */}
        {!loading && tab === "creators" && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div
              className="grid gap-2 px-5 py-3 border-b"
              style={{ gridTemplateColumns: "2.5rem 1fr 7rem 7rem 4rem 7rem", borderColor: "var(--line-1)" }}
            >
              {["#", "Creator", "Market Cap", "Volume", "Holders", "Dividends"].map((h) => (
                <span key={h} className="text-[9px] font-bold uppercase tracking-widest last:text-right [&:not(:first-child):not(:nth-child(2))]:text-right" style={{ color: "var(--ink-3)" }}>
                  {h}
                </span>
              ))}
            </div>

            {creators.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <p className="text-sm" style={{ color: "var(--ink-2)" }}>No creators found</p>
              </div>
            ) : (
              <div>
                {creators.map((c, i) => {
                  const rc = RANK_COLORS[c.rank];
                  const marketCapSol = c.marketCapLamports ? (Number(c.marketCapLamports) / 1e9).toFixed(2) : "—";
                  const volumeSol = (Number(c.volumeLamports) / 1e9).toFixed(2);
                  const dividendsUsdc = (Number(c.dividendsPaidUsdc) / 1e6).toFixed(2);

                  return (
                    <div
                      key={c.handle}
                      className="grid gap-2 px-5 py-3.5 items-center transition-colors border-t"
                      style={{
                        gridTemplateColumns: "2.5rem 1fr 7rem 7rem 4rem 7rem",
                        borderColor: "var(--line-1)",
                        background: rc ? rc.bg : "transparent",
                      }}
                      onMouseEnter={(e) => { if (!rc) e.currentTarget.style.background = "var(--bg-2)"; }}
                      onMouseLeave={(e) => { if (!rc) e.currentTarget.style.background = "transparent"; }}
                    >
                      {/* Rank */}
                      <span
                        className="text-sm font-black font-mono"
                        style={rc ? { color: rc.text } : { color: "var(--ink-3)" }}
                      >
                        {c.rank <= 3 ? ["🥇","🥈","🥉"][c.rank - 1] : c.rank}
                      </span>

                      {/* Creator */}
                      <Link href={`/creators/${encodeURIComponent(c.handle)}`} className="flex items-center gap-3 min-w-0 group">
                        <div
                          className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold overflow-hidden"
                          style={{ background: "var(--bg-3)", border: "1px solid var(--line-1)" }}
                        >
                          {c.avatarUrl ? (
                            <Image src={c.avatarUrl} alt={c.displayName} width={32} height={32} className="w-full h-full object-cover" unoptimized />
                          ) : (
                            <span style={{ color: "var(--lime)" }}>{c.displayName?.[0]?.toUpperCase() ?? "?"}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate group-hover:opacity-80 transition-opacity">
                            {c.displayName}
                          </div>
                          <div className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>@{c.handle}</div>
                        </div>
                      </Link>

                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--ink-1)" }}>{marketCapSol} SOL</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--lime)" }}>{volumeSol} SOL</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--ink-2)" }}>{c.holders}</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "#fbbf24" }}>${dividendsUsdc}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Investors table */}
        {!loading && tab === "investors" && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div
              className="grid gap-2 px-5 py-3 border-b"
              style={{ gridTemplateColumns: "2.5rem 1fr 7rem 5rem 5rem 6rem", borderColor: "var(--line-1)" }}
            >
              {["#", "Investor", "Volume", "Trades", "Creators", "Dividends"].map((h) => (
                <span key={h} className="text-[9px] font-bold uppercase tracking-widest last:text-right [&:not(:first-child):not(:nth-child(2))]:text-right" style={{ color: "var(--ink-3)" }}>
                  {h}
                </span>
              ))}
            </div>

            {investors.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <p className="text-sm" style={{ color: "var(--ink-2)" }}>No investors found</p>
              </div>
            ) : (
              <div>
                {investors.map((inv) => {
                  const rc = RANK_COLORS[inv.rank];
                  const volumeSol = (Number(inv.volumeLamports) / 1e9).toFixed(2);
                  const dividendsUsdc = (Number(inv.dividendsClaimedUsdc) / 1e6).toFixed(2);

                  return (
                    <div
                      key={inv.wallet}
                      className="grid gap-2 px-5 py-3.5 items-center transition-colors border-t"
                      style={{
                        gridTemplateColumns: "2.5rem 1fr 7rem 5rem 5rem 6rem",
                        borderColor: "var(--line-1)",
                        background: rc ? rc.bg : "transparent",
                      }}
                      onMouseEnter={(e) => { if (!rc) e.currentTarget.style.background = "var(--bg-2)"; }}
                      onMouseLeave={(e) => { if (!rc) e.currentTarget.style.background = "transparent"; }}
                    >
                      <span
                        className="text-sm font-black font-mono"
                        style={rc ? { color: rc.text } : { color: "var(--ink-3)" }}
                      >
                        {inv.rank <= 3 ? ["🥇","🥈","🥉"][inv.rank - 1] : inv.rank}
                      </span>

                      <Link href={`/user/${inv.wallet}`} className="flex items-center gap-3 min-w-0 group">
                        <div
                          className="w-8 h-8 rounded-full flex-shrink-0 overflow-hidden"
                          style={{ background: walletGradient(inv.wallet), border: "1px solid var(--line-1)" }}
                        >
                          {inv.creator?.avatarUrl && (
                            <Image src={inv.creator.avatarUrl} alt={inv.creator.displayName} width={32} height={32} className="w-full h-full object-cover" unoptimized />
                          )}
                        </div>
                        <div className="min-w-0">
                          {inv.creator ? (
                            <>
                              <div className="text-sm font-semibold text-white truncate group-hover:opacity-80 transition-opacity">
                                {inv.creator.displayName}
                              </div>
                              <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>@{inv.creator.handle}</span>
                            </>
                          ) : (
                            <div className="text-sm font-mono group-hover:opacity-80 transition-opacity" style={{ color: "var(--ink-1)" }}>
                              {shortenAddress(inv.wallet, 6)}
                            </div>
                          )}
                        </div>
                      </Link>

                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--lime)" }}>{volumeSol} SOL</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--ink-2)" }}>{inv.tradeCount}</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "var(--ink-2)" }}>{inv.creatorsTraded}</span>
                      <span className="text-xs font-mono tabular-nums text-right" style={{ color: "#fbbf24" }}>${dividendsUsdc}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
