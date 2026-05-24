"use client";

import { useMemo } from "react";
import Link from "next/link";
import type { CalendarRound } from "@/lib/api";
import type { EnrichedPosition } from "@/lib/portfolio";

interface Props {
  positions: EnrichedPosition[];
  totalDividendsUsd: number;
  rounds: CalendarRound[];
  loading: boolean;
}

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  FUNDED: { label: "Claimable", color: "var(--up)", bg: "rgba(61,220,151,0.1)" },
  SNAPSHOT_DONE: { label: "Snapshot", color: "#22d3ee", bg: "rgba(34,211,238,0.1)" },
  VERIFIED: { label: "Verified", color: "var(--lime)", bg: "rgba(210,255,58,0.1)" },
  PENDING: { label: "Scheduled", color: "var(--ink-2)", bg: "rgba(255,255,255,0.05)" },
  CLAIM_EXPIRED: { label: "Expired", color: "var(--down)", bg: "rgba(255,90,106,0.08)" },
};

function usd(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function roundDate(r: CalendarRound): number {
  const d = r.claimStartAt ?? r.fundedAt ?? r.periodEnd;
  return d ? new Date(d).getTime() : 0;
}

export default function DividendsPanel({ positions, totalDividendsUsd, rounds, loading }: Props) {
  // Real per-creator claimed totals (from trading stats)
  const claimed = useMemo(
    () =>
      positions
        .filter((p) => p.dividendsUsd > 0)
        .map((p) => ({
          handle: p.creator?.handle ?? null,
          name: p.creator?.displayName ?? p.mint.slice(0, 6),
          amount: p.dividendsUsd,
        }))
        .sort((a, b) => b.amount - a.amount),
    [positions]
  );

  // Upcoming / claimable rounds for held creators, soonest first
  const upcoming = useMemo(() => {
    const now = Date.now();
    return [...rounds]
      .filter((r) => r.status !== "CLAIM_EXPIRED")
      .filter((r) => {
        const claimEnd = r.claimEndAt ? new Date(r.claimEndAt).getTime() : Infinity;
        return claimEnd >= now;
      })
      .sort((a, b) => roundDate(a) - roundDate(b))
      .slice(0, 6);
  }, [rounds]);

  return (
    <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
      {/* ── Claimed dividends ─────────────────────────────────────── */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
        <div className="flex items-center gap-2 px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
          <span className="w-2 h-2 rounded-full" style={{ background: "#fbbf24" }} />
          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Claimed Dividends</span>
          <span className="ml-auto font-mono text-sm font-bold" style={{ color: "#fbbf24" }}>{usd(totalDividendsUsd)}</span>
        </div>

        {claimed.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm mb-1" style={{ color: "var(--ink-2)" }}>No dividends claimed yet</p>
            <p className="text-[11px]" style={{ color: "var(--ink-3)" }}>USDC dividends you claim will be tracked here</p>
          </div>
        ) : (
          <div>
            {claimed.map((c) => (
              <div
                key={c.handle ?? c.name}
                className="flex items-center gap-3 px-5 py-3.5 border-t transition-colors"
                style={{ borderColor: "var(--line-1)" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <div className="flex-1 min-w-0">
                  {c.handle ? (
                    <Link href={`/creators/${encodeURIComponent(c.handle)}/dividends`} className="text-sm font-semibold text-white hover:opacity-80 transition-opacity">
                      {c.name}
                    </Link>
                  ) : (
                    <span className="text-sm" style={{ color: "var(--ink-1)" }}>{c.name}</span>
                  )}
                  {c.handle && <div className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>${c.handle.toUpperCase()}</div>}
                </div>
                <span className="font-mono text-sm tabular-nums" style={{ color: "#fbbf24" }}>+{usd(c.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Dividend schedule ─────────────────────────────────────── */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
        <div className="flex items-center gap-2 px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Dividend Schedule</span>
          <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>{upcoming.length} upcoming</span>
        </div>

        {loading ? (
          <div className="px-5 py-12 text-center text-sm" style={{ color: "var(--ink-3)" }}>Loading…</div>
        ) : upcoming.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm mb-1" style={{ color: "var(--ink-2)" }}>No scheduled rounds</p>
            <p className="text-[11px]" style={{ color: "var(--ink-3)" }}>Hold creator tokens to see their dividend schedules</p>
          </div>
        ) : (
          <div>
            {upcoming.map((r) => {
              const s = STATUS[r.status] ?? STATUS.PENDING;
              const date = roundDate(r);
              return (
                <div key={r.id} className="flex items-center gap-3 px-5 py-3.5 border-t" style={{ borderColor: "var(--line-1)" }}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      {r.creatorHandle ? (
                        <Link href={`/creators/${encodeURIComponent(r.creatorHandle)}/dividends`} className="text-sm font-semibold text-white truncate hover:opacity-80 transition-opacity">
                          {r.creatorDisplayName ?? `@${r.creatorHandle}`}
                        </Link>
                      ) : (
                        <span className="text-sm" style={{ color: "var(--ink-2)" }}>Unknown</span>
                      )}
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ color: s.color, background: s.bg }}>
                        {s.label}
                      </span>
                    </div>
                    <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                      Q{r.quarter} {r.year}
                      {date > 0 && ` · ${new Date(date).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                    </span>
                  </div>
                  {r.totalPayoutUsdc && (
                    <span className="font-mono text-sm tabular-nums" style={{ color: "#fbbf24" }}>
                      {usd(Number(r.totalPayoutUsdc) / 1_000_000)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
