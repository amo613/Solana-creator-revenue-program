"use client";

import { useMemo } from "react";
import { BadgeData, BadgeType, BADGE_CONFIG } from "@/components/badges/HexBadge";

const SCORE_MAP: Partial<Record<BadgeType, number>> = {
  EARLY_BACKER: 25,
  DIAMOND_HANDS: 20,
  WHALE: 20,
  DIVIDEND_HUNTER: 15,
  DIVERSIFIED: 20,
};

interface Props {
  badges: BadgeData[];
}

function ScoreArc({ score }: { score: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  // We use 270° of the circle (¾ arc)
  const arcLength = circumference * 0.75;
  const progress = arcLength * (score / 100);

  return (
    <svg width="140" height="140" viewBox="0 0 140 140" className="drop-shadow-lg">
      <defs>
        <linearGradient id="score-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#d2ff3a" />
          <stop offset="55%" stopColor="#7cf0a0" />
          <stop offset="100%" stopColor="#3ddc97" />
        </linearGradient>
      </defs>
      {/* Track */}
      <circle
        cx="70" cy="70" r={radius}
        fill="none"
        stroke="rgba(255,255,255,0.06)"
        strokeWidth="10"
        strokeDasharray={`${arcLength} ${circumference}`}
        strokeDashoffset="0"
        strokeLinecap="round"
        transform="rotate(135 70 70)"
      />
      {/* Progress */}
      <circle
        cx="70" cy="70" r={radius}
        fill="none"
        stroke="url(#score-gradient)"
        strokeWidth="10"
        strokeDasharray={`${progress} ${circumference}`}
        strokeDashoffset="0"
        strokeLinecap="round"
        transform="rotate(135 70 70)"
        style={{ transition: "stroke-dasharray 0.8s ease" }}
      />
    </svg>
  );
}

function tierLabel(score: number): { label: string; color: string } {
  if (score >= 80) return { label: "Expert Investor", color: "#d2ff3a" };
  if (score >= 60) return { label: "Active Investor", color: "#3ddc97" };
  if (score >= 40) return { label: "Rising Investor", color: "#a3e635" };
  if (score >= 20) return { label: "New Investor", color: "rgba(255,255,255,0.6)" };
  return { label: "Getting Started", color: "rgba(255,255,255,0.3)" };
}

export default function InsiderScore({ badges }: Props) {
  const earnedTypes = useMemo(() => new Set(badges.map((b) => b.badgeType)), [badges]);

  const score = useMemo(() =>
    Math.min(
      100,
      Object.entries(SCORE_MAP).reduce(
        (sum, [type, pts]) => sum + (earnedTypes.has(type as BadgeType) ? pts : 0),
        0
      )
    ),
    [earnedTypes]
  );

  const { label, color } = tierLabel(score);

  const breakdown = Object.entries(SCORE_MAP) as [BadgeType, number][];

  return (
    <div
      className="rounded-2xl overflow-hidden relative"
      style={{ background: "var(--bg-1)", border: "1px solid rgba(210,255,58,0.2)" }}
    >
      {/* Subtle corner glow */}
      <div className="absolute -top-16 -right-16 w-40 h-40 rounded-full blur-3xl pointer-events-none" style={{ background: "rgba(210,255,58,0.08)" }} />

      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06] relative z-10">
        <span
          style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 8px var(--lime)", display: "inline-block", flexShrink: 0 }}
        />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Investor Score</span>
        <span className="ml-auto font-mono font-black text-sm" style={{ color: "var(--lime)" }}>{score} <span className="text-white/20 font-normal text-xs">/ 100</span></span>
      </div>

      <div className="relative z-10 p-5">
        <div className="flex items-center gap-6">
          <div className="relative shrink-0">
            <ScoreArc score={score} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-black tabular-nums leading-none" style={{ color: "var(--lime)" }}>{score}</span>
              <span className="text-white/25 text-[10px] font-semibold uppercase tracking-widest mt-0.5">pts</span>
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm mb-3" style={{ color }}>{label}</p>
            <div className="space-y-2">
              {breakdown.map(([type, pts]) => {
                const earned = earnedTypes.has(type);
                const cfg = BADGE_CONFIG[type];
                return (
                  <div key={type} className="flex items-center gap-2">
                    <span className={`text-base leading-none ${earned ? "" : "opacity-25"}`}>{cfg.emoji}</span>
                    <div
                      className="flex-1 h-1 rounded-full overflow-hidden"
                      style={{ background: "rgba(255,255,255,0.05)" }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: earned ? "100%" : "0%",
                          background: earned ? "linear-gradient(90deg,#d2ff3a,#3ddc97)" : "transparent",
                          boxShadow: earned ? "0 0 6px rgba(210,255,58,0.4)" : "none",
                        }}
                      />
                    </div>
                    <span className={`text-[11px] font-mono tabular-nums w-8 text-right ${earned ? "text-white/60" : "text-white/15"}`}>
                      +{pts}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {score === 0 && (
          <p className="text-white/20 text-xs text-center mt-4">
            Earn badges by trading, holding, and claiming dividends to build your score.
          </p>
        )}
      </div>
    </div>
  );
}
