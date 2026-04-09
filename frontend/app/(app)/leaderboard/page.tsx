"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useLeaderboard } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";

const PERIOD_OPTIONS = [
  { id: "7d", label: "7 Days" },
  { id: "30d", label: "30 Days" },
  { id: "all", label: "All Time" },
] as const;

type PeriodId = typeof PERIOD_OPTIONS[number]["id"];

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

const RANK_COLORS: Record<number, { text: string; glow: string; bg: string }> = {
  1: { text: "#fbbf24", glow: "rgba(251,191,36,0.6)", bg: "rgba(251,191,36,0.06)" },
  2: { text: "#d1d5db", glow: "rgba(209,213,219,0.5)", bg: "rgba(209,213,219,0.04)" },
  3: { text: "#fb923c", glow: "rgba(251,146,60,0.5)", bg: "rgba(251,146,60,0.04)" },
};

export default function LeaderboardPage() {
  const [tab, setTab] = useState<"creators" | "investors">("creators");
  const [period, setPeriod] = useState<PeriodId>("all");
  const { creators, investors, loading } = useLeaderboard(tab, period);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-2">
          <div className="flex items-center gap-3">
            <div
              className="w-1 h-7 rounded-full"
              style={{
                background: "linear-gradient(180deg, #fbbf24, #fb923c)",
                boxShadow: "0 0 12px rgba(251,191,36,0.5)",
              }}
            />
            <h1 className="text-3xl font-black tracking-tight logo-shimmer">Leaderboard</h1>
          </div>

          {/* Period filter */}
          <div
            className="flex items-center gap-1 p-1 rounded-xl"
            style={{ background: "rgba(18,20,30,0.8)", border: "1px solid rgba(255,255,255,0.08)" }}
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                onClick={() => setPeriod(opt.id)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  period === opt.id
                    ? "text-neon-cyan"
                    : "text-white/40 hover:text-white/70 hover:bg-white/5"
                }`}
                style={period === opt.id ? {
                  background: "rgba(0,242,255,0.08)",
                  border: "1px solid rgba(0,242,255,0.25)",
                  boxShadow: "0 0 12px rgba(0,242,255,0.12)",
                } : {}}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <p className="text-white/35 text-sm ml-4">Top performers on the platform</p>
      </div>

      {/* Tab buttons */}
      <div
        className="flex items-center gap-1 p-1 rounded-xl w-fit mb-6"
        style={{ background: "rgba(18,20,30,0.8)", border: "1px solid rgba(255,255,255,0.08)" }}
      >
        {(["creators", "investors"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-5 py-2 rounded-lg text-sm font-medium transition-all ${
              tab === t ? "text-neon-cyan" : "text-white/40 hover:text-white/70 hover:bg-white/5"
            }`}
            style={tab === t ? {
              background: "rgba(0,242,255,0.08)",
              border: "1px solid rgba(0,242,255,0.25)",
              boxShadow: "0 0 12px rgba(0,242,255,0.12)",
            } : {}}
          >
            {t === "creators" ? "Top Creators" : "Top Investors"}
          </button>
        ))}
      </div>

      {/* Loading */}
      {loading && (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className="rounded-xl animate-pulse h-16"
              style={{ background: "rgba(8,8,20,0.92)", border: "1px solid rgba(255,255,255,0.04)" }}
            />
          ))}
        </div>
      )}

      {/* Creators table */}
      {!loading && tab === "creators" && (
        <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.12)" }}>
          {/* Table header */}
          <div className="grid grid-cols-[3rem_1fr_6rem_6rem_4rem_6rem] sm:grid-cols-[3rem_1fr_7rem_7rem_5rem_7rem] gap-2 px-5 py-3 border-b border-white/[0.06]">
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">#</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">Creator</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Market Cap</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Volume</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Holders</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Dividends</span>
          </div>

          {creators.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-white/30 text-sm">No creators found</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {creators.map((c) => {
                const rc = RANK_COLORS[c.rank];
                const marketCapSol = c.marketCapLamports ? (Number(c.marketCapLamports) / 1e9).toFixed(2) : "—";
                const volumeSol = (Number(c.volumeLamports) / 1e9).toFixed(2);
                const dividendsUsdc = (Number(c.dividendsPaidUsdc) / 1e6).toFixed(2);

                return (
                  <div
                    key={c.handle}
                    className="grid grid-cols-[3rem_1fr_6rem_6rem_4rem_6rem] sm:grid-cols-[3rem_1fr_7rem_7rem_5rem_7rem] gap-2 px-5 py-3 items-center hover:bg-white/[0.02] transition-colors"
                    style={rc ? { background: rc.bg } : {}}
                  >
                    {/* Rank */}
                    <span
                      className="text-sm font-black font-mono"
                      style={rc ? { color: rc.text, filter: `drop-shadow(0 0 4px ${rc.glow})` } : { color: "rgba(255,255,255,0.25)" }}
                    >
                      {c.rank}
                    </span>

                    {/* Creator info */}
                    <Link href={`/creators/${encodeURIComponent(c.handle)}`} className="flex items-center gap-3 min-w-0 group">
                      <div
                        className="w-8 h-8 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold ring-1 ring-white/10"
                        style={{ background: "linear-gradient(135deg, #00f2ff, #8B5CF6)" }}
                      >
                        {c.avatarUrl ? (
                          <Image src={c.avatarUrl} alt={c.displayName} width={32} height={32} className="w-full h-full rounded-full object-cover" unoptimized />
                        ) : (
                          c.displayName?.[0]?.toUpperCase() ?? "?"
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors truncate">
                          {c.displayName}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-white/30 font-mono">@{c.handle}</span>
                          {c.category && (
                            <span className="text-[8px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full hidden sm:inline"
                              style={{ background: "rgba(139,92,246,0.1)", color: "rgba(139,92,246,0.6)" }}>
                              {c.category}
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>

                    {/* Market Cap */}
                    <span className="text-xs font-mono tabular-nums text-white/60 text-right">{marketCapSol} SOL</span>

                    {/* Volume */}
                    <span className="text-xs font-mono tabular-nums text-right" style={{ color: "#00f2ff" }}>{volumeSol} SOL</span>

                    {/* Holders */}
                    <span className="text-xs font-mono tabular-nums text-white/40 text-right">{c.holders}</span>

                    {/* Dividends */}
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
        <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.12)" }}>
          {/* Table header */}
          <div className="grid grid-cols-[3rem_1fr_7rem_5rem_5rem_6rem] gap-2 px-5 py-3 border-b border-white/[0.06]">
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">#</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">Investor</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Volume</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Trades</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Creators</span>
            <span className="text-[9px] font-bold uppercase tracking-widest text-white/20 text-right">Dividends</span>
          </div>

          {investors.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-white/30 text-sm">No investors found</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {investors.map((inv) => {
                const rc = RANK_COLORS[inv.rank];
                const volumeSol = (Number(inv.volumeLamports) / 1e9).toFixed(2);
                const dividendsUsdc = (Number(inv.dividendsClaimedUsdc) / 1e6).toFixed(2);

                return (
                  <div
                    key={inv.wallet}
                    className="grid grid-cols-[3rem_1fr_7rem_5rem_5rem_6rem] gap-2 px-5 py-3 items-center hover:bg-white/[0.02] transition-colors"
                    style={rc ? { background: rc.bg } : {}}
                  >
                    {/* Rank */}
                    <span
                      className="text-sm font-black font-mono"
                      style={rc ? { color: rc.text, filter: `drop-shadow(0 0 4px ${rc.glow})` } : { color: "rgba(255,255,255,0.25)" }}
                    >
                      {inv.rank}
                    </span>

                    {/* Investor info */}
                    <Link href={`/user/${inv.wallet}`} className="flex items-center gap-3 min-w-0 group">
                      <div
                        className="w-8 h-8 rounded-full flex-shrink-0 ring-1 ring-white/10"
                        style={{ background: walletGradient(inv.wallet) }}
                      >
                        {inv.creator?.avatarUrl && (
                          <Image src={inv.creator.avatarUrl} alt={inv.creator.displayName} width={32} height={32} className="w-full h-full rounded-full object-cover" unoptimized />
                        )}
                      </div>
                      <div className="min-w-0">
                        {inv.creator ? (
                          <>
                            <div className="text-sm font-semibold text-white group-hover:text-violet-300 transition-colors truncate">
                              {inv.creator.displayName}
                            </div>
                            <span className="text-[10px] text-white/25 font-mono">@{inv.creator.handle}</span>
                          </>
                        ) : (
                          <div className="text-sm font-mono text-white/60 group-hover:text-violet-300 transition-colors truncate">
                            {shortenAddress(inv.wallet, 6)}
                          </div>
                        )}
                      </div>
                    </Link>

                    {/* Volume */}
                    <span className="text-xs font-mono tabular-nums text-right" style={{ color: "#8B5CF6" }}>{volumeSol} SOL</span>

                    {/* Trades */}
                    <span className="text-xs font-mono tabular-nums text-white/40 text-right">{inv.tradeCount}</span>

                    {/* Creators traded */}
                    <span className="text-xs font-mono tabular-nums text-white/40 text-right">{inv.creatorsTraded}</span>

                    {/* Dividends */}
                    <span className="text-xs font-mono tabular-nums text-right" style={{ color: "#fbbf24" }}>${dividendsUsdc}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
