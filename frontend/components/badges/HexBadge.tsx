"use client";

import { useState } from "react";

export type BadgeType =
    | "EARLY_BACKER"
    | "DIAMOND_HANDS"
    | "WHALE"
    | "DIVIDEND_HUNTER"
    | "DIVERSIFIED"
    | "OG";

export interface BadgeData {
    id: string;
    badgeType: BadgeType;
    creatorId?: string | null;
    awardedAt: string;
    metadata?: Record<string, unknown> | null;
}

export const BADGE_CONFIG: Record<
    BadgeType,
    {
        label: string;
        emoji: string;
        description: string;
        gradient: string;
        glowColor: string;
        rimGradient: string;
        animation: string;
    }
> = {
    EARLY_BACKER: {
        label: "Early Backer",
        emoji: "⭐",
        description: "Participated in a creator's presale before IPO",
        gradient: "from-yellow-500 via-amber-400 to-yellow-600",
        glowColor: "rgba(251,191,36,0.6)",
        rimGradient: "from-yellow-300 via-amber-500 to-yellow-700",
        animation: "badge-shimmer",
    },
    DIAMOND_HANDS: {
        label: "Diamond Hands",
        emoji: "💎",
        description: "Held shares for 90+ days without selling",
        gradient: "from-cyan-400 via-blue-500 to-indigo-600",
        glowColor: "rgba(99,179,237,0.6)",
        rimGradient: "from-cyan-300 via-blue-400 to-indigo-500",
        animation: "badge-facets",
    },
    WHALE: {
        label: "Whale",
        emoji: "🐋",
        description: "Top 10 holder of a creator token",
        gradient: "from-indigo-800 via-blue-700 to-yellow-500",
        glowColor: "rgba(99,102,241,0.6)",
        rimGradient: "from-indigo-400 via-blue-600 to-yellow-400",
        animation: "badge-wave",
    },
    DIVIDEND_HUNTER: {
        label: "Dividend Hunter",
        emoji: "💰",
        description: "Claimed dividends in 3+ rounds",
        gradient: "from-green-500 via-emerald-400 to-yellow-500",
        glowColor: "rgba(52,211,153,0.6)",
        rimGradient: "from-green-300 via-emerald-500 to-yellow-400",
        animation: "badge-coin",
    },
    DIVERSIFIED: {
        label: "Diversified",
        emoji: "🌐",
        description: "Investor in 5+ different creators",
        gradient: "from-purple-600 via-violet-500 to-blue-500",
        glowColor: "rgba(139,92,246,0.6)",
        rimGradient: "from-purple-300 via-violet-500 to-blue-400",
        animation: "badge-rotate",
    },
    OG: {
        label: "OG",
        emoji: "👑",
        description: "One of the earliest investors on the platform",
        gradient: "from-gray-900 via-gray-800 to-yellow-600",
        glowColor: "rgba(251,191,36,0.8)",
        rimGradient: "from-yellow-300 via-amber-400 to-yellow-600",
        animation: "badge-crown",
    },
};

// All possible badge types in display order
export const ALL_BADGE_TYPES: BadgeType[] = [
    "EARLY_BACKER",
    "DIAMOND_HANDS",
    "WHALE",
    "DIVIDEND_HUNTER",
    "DIVERSIFIED",
    "OG",
];

interface HexBadgeProps {
    badgeType: BadgeType;
    earned?: boolean;
    size?: "sm" | "md" | "lg";
    onClick?: () => void;
    showLabel?: boolean;
}

export default function HexBadge({
    badgeType,
    earned = true,
    size = "md",
    onClick,
    showLabel = false,
}: HexBadgeProps) {
    const cfg = BADGE_CONFIG[badgeType];

    const sizes = {
        sm: { outer: 52, inner: 40, emoji: "text-xl", font: "text-[9px]" },
        md: { outer: 72, inner: 56, emoji: "text-3xl", font: "text-[10px]" },
        lg: { outer: 96, inner: 76, emoji: "text-4xl", font: "text-xs" },
    }[size];

    return (
        <div
            className="flex flex-col items-center gap-1.5 group"
            style={{ cursor: onClick ? "pointer" : "default" }}
            onClick={onClick}
        >
            <div
                className="relative flex items-center justify-center"
                style={{ width: sizes.outer, height: sizes.outer }}
            >
                {/* Hexagon clip + rim */}
                <svg
                    width={sizes.outer}
                    height={sizes.outer}
                    viewBox="0 0 100 100"
                    className="absolute inset-0"
                    style={{ filter: earned ? `drop-shadow(0 0 8px ${cfg.glowColor})` : "none" }}
                >
                    <defs>
                        <linearGradient id={`rim-${badgeType}`} x1="0%" y1="0%" x2="100%" y2="100%">
                            {earned ? (
                                <>
                                    <stop offset="0%" className={`text-yellow-300`} style={{ stopColor: cfg.glowColor }} />
                                    <stop offset="100%" stopColor="rgba(255,255,255,0.1)" />
                                </>
                            ) : (
                                <>
                                    <stop offset="0%" stopColor="rgba(255,255,255,0.1)" />
                                    <stop offset="100%" stopColor="rgba(255,255,255,0.05)" />
                                </>
                            )}
                        </linearGradient>
                    </defs>
                    {/* Rim hexagon */}
                    <polygon
                        points="50,4 96,27 96,73 50,96 4,73 4,27"
                        fill={`url(#rim-${badgeType})`}
                        opacity={earned ? 1 : 0.2}
                    />
                    {/* Inner hexagon (slightly smaller) */}
                    <polygon
                        points="50,10 90,30 90,70 50,90 10,70 10,30"
                        fill={earned ? "rgba(10,10,20,0.95)" : "rgba(10,10,20,0.6)"}
                    />
                </svg>

                {/* Badge content */}
                <div
                    className="relative z-10 flex items-center justify-center"
                    style={{
                        width: sizes.inner,
                        height: sizes.inner,
                        clipPath: "polygon(50% 4%, 96% 28%, 96% 72%, 50% 96%, 4% 72%, 4% 28%)",
                        background: earned
                            ? `linear-gradient(135deg, var(--badge-c1), var(--badge-c2))`
                            : "rgba(30,30,40,0.8)",
                    }}
                >
                    {earned ? (
                        <span className={`${sizes.emoji} select-none`}>{cfg.emoji}</span>
                    ) : (
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="2">
                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                    )}
                </div>

                {/* Animated glow ring for earned badges */}
                {earned && (
                    <div
                        className="absolute inset-0 rounded-full animate-ping opacity-0 group-hover:opacity-30"
                        style={{
                            background: "transparent",
                            boxShadow: `0 0 20px ${cfg.glowColor}`,
                            borderRadius: 0,
                            clipPath: "polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)",
                            animation: "badgePulse 2.5s ease-in-out infinite",
                        }}
                    />
                )}
            </div>

            {showLabel && (
                <span
                    className={`${sizes.font} font-semibold text-center leading-tight ${earned ? "text-white/80" : "text-white/25"
                        }`}
                    style={{ maxWidth: sizes.outer }}
                >
                    {cfg.label}
                </span>
            )}
        </div>
    );
}
