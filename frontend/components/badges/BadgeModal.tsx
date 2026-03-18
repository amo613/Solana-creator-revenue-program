"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import HexBadge, { BADGE_CONFIG, BadgeData, BadgeType } from "./HexBadge";

interface BadgeModalProps {
    badgeType: BadgeType;
    data?: BadgeData;
    onClose: () => void;
    hideShare?: boolean;
}

export default function BadgeModal({ badgeType, data, onClose, hideShare }: BadgeModalProps) {
    const cfg = BADGE_CONFIG[badgeType];
    const earned = !!data;
    const [mounted, setMounted] = useState(false);

    useEffect(() => { setMounted(true); }, []);

    // Close on Escape
    useEffect(() => {
        const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        window.addEventListener("keydown", handler);
        return () => window.removeEventListener("keydown", handler);
    }, [onClose]);

    function handleShare() {
        const text = earned
            ? `I just earned the "${cfg.label}" badge on the creator equity platform! ${cfg.emoji} #Web3 #CreatorEconomy`
            : `Working towards the "${cfg.label}" badge — ${cfg.description} #Web3`;
        const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(url, "_blank", "noopener");
    }

    const modal = (
        <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
            onClick={onClose}
        >
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/80 backdrop-blur-md" />

            {/* Modal */}
            <div
                className="relative z-10 w-full max-w-sm rounded-2xl border border-white/10 overflow-hidden"
                style={{
                    background: "rgba(8,8,20,0.98)",
                    boxShadow: earned ? `0 0 60px ${cfg.glowColor}, 0 0 0 1px rgba(255,255,255,0.08)` : undefined,
                }}
                onClick={(e) => e.stopPropagation()}
            >
                {/* Glow header */}
                <div
                    className="h-2 w-full"
                    style={{
                        background: earned
                            ? `linear-gradient(90deg, ${cfg.glowColor}, transparent, ${cfg.glowColor})`
                            : "rgba(255,255,255,0.06)",
                    }}
                />

                <div className="p-8 flex flex-col items-center text-center gap-4">
                    {/* Badge */}
                    <div className={earned ? "animate-[badgeFloat_3s_ease-in-out_infinite]" : ""}>
                        <HexBadge badgeType={badgeType} earned={earned} size="lg" />
                    </div>

                    {/* Info */}
                    <div>
                        <h2 className="text-xl font-bold mb-1">{cfg.label}</h2>
                        <p className="text-white/50 text-sm">{cfg.description}</p>
                    </div>

                    {/* Awarded date */}
                    {earned && data?.awardedAt && (
                        <div className="text-xs text-white/30 bg-white/5 px-3 py-1.5 rounded-full">
                            Earned {new Date(data.awardedAt).toLocaleDateString("de-DE", {
                                day: "2-digit", month: "short", year: "numeric",
                            })}
                        </div>
                    )}

                    {/* Locked state progress hint */}
                    {!earned && (
                        <div className="text-xs text-white/30 bg-white/5 px-4 py-2 rounded-xl border border-white/5">
                            🔒 Not yet unlocked
                        </div>
                    )}

                    {/* Future NFT hint */}
                    <p className="text-[10px] text-white/20 leading-relaxed">
                        Badges werden in Zukunft als cNFTs auf Solana mintbar sein
                    </p>

                    <div className="flex gap-3 w-full">
                        {earned && !hideShare && (
                            <button
                                onClick={handleShare}
                                className="flex-1 btn-primary text-sm py-2.5 flex items-center justify-center gap-2"
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.707l7.73-8.835L1.254 2.25H8.08l4.26 5.632zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                                </svg>
                                Auf X teilen
                            </button>
                        )}
                        <button
                            onClick={onClose}
                            className="flex-1 btn-secondary text-sm py-2.5"
                        >
                            Schließen
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );

    // Portal to document.body so the modal escapes any overflow-hidden / stacking context
    if (!mounted) return null;
    return createPortal(modal, document.body);
}
