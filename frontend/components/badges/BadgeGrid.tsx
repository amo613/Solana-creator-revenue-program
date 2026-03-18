"use client";

import { useState } from "react";
import HexBadge, { ALL_BADGE_TYPES, BadgeData, BadgeType } from "./HexBadge";
import BadgeModal from "./BadgeModal";

interface BadgeGridProps {
    earnedBadges: BadgeData[];
    compact?: boolean;
    hideShare?: boolean;
}

export default function BadgeGrid({ earnedBadges, compact = false, hideShare }: BadgeGridProps) {
    const [selected, setSelected] = useState<{ type: BadgeType; data?: BadgeData } | null>(null);

    const earnedMap = new Map(earnedBadges.map((b) => [b.badgeType, b]));

    const sorted = [...ALL_BADGE_TYPES].sort((a, b) => {
        const aE = earnedMap.has(a) ? 0 : 1;
        const bE = earnedMap.has(b) ? 0 : 1;
        return aE - bE;
    });

    if (compact) {
        // Horizontal strip — only show earned + first 2 locked
        const earnedList = sorted.filter((t) => earnedMap.has(t));
        const lockedList = sorted.filter((t) => !earnedMap.has(t)).slice(0, 2);
        const display = [...earnedList, ...lockedList];

        return (
            <>
                <div className="flex items-center gap-4 overflow-x-auto pb-1">
                    {display.map((type) => {
                        const earned = earnedMap.has(type);
                        return (
                            <div key={type} className="flex-shrink-0">
                                <HexBadge
                                    badgeType={type}
                                    earned={earned}
                                    size="md"
                                    showLabel
                                    onClick={() => setSelected({ type, data: earnedMap.get(type) })}
                                />
                            </div>
                        );
                    })}
                    {ALL_BADGE_TYPES.filter((t) => !earnedMap.has(t)).length > 2 && (
                        <div className="flex-shrink-0 flex items-center justify-center w-16 h-16 rounded-full bg-white/5 text-white/30 text-xs font-semibold border border-white/10">
                            +{ALL_BADGE_TYPES.filter((t) => !earnedMap.has(t)).length - 2}
                        </div>
                    )}
                </div>
                {selected && (
                    <BadgeModal
                        badgeType={selected.type}
                        data={selected.data}
                        onClose={() => setSelected(null)}
                        hideShare={hideShare}
                    />
                )}
            </>
        );
    }

    // Full grid view
    return (
        <>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-6">
                {ALL_BADGE_TYPES.map((type) => {
                    const earned = earnedMap.has(type);
                    const data = earnedMap.get(type);
                    return (
                        <div key={type} className="flex flex-col items-center">
                            <HexBadge
                                badgeType={type}
                                earned={earned}
                                size="lg"
                                showLabel
                                onClick={() => setSelected({ type, data })}
                            />
                            {!earned && (
                                <div className="mt-1 text-[9px] text-white/25 text-center leading-tight">
                                    {getProgressHint(type)}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {selected && (
                <BadgeModal
                    badgeType={selected.type}
                    data={selected.data}
                    onClose={() => setSelected(null)}
                />
            )}
        </>
    );
}

function getProgressHint(type: BadgeType): string {
    switch (type) {
        case "EARLY_BACKER": return "Buy in a presale";
        case "DIAMOND_HANDS": return "Hold 90+ days";
        case "WHALE": return "Be a top-10 holder";
        case "DIVIDEND_HUNTER": return "Claim 3+ dividends";
        case "DIVERSIFIED": return "Invest in 5+ creators";
        case "OG": return "Early platform user";
    }
}
