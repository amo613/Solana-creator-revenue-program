"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

export type RevenueLevel = "NONE" | "VERIFIED" | "ELITE";

interface RevenueVerifiedBadgeProps {
    level: RevenueLevel;
    totalUsdc?: string | null;
    size?: "sm" | "md";
}

const CONFIG = {
    VERIFIED: {
        icon: "✅",
        label: "Revenue Verified",
        bg: "rgba(34,197,94,0.12)",
        border: "rgba(34,197,94,0.3)",
        text: "#4ade80",
    },
    ELITE: {
        icon: "🏆",
        label: "Top Earner",
        bg: "rgba(245,158,11,0.12)",
        border: "rgba(245,158,11,0.3)",
        text: "#fbbf24",
    },
};

function formatUsdcMicro(raw: string | null | undefined): string {
    if (!raw) return "";
    try {
        const n = BigInt(raw);
        const dollars = Number(n) / 1_000_000;
        return dollars >= 1000
            ? `$${(dollars / 1000).toFixed(1)}k`
            : `$${dollars.toFixed(0)}`;
    } catch {
        return "";
    }
}

export default function RevenueVerifiedBadge({
    level,
    totalUsdc,
    size = "sm",
}: RevenueVerifiedBadgeProps) {
    const badgeRef = useRef<HTMLSpanElement>(null);
    const [tipPos, setTipPos] = useState<{ x: number; y: number } | null>(null);

    if (level === "NONE") {
        if (size === "sm") return null;
        return (
            <span
                title="No verified revenue yet"
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    color: "rgba(255,255,255,0.25)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    borderRadius: 6,
                    padding: "2px 7px",
                }}
            >
                ○ Unverified
            </span>
        );
    }

    const cfg = CONFIG[level];
    const totalFormatted = formatUsdcMicro(totalUsdc);
    const tooltip =
        level === "ELITE"
            ? `Elite Creator — (${totalFormatted || "≥$10.000 USDC"}) total verified revenue across funded dividend rounds`
            : `Revenue Verified — has funded at least one dividend round (${totalFormatted || "≥$10.000 USDC"})`;

    function handleMouseEnter() {
        if (!badgeRef.current) return;
        const rect = badgeRef.current.getBoundingClientRect();
        setTipPos({
            x: rect.left + rect.width / 2,
            y: rect.top - 10,
        });
    }

    function handleMouseLeave() {
        setTipPos(null);
    }

    return (
        <>
            <span
                ref={badgeRef}
                onMouseEnter={handleMouseEnter}
                onMouseLeave={handleMouseLeave}
                style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: size === "md" ? 5 : 4,
                    fontSize: size === "md" ? 13 : 11,
                    fontWeight: 600,
                    color: cfg.text,
                    background: cfg.bg,
                    border: `1px solid ${cfg.border}`,
                    borderRadius: 8,
                    padding: size === "md" ? "3px 10px" : "2px 7px",
                    cursor: "default",
                    userSelect: "none",
                    whiteSpace: "nowrap",
                }}
            >
                {cfg.icon} {cfg.label}
                {totalFormatted && size === "md" && (
                    <span style={{ opacity: 0.6, fontWeight: 400, fontSize: 11 }}>
                        · {totalFormatted}
                    </span>
                )}
            </span>

            {/* Tooltip rendered into document.body via portal — escapes all stacking contexts */}
            {tipPos &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        style={{
                            position: "fixed",
                            left: tipPos.x,
                            top: tipPos.y,
                            transform: "translate(-50%, -100%)",
                            background: "rgba(10,10,25,0.97)",
                            border: `1px solid ${cfg.border}`,
                            borderRadius: 8,
                            padding: "8px 12px",
                            fontSize: 12,
                            color: "rgba(255,255,255,0.8)",
                            whiteSpace: "nowrap",
                            zIndex: 99999,
                            boxShadow: `0 4px 20px rgba(0,0,0,0.6), 0 0 12px ${cfg.bg}`,
                            pointerEvents: "none",
                        }}
                    >
                        {tooltip}
                        {/* Arrow */}
                        <div
                            style={{
                                position: "absolute",
                                left: "50%",
                                transform: "translateX(-50%) rotate(45deg)",
                                bottom: -4,
                                width: 8,
                                height: 8,
                                background: "rgba(10,10,25,0.97)",
                                borderRight: `1px solid ${cfg.border}`,
                                borderBottom: `1px solid ${cfg.border}`,
                            }}
                        />
                    </div>,
                    document.body
                )}
        </>
    );
}
