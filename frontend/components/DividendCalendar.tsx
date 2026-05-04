"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import { CalendarRound } from "@/lib/api";

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const STATUS_COLORS: Record<string, { bg: string; border: string; text: string; dot: string }> = {
  FUNDED: { bg: "rgba(0,255,136,0.08)", border: "rgba(0,255,136,0.3)", text: "#00ff88", dot: "#00ff88" },
  SNAPSHOT_DONE: { bg: "rgba(0,242,255,0.08)", border: "rgba(0,242,255,0.3)", text: "#00f2ff", dot: "#00f2ff" },
  VERIFIED: { bg: "rgba(139,92,246,0.08)", border: "rgba(139,92,246,0.3)", text: "#8B5CF6", dot: "#8B5CF6" },
  PENDING: { bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.1)", text: "rgba(255,255,255,0.4)", dot: "rgba(255,255,255,0.3)" },
  CLAIM_EXPIRED: { bg: "rgba(239,68,68,0.06)", border: "rgba(239,68,68,0.2)", text: "#f87171", dot: "#f87171" },
};

// Deterministic color for each creator based on handle
function creatorColor(handle: string): string {
  let h = 0;
  for (let i = 0; i < handle.length; i++) h = (h * 31 + handle.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360}, 70%, 55%)`;
}

interface DividendCalendarProps {
  rounds: CalendarRound[];
  loading: boolean;
}

export default function DividendCalendar({ rounds, loading }: DividendCalendarProps) {
  const now = new Date();
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  // When rounds load, jump to the month with the nearest event
  useEffect(() => {
    if (rounds.length === 0) return;
    const allDates = rounds.flatMap((r) =>
      [r.claimStartAt, r.fundedAt, r.periodStart, r.claimEndAt].filter(Boolean) as string[]
    ).map((d) => new Date(d));
    if (allDates.length === 0) return;
    // Prefer the closest future date; fall back to the most recent past date
    const future = allDates.filter((d) => d >= now).sort((a, b) => a.getTime() - b.getTime());
    const target = future.length > 0 ? future[0] : allDates.sort((a, b) => b.getTime() - a.getTime())[0];
    setViewMonth(target.getMonth());
    setViewYear(target.getFullYear());
    setSelectedDay(null);
  // Only run when rounds data first arrives (length change)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rounds.length]);

  // Build map: day number -> rounds that fall on that day (using claimStartAt or periodStart)
  const dayRoundMap = useMemo(() => {
    const map = new Map<number, CalendarRound[]>();
    for (const r of rounds) {
      // Use multiple relevant dates
      const dates = [r.claimStartAt, r.claimEndAt, r.fundedAt, r.periodStart, r.periodEnd].filter(Boolean) as string[];
      for (const dateStr of dates) {
        const d = new Date(dateStr);
        if (d.getMonth() === viewMonth && d.getFullYear() === viewYear) {
          const day = d.getDate();
          if (!map.has(day)) map.set(day, []);
          // Avoid duplicate round on same day
          const existing = map.get(day)!;
          if (!existing.find((x) => x.id === r.id)) {
            existing.push(r);
          }
        }
      }
    }
    return map;
  }, [rounds, viewMonth, viewYear]);

  // Calendar grid math
  const firstDay = new Date(viewYear, viewMonth, 1);
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  // getDay(): 0=Sun, adjust so Mon=0
  const startOffset = (firstDay.getDay() + 6) % 7;

  const prevMonth = () => {
    if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); }
    else setViewMonth((m) => m - 1);
    setSelectedDay(null);
  };
  const nextMonth = () => {
    if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); }
    else setViewMonth((m) => m + 1);
    setSelectedDay(null);
  };

  const isToday = (day: number) =>
    day === now.getDate() && viewMonth === now.getMonth() && viewYear === now.getFullYear();

  const selectedRounds = selectedDay != null ? (dayRoundMap.get(selectedDay) ?? []) : [];

  if (loading) {
    return (
      <div className="rounded-2xl p-8 text-center" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.15)" }}>
        <div className="animate-pulse text-white/30 text-sm">Loading dividend calendar...</div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Calendar card */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.15)" }}>
        {/* Header with month nav */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
          <button onClick={prevMonth} className="text-white/40 hover:text-white transition p-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <h3 className="text-sm font-bold text-white/80 tracking-wide">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </h3>
          <button onClick={nextMonth} className="text-white/40 hover:text-white transition p-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        </div>

        {/* Day names */}
        <div className="grid grid-cols-7 px-4 pt-3">
          {DAY_NAMES.map((d) => (
            <div key={d} className="text-center text-[9px] font-bold uppercase tracking-widest text-white/20 pb-2">{d}</div>
          ))}
        </div>

        {/* Day grid */}
        <div className="grid grid-cols-7 px-4 pb-4 gap-y-1">
          {/* Empty cells for offset */}
          {Array.from({ length: startOffset }).map((_, i) => <div key={`empty-${i}`} />)}

          {Array.from({ length: daysInMonth }).map((_, i) => {
            const day = i + 1;
            const events = dayRoundMap.get(day);
            const hasEvents = events && events.length > 0;
            const today = isToday(day);
            const isSelected = selectedDay === day;

            return (
              <button
                key={day}
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-lg transition-all ${
                  isSelected ? "ring-1 ring-amber-400/50" : ""
                } ${today ? "text-amber-400 font-bold" : "text-white/50"} ${
                  hasEvents ? "hover:bg-white/5 cursor-pointer" : "cursor-default"
                }`}
                style={isSelected ? { background: "rgba(251,191,36,0.08)" } : {}}
              >
                <span className="text-xs">{day}</span>
                {hasEvents && (
                  <div className="flex gap-0.5 mt-0.5">
                    {events.slice(0, 3).map((r) => (
                      <span
                        key={r.id}
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: r.creatorHandle ? creatorColor(r.creatorHandle) : "#fbbf24" }}
                      />
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected day detail */}
      {selectedDay != null && selectedRounds.length > 0 && (
        <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.12)" }}>
          <div className="px-4 py-3 border-b border-white/[0.06]">
            <span className="text-[10px] font-bold uppercase tracking-widest text-amber-400/50">
              {MONTH_NAMES[viewMonth]} {selectedDay}, {viewYear}
            </span>
          </div>
          <div className="divide-y divide-white/[0.04]">
            {selectedRounds.map((r) => {
              const sc = STATUS_COLORS[r.status] ?? STATUS_COLORS.PENDING;
              return (
                <div key={r.id} className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors">
                  {/* Creator dot */}
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ background: r.creatorHandle ? creatorColor(r.creatorHandle) : "#fbbf24" }}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      {r.creatorHandle ? (
                        <Link
                          href={`/creators/${r.creatorHandle}/dividends`}
                          className="text-sm font-semibold text-white hover:text-amber-300 transition-colors truncate"
                        >
                          {r.creatorDisplayName ?? `@${r.creatorHandle}`}
                        </Link>
                      ) : (
                        <span className="text-sm text-white/50">Unknown Creator</span>
                      )}
                      <span
                        className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                        style={{ background: sc.bg, border: `1px solid ${sc.border}`, color: sc.text }}
                      >
                        {r.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="text-[10px] text-white/30 font-mono">
                      Q{r.quarter} {r.year}
                      {r.totalPayoutUsdc && (
                        <span className="ml-2 text-amber-400/60">
                          ${(Number(r.totalPayoutUsdc) / 1_000_000).toFixed(2)} USDC
                        </span>
                      )}
                    </div>
                  </div>

                  {r.creatorHandle && (
                    <Link
                      href={`/creators/${r.creatorHandle}/dividends`}
                      className="text-[10px] font-bold px-3 py-1.5 rounded-lg transition-all flex-shrink-0"
                      style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)", color: "#fbbf24" }}
                    >
                      View
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Empty state */}
      {rounds.length === 0 && (
        <div className="rounded-xl text-center py-10" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(255,255,255,0.06)" }}>
          <p className="text-white/30 text-sm mb-2">No dividend rounds found</p>
          <p className="text-white/15 text-xs">Hold creator tokens to see their dividend schedules here</p>
        </div>
      )}

      {/* Legend */}
      {rounds.length > 0 && (
        <div className="flex flex-wrap gap-3 px-1">
          {[...new Map(rounds.filter((r) => r.creatorHandle).map((r) => [r.creatorHandle, r])).values()].map((r) => (
            <div key={r.creatorHandle} className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ background: creatorColor(r.creatorHandle!) }} />
              <span className="text-[10px] text-white/30">@{r.creatorHandle}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
