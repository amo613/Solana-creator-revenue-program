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
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="50%" stopColor="#8b5cf6" />
          <stop offset="100%" stopColor="#22d3ee" />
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
  if (score >= 80) return { label: "Expert Investor", color: "text-accent-cyan" };
  if (score >= 60) return { label: "Active Investor", color: "text-neon-purple" };
  if (score >= 40) return { label: "Rising Investor", color: "text-neon-blue" };
  if (score >= 20) return { label: "New Investor", color: "text-white/60" };
  return { label: "Getting Started", color: "text-white/30" };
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
    <div className="glass-panel rounded-2xl p-6 relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-neon-blue/5 via-transparent to-neon-purple/5 pointer-events-none" />

      <div className="relative z-10">
        <h3 className="text-white font-bold text-lg mb-5">Insider Score</h3>

        <div className="flex items-center gap-6">
          {/* Gauge */}
          <div className="relative shrink-0">
            <ScoreArc score={score} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-black text-white tabular-nums leading-none">{score}</span>
              <span className="text-white/30 text-[10px] font-semibold uppercase tracking-widest mt-0.5">/ 100</span>
            </div>
          </div>

          {/* Breakdown */}
          <div className="flex-1 min-w-0">
            <p className={`font-bold text-sm mb-3 ${color}`}>{label}</p>
            <div className="space-y-2">
              {breakdown.map(([type, pts]) => {
                const earned = earnedTypes.has(type);
                const cfg = BADGE_CONFIG[type];
                return (
                  <div key={type} className="flex items-center gap-2">
                    <span className={`text-base leading-none ${earned ? "" : "opacity-25"}`}>{cfg.emoji}</span>
                    <div className="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: earned ? "100%" : "0%",
                          background: earned ? "linear-gradient(90deg,#3b82f6,#8b5cf6)" : "transparent",
                        }}
                      />
                    </div>
                    <span className={`text-[11px] font-mono tabular-nums w-8 text-right ${earned ? "text-white/70" : "text-white/20"}`}>
                      +{pts}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {score === 0 && (
          <p className="text-white/25 text-xs text-center mt-4">
            Earn badges by trading, holding, and claiming dividends to build your score.
          </p>
        )}
      </div>
    </div>
  );
}
