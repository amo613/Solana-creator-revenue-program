"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useState, useCallback, useEffect, useMemo } from "react";
import { useCreatorMe } from "@/lib/hooks";
import { useAgencyMe, usePendingAgencyInviteCount } from "@/lib/useAgencyMe";

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

// Exchange (stock-market) bottom tabs.
const EXCHANGE_PRIMARY = [
    { href: "/creators", label: "Market", icon: "grid_view" },
    { href: "/ipo", label: "IPOs", icon: "trending_up" },
    { href: "/portfolio", label: "Portfolio", icon: "pie_chart" },
    { href: "/leaderboard", label: "Leaders", icon: "emoji_events" },
];

// Marketplace (brand↔creator) bottom tabs — mirrors the desktop MARKET_LINKS in TopNav.
const MARKETPLACE_PRIMARY = [
    { href: "/marketplace", label: "Discover", icon: "travel_explore" },
    { href: "/marketplace/studio", label: "Studio", icon: "campaign" },
    { href: "/marketplace/my-deals", label: "My Deals", icon: "handshake" },
    { href: "/marketplace/hire", label: "Creators", icon: "groups" },
];

export default function BottomNav() {
    const pathname = usePathname();
    const router = useRouter();
    const { publicKey } = useWallet();
    const { data: creatorMe, loading: creatorLoading } = useCreatorMe();
    const { data: agencyMe, loading: agencyLoading } = useAgencyMe();
    const pendingAgencyInvites = usePendingAgencyInviteCount();
    const [moreOpen, setMoreOpen] = useState(false);

    // Marketplace pages get the marketplace tabs; everything else the exchange tabs.
    const inMarketplace = pathname?.startsWith("/marketplace") ?? false;
    const PRIMARY_LINKS = inMarketplace ? MARKETPLACE_PRIMARY : EXCHANGE_PRIMARY;

    useEffect(() => {
        setMoreOpen(false);
    }, [pathname]);

    const handleContinueOnboarding = useCallback(() => {
        if (!creatorMe) return;
        localStorage.setItem("onboarding", JSON.stringify({
            handle: creatorMe.handle,
            displayName: creatorMe.displayName,
            creatorId: creatorMe.id,
        }));
        const step = creatorMe.youtubeChannelId ? 3 : 2;
        router.push(`/creator-onboarding/step-${step}`);
        setMoreOpen(false);
    }, [creatorMe, router]);

    const moreLinks = useMemo(() => {
        const base: { href?: string; label: string; icon: string; action?: () => void }[] = [];

        if (inMarketplace) {
            // Marketplace overflow: the desktop MARKET_LINKS not in the primary 4 + switch back.
            base.push({ href: "/marketplace/brands", label: "Brands", icon: "storefront" });
            base.push({ href: "/marketplace/inbox", label: "Inbox", icon: "inbox" });
            base.push({ href: "/marketplace/leaderboard", label: "Leaderboard", icon: "emoji_events" });
            // L5: Agency tab visible ONLY when logged in as an agency.
            if (!agencyLoading && agencyMe) {
                base.push({ href: "/marketplace/agency", label: "Agency", icon: "supervisor_account" });
            }
            base.push({ href: "/creators", label: "Exchange", icon: "swap_horiz" });
        } else {
            base.push({ href: "/bundles", label: "Bundles", icon: "inventory_2" });
            base.push({ href: "/whale-watch", label: "Live Feed", icon: "rss_feed" });
            base.push({ href: "/creator", label: "My Creator", icon: "analytics" });
            base.push({ href: "/marketplace", label: "Marketplace", icon: "swap_horiz" });

            if (!creatorLoading) {
                if (!creatorMe) {
                    base.push({ href: "/creator-onboarding/step-1", label: "List Yourself", icon: "add_circle" });
                } else if (creatorMe.offeredPct == null) {
                    base.push({ label: "Continue Application", icon: "edit_note", action: handleContinueOnboarding });
                }
            }
        }

        if (publicKey && ADMIN_WALLET && publicKey.toBase58() === ADMIN_WALLET) {
            base.push({ href: "/admin", label: "Admin", icon: "shield" });
        }

        return base;
    }, [inMarketplace, publicKey, creatorMe, creatorLoading, agencyMe, agencyLoading, handleContinueOnboarding]);

    const isMoreActive = moreLinks.some(
        (l) => l.href && (pathname === l.href || pathname?.startsWith(l.href + "/"))
    );

    return (
        <>
            {/* Backdrop */}
            <div
                className={`fixed inset-0 z-40 md:hidden transition-opacity duration-300 ${moreOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
                style={{ background: "rgba(5,5,7,0.6)", backdropFilter: "blur(2px)" }}
                onClick={() => setMoreOpen(false)}
            />

            {/* More Tray */}
            <div
                className={`fixed left-0 right-0 z-50 md:hidden transition-transform duration-300 ease-out ${moreOpen ? "translate-y-0" : "translate-y-full"}`}
                style={{ bottom: 64 }}
            >
                <div
                    className="mx-3 mb-2 rounded-2xl overflow-hidden"
                    style={{
                        background: "rgba(11, 14, 22, 0.97)",
                        backdropFilter: "blur(28px)",
                        WebkitBackdropFilter: "blur(28px)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        boxShadow: "0 -8px 40px rgba(0,0,0,0.7), 0 0 0 1px rgba(210,255,58,0.05), inset 0 1px 0 rgba(255,255,255,0.05)",
                    }}
                >
                    {/* Drag indicator */}
                    <div className="flex justify-center pt-2.5 pb-1">
                        <div className="w-8 h-1 rounded-full bg-white/15" />
                    </div>

                    <div className="px-2 pb-3">
                        {moreLinks.map((link) => {
                            const isActive = link.href && (pathname === link.href || pathname?.startsWith(link.href + "/"));
                            const sharedClass = `flex items-center gap-3 px-4 py-3.5 rounded-xl transition-all duration-150 ${
                                isActive ? "bg-neon-lime/5" : "active:bg-white/5"
                            }`;
                            const inner = (
                                <>
                                    <span
                                        className="material-symbols-outlined text-[22px] transition-all"
                                        style={
                                            isActive
                                                ? { color: "#d2ff3a", filter: "drop-shadow(0 0 6px rgba(210,255,58,0.7))" }
                                                : { color: "#6B7280" }
                                        }
                                    >
                                        {link.icon}
                                    </span>
                                    <span
                                        className="text-[14px] font-medium"
                                        style={{ color: isActive ? "#d2ff3a" : "#9CA3AF" }}
                                    >
                                        {link.label}
                                    </span>
                                    {isActive && (
                                        <span
                                            className="ml-auto w-1.5 h-1.5 rounded-full"
                                            style={{ background: "#d2ff3a", boxShadow: "0 0 6px #d2ff3a" }}
                                        />
                                    )}
                                </>
                            );

                            return link.action ? (
                                <button
                                    key={link.label}
                                    onClick={link.action}
                                    className={`w-full text-left ${sharedClass}`}
                                >
                                    {inner}
                                </button>
                            ) : (
                                <Link
                                    key={link.href}
                                    href={link.href!}
                                    className={sharedClass}
                                    onClick={() => setMoreOpen(false)}
                                >
                                    {inner}
                                </Link>
                            );
                        })}
                    </div>
                </div>
            </div>

            {/* Bottom Nav Bar */}
            <nav
                className="fixed bottom-0 left-0 right-0 z-50 md:hidden"
                style={{
                    background: "rgba(8, 11, 18, 0.95)",
                    backdropFilter: "blur(24px)",
                    WebkitBackdropFilter: "blur(24px)",
                    borderTop: "1px solid rgba(255,255,255,0.07)",
                    boxShadow: "0 -1px 0 rgba(255,255,255,0.04), 0 -8px 32px rgba(0,0,0,0.5)",
                    paddingBottom: "env(safe-area-inset-bottom)",
                }}
            >
                <div className="flex items-center h-16">
                    {/* Primary 4 */}
                    {PRIMARY_LINKS.map((link) => {
                        // "/marketplace" & "/creators" match exactly so they don't light up
                        // on every sub-route (same rule as the desktop TopNav).
                        const exactOnly = link.href === "/marketplace" || link.href === "/creators";
                        const isActive = exactOnly
                            ? pathname === link.href
                            : pathname === link.href || (pathname?.startsWith(link.href + "/") ?? false);

                        return (
                            <Link
                                key={link.href}
                                href={link.href}
                                className="flex-1 flex flex-col items-center justify-center gap-1 py-2 relative transition-opacity active:opacity-70"
                            >
                                {/* Top indicator line */}
                                <span
                                    className="absolute top-0 left-1/2 -translate-x-1/2 h-[2px] rounded-full transition-all duration-300"
                                    style={{
                                        width: isActive ? 32 : 0,
                                        background: "linear-gradient(90deg, transparent, #d2ff3a, transparent)",
                                        boxShadow: isActive ? "0 0 8px rgba(210,255,58,0.8)" : "none",
                                    }}
                                />

                                {link.href === "/marketplace/my-deals" && pendingAgencyInvites > 0 && (
                                    <span className="absolute" style={{ top: 5, right: "calc(50% - 24px)", minWidth: 15, height: 15, lineHeight: "15px", textAlign: "center", fontSize: 9, fontWeight: 700, borderRadius: 999, background: "#d2ff3a", color: "#07080a", padding: "0 3px", zIndex: 1 }}>
                                        {pendingAgencyInvites}
                                    </span>
                                )}
                                <span
                                    className="material-symbols-outlined text-[22px] transition-all duration-200"
                                    style={
                                        isActive
                                            ? {
                                                  color: "#d2ff3a",
                                                  filter: "drop-shadow(0 0 8px rgba(210,255,58,0.75))",
                                              }
                                            : { color: "#4B5563" }
                                    }
                                >
                                    {link.icon}
                                </span>
                                <span
                                    className="text-[10px] font-medium tracking-wide transition-colors duration-200"
                                    style={{ color: isActive ? "#d2ff3a" : "#4B5563" }}
                                >
                                    {link.label}
                                </span>
                            </Link>
                        );
                    })}

                    {/* More button */}
                    <button
                        className="flex-1 flex flex-col items-center justify-center gap-1 py-2 relative transition-opacity active:opacity-70"
                        onClick={() => setMoreOpen((prev) => !prev)}
                    >
                        <span
                            className="absolute top-0 left-1/2 -translate-x-1/2 h-[2px] rounded-full transition-all duration-300"
                            style={{
                                width: isMoreActive || moreOpen ? 32 : 0,
                                background: "linear-gradient(90deg, transparent, #8B5CF6, transparent)",
                                boxShadow: isMoreActive || moreOpen ? "0 0 8px rgba(139,92,246,0.8)" : "none",
                            }}
                        />
                        <span
                            className="material-symbols-outlined text-[22px] transition-all duration-200"
                            style={
                                moreOpen || isMoreActive
                                    ? {
                                          color: "#8B5CF6",
                                          filter: "drop-shadow(0 0 8px rgba(139,92,246,0.75))",
                                      }
                                    : { color: "#4B5563" }
                            }
                        >
                            {moreOpen ? "close" : "more_horiz"}
                        </span>
                        <span
                            className="text-[10px] font-medium tracking-wide transition-colors duration-200"
                            style={{ color: moreOpen || isMoreActive ? "#8B5CF6" : "#4B5563" }}
                        >
                            More
                        </span>
                    </button>
                </div>
            </nav>
        </>
    );
}
