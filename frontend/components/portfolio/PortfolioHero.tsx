"use client";

import { useMemo, useState } from "react";
import PortfolioValueChart from "./PortfolioValueChart";
import { usePortfolioValueSeries } from "@/lib/hooks";
import {
  ALLOC_PALETTE,
  ALLOC_OTHER_COLOR,
  type CurveRange,
  type EnrichedPosition,
} from "@/lib/portfolio";

interface Props {
  totalValueUsd: number | null;
  costBasisUsd: number | null;
  unrealizedPnlUsd: number | null;
  totalPnlPct: number | null; // 0.232 = +23.20%
  totalDividendsUsd: number;
  holdings: { mint: string; shares: number }[]; // drives the server-side value curve
  solUsd: number | null;
  positions: EnrichedPosition[];
  loading: boolean;
  refreshKey?: number;
  referralClaimableSol?: number | null;
}

const RANGES: CurveRange[] = ["1D", "1W", "1M", "3M", "1Y", "All"];

function usd(n: number | null, opts?: Intl.NumberFormatOptions): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", ...opts });
}

function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}%`;
}

export default function PortfolioHero({
  totalValueUsd,
  costBasisUsd,
  unrealizedPnlUsd,
  totalPnlPct,
  totalDividendsUsd,
  holdings,
  solUsd,
  positions,
  loading,
  refreshKey = 0,
  referralClaimableSol = null,
}: Props) {
  const [range, setRange] = useState<CurveRange>("1M");

  const { points, loading: curveLoading } = usePortfolioValueSeries(holdings, range, refreshKey);

  // Direction of the visible window (tints the chart)
  const windowUp = useMemo(() => {
    if (points.length < 2) return (totalPnlPct ?? 0) >= 0;
    return points[points.length - 1].value >= points[0].value;
  }, [points, totalPnlPct]);

  // Allocation: top 6 + aggregated "other"
  const alloc = useMemo(() => {
    const valued = positions.filter((p) => (p.valueSol ?? 0) > 0 && p.allocationPct != null);
    const top = valued.slice(0, 6).map((p, i) => ({
      label: p.creator?.displayName ?? p.mint.slice(0, 6),
      handle: p.creator?.handle ?? null,
      pct: p.allocationPct ?? 0,
      color: ALLOC_PALETTE[i % ALLOC_PALETTE.length],
    }));
    const restPct = valued.slice(6).reduce((s, p) => s + (p.allocationPct ?? 0), 0);
    if (valued.length > 6) {
      top.push({ label: `other (${valued.length - 6})`, handle: null, pct: restPct, color: ALLOC_OTHER_COLOR });
    }
    return top;
  }, [positions]);

  const pnlColor =
    totalPnlPct == null ? "var(--ink-2)" : totalPnlPct >= 0 ? "var(--up)" : "var(--down)";

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
      <div className="grid lg:grid-cols-[1.55fr_1fr]">
        {/* ── Left: value + chart ───────────────────────────────────── */}
        <div className="p-5 sm:p-6 lg:border-r" style={{ borderColor: "var(--line-1)" }}>
          {/* Headline */}
          <div className="flex flex-wrap items-end gap-3">
            <div
              className="text-4xl sm:text-5xl font-black tracking-tight tabular-nums"
              style={{ color: "var(--ink-0)" }}
            >
              {loading && totalValueUsd == null ? "—" : usd(totalValueUsd)}
            </div>
            <span
              className="inline-flex items-center gap-1 text-[12px] font-bold font-mono px-2 py-1 rounded-lg mb-1"
              style={{
                color: pnlColor,
                background: totalPnlPct != null && totalPnlPct < 0 ? "rgba(255,90,106,0.1)" : "rgba(61,220,151,0.1)",
              }}
            >
              {totalPnlPct != null && (totalPnlPct >= 0 ? "▲" : "▼")} {pct(totalPnlPct)}
            </span>
          </div>

          {/* Sub-stats */}
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 mt-3 text-[12px]">
            <Stat label="Cost basis" value={usd(costBasisUsd, { maximumFractionDigits: 0 })} color="var(--ink-1)" />
            <Stat label="Unrealized PnL" value={usd(unrealizedPnlUsd)} color={pnlColor} signed pnl={unrealizedPnlUsd} />
            <Stat label="Dividends" value={usd(totalDividendsUsd)} color="#fbbf24" signed pnl={totalDividendsUsd} />
            {referralClaimableSol != null && (
              <Stat label="Referrals" value={`${referralClaimableSol.toFixed(2)} SOL claimable`} color="var(--lime)" signed pnl={referralClaimableSol} />
            )}
          </div>

          {/* Range tabs */}
          <div className="flex items-center gap-1 mt-5 mb-1">
            <span className="text-[9px] font-bold uppercase tracking-widest mr-auto" style={{ color: "var(--ink-3)" }}>
              Portfolio value
            </span>
            {RANGES.map((r) => (
              <button
                key={r}
                onClick={() => setRange(r)}
                className="px-2.5 py-1 rounded-md text-[10px] font-bold font-mono transition-all"
                style={
                  range === r
                    ? { background: "var(--bg-3)", color: "var(--ink-0)" }
                    : { color: "var(--ink-3)" }
                }
              >
                {r}
              </button>
            ))}
          </div>

          {/* Chart */}
          <div className="mt-1">
            {curveLoading && points.length === 0 ? (
              <div className="rounded-lg animate-pulse" style={{ height: 200, background: "var(--bg-2)" }} />
            ) : points.length < 2 ? (
              <div
                className="rounded-lg flex items-center justify-center text-[11px]"
                style={{ height: 200, background: "var(--bg-2)", color: "var(--ink-3)" }}
              >
                Not enough trade history to chart yet
              </div>
            ) : (
              <PortfolioValueChart points={points} solUsd={solUsd} positive={windowUp} />
            )}
          </div>
        </div>

        {/* ── Right: allocation ─────────────────────────────────────── */}
        <div className="p-5 sm:p-6">
          <div className="text-[9px] font-bold uppercase tracking-widest mb-4" style={{ color: "var(--ink-3)" }}>
            Allocation
          </div>

          {alloc.length === 0 ? (
            <div className="text-[12px]" style={{ color: "var(--ink-3)" }}>
              {loading ? "Loading…" : "No priced holdings yet"}
            </div>
          ) : (
            <>
              {/* Stacked bar */}
              <div className="flex h-2.5 rounded-full overflow-hidden mb-5" style={{ background: "var(--bg-3)" }}>
                {alloc.map((a) => (
                  <div
                    key={a.label}
                    title={`${a.label} · ${(a.pct * 100).toFixed(1)}%`}
                    style={{ width: `${Math.max(a.pct * 100, 0.5)}%`, background: a.color, transition: "width 0.6s ease" }}
                  />
                ))}
              </div>

              {/* Legend */}
              <div className="space-y-2.5">
                {alloc.map((a) => (
                  <div key={a.label} className="flex items-center gap-2.5">
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: a.color }} />
                    <span className="text-[12px] font-mono truncate" style={{ color: "var(--ink-1)" }}>
                      {a.handle ? `$${a.handle.toUpperCase()}` : a.label}
                    </span>
                    <span className="ml-auto text-[12px] font-mono tabular-nums" style={{ color: "var(--ink-2)" }}>
                      {(a.pct * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  color,
  signed,
  pnl,
}: {
  label: string;
  value: string;
  color: string;
  signed?: boolean;
  pnl?: number | null;
}) {
  const prefix = signed && pnl != null && pnl > 0 ? "+" : "";
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span style={{ color: "var(--ink-3)" }}>{label}</span>
      <span className="font-mono font-semibold tabular-nums" style={{ color }}>
        {prefix}
        {value}
      </span>
    </span>
  );
}
