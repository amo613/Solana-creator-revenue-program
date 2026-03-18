"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMemo, useEffect, useState, useRef, useCallback } from "react";
import { usePortfolioValue, useCountUp, useCreatorMe } from "@/lib/hooks";
import SearchField from "@/components/SearchField";

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

const navLinks = [
    { href: "/creators", label: "Marketplace", icon: "grid_view" },
    { href: "/ipo", label: "IPOs / Live", icon: "trending_up" },
    { href: "/portfolio", label: "Portfolio", icon: "pie_chart" },
    { href: "/leaderboard", label: "Leaderboard", icon: "emoji_events" },
    { href: "/creator", label: "My Creator", icon: "analytics" },
    { href: "/creator-onboarding/step-1", label: "List Yourself", icon: "add_circle" },
];

export default function Sidebar() {
    const pathname = usePathname();
    const router = useRouter();
    const { publicKey } = useWallet();
    const { totalSol, loading: portfolioLoading } = usePortfolioValue();
    const { data: creatorMe, loading: creatorLoading } = useCreatorMe();

    const handleContinueOnboarding = useCallback(() => {
        if (!creatorMe) return;
        localStorage.setItem("onboarding", JSON.stringify({
            handle: creatorMe.handle,
            displayName: creatorMe.displayName,
            creatorId: creatorMe.id,
        }));
        const step = creatorMe.youtubeChannelId ? 3 : 2;
        router.push(`/creator-onboarding/step-${step}`);
    }, [creatorMe, router]);
    const [solUsdPrice, setSolUsdPrice] = useState<number | null>(null);
    const prevTotalRef = useRef<number | null>(null);
    const [trend, setTrend] = useState<"up" | "down" | null>(null);
    const animatedSol = useCountUp(totalSol, 700);

    useEffect(() => {
        if (totalSol === null) return;
        const prev = prevTotalRef.current;
        if (prev !== null && Math.abs(totalSol - prev) > 0.000001) {
            setTrend(totalSol > prev ? "up" : "down");
        }
        prevTotalRef.current = totalSol;
    }, [totalSol]);

    useEffect(() => {
        let controller: AbortController;
        let timeout: ReturnType<typeof setTimeout>;

        const fetchPrice = () => {
            controller = new AbortController();
            fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd", { signal: controller.signal })
                .then((r) => r.json())
                .then((d) => setSolUsdPrice(d?.solana?.usd ?? null))
                .catch(() => {});
            timeout = setTimeout(fetchPrice, 60_000);
        };

        fetchPrice();
        return () => { controller?.abort(); clearTimeout(timeout); };
    }, []);

    const links = useMemo(() => {
        const base: { href: string; label: string; icon: string; action?: () => void }[] =
            navLinks.filter((l) => l.href !== "/creator-onboarding/step-1");

        if (!creatorLoading) {
            if (!creatorMe) {
                base.push({ href: "/creator-onboarding/step-1", label: "List Yourself", icon: "add_circle" });
            } else if (creatorMe.offeredPct == null) {
                base.push({ href: "/creator-onboarding/step-1", label: "Continue Application", icon: "edit_note", action: handleContinueOnboarding });
            }
            // offeredPct is set → already submitted, hide the entry
        }

        if (publicKey && ADMIN_WALLET && publicKey.toBase58() === ADMIN_WALLET) {
            base.push({ href: "/admin", label: "Admin", icon: "shield" });
        }
        return base;
    }, [publicKey, creatorMe, creatorLoading, handleContinueOnboarding]);

    return (
        <aside className="w-64 glass-panel border-r border-card-border flex-shrink-0 flex flex-col z-20 h-full">
            {/* Logo */}
            <div className="px-6 h-16 border-b border-card-border/50 flex items-center shrink-0">
                <Link href="/" className="flex items-center group">
                    <Image
                        src="/Klout-logo.svg"
                        alt="Klout"
                        width={130}
                        height={44}
                        className="object-contain"
                        priority
                        unoptimized
                    />
                </Link>
            </div>

            {/* Search */}
            <div className="px-3 py-3 border-b border-card-border/50">
                <SearchField />
            </div>

            {/* Nav */}
            <nav className="flex-1 py-6 space-y-1 px-3 overflow-y-auto">
                {links.map((link) => {
                    const isActive = pathname === link.href || (pathname?.startsWith(link.href + "/") ?? false);
                    const sharedClass = `relative flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-all group overflow-hidden ${isActive ? "bg-neon-cyan/5 text-neon-cyan" : "text-text-secondary hover:text-white hover:bg-white/5"}`;
                    const sharedStyle = isActive ? { boxShadow: "inset 0 0 20px rgba(0,242,255,0.04)" } : {};
                    const inner = (
                        <>
                            {isActive && (
                                <span
                                    className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-r-full"
                                    style={{ background: "#00f2ff", boxShadow: "0 0 8px #00f2ff, 0 0 18px rgba(0,242,255,0.5)" }}
                                />
                            )}
                            <span
                                className={`material-symbols-outlined mr-3 text-[20px] transition-all ${isActive ? "text-neon-cyan" : "group-hover:text-white/80"}`}
                                style={isActive ? { filter: "drop-shadow(0 0 6px rgba(0,242,255,0.7))" } : {}}
                            >
                                {link.icon}
                            </span>
                            {link.label}
                        </>
                    );
                    return link.action ? (
                        <button key={link.href} onClick={link.action} className={`w-full text-left ${sharedClass}`} style={sharedStyle}>
                            {inner}
                        </button>
                    ) : (
                        <Link key={link.href} href={link.href} className={sharedClass} style={sharedStyle}>
                            {inner}
                        </Link>
                    );
                })}
            </nav>

            {/* Portfolio Value Widget */}
            <div className="p-4 border-t border-card-border/50">
                <div
                    className="rounded-xl p-4 relative overflow-hidden"
                    style={{
                        background: "rgba(18,20,30,0.8)",
                        border: "1px solid rgba(0,242,255,0.12)",
                        boxShadow: "0 0 20px rgba(0,242,255,0.04), inset 0 0 20px rgba(139,92,246,0.04)",
                    }}
                >
                    {/* Corner glow */}
                    <div className="absolute -top-4 -right-4 w-16 h-16 rounded-full bg-neon-purple/20 blur-xl pointer-events-none" />
                    <div className="relative z-10">
                        <p className="text-[10px] text-neon-cyan/60 font-bold uppercase tracking-widest mb-1">Holdings Value</p>
                        <div className="flex items-baseline gap-1.5">
                            <p className="text-xl font-bold text-white font-mono">
                                {!publicKey
                                    ? "— SOL"
                                    : portfolioLoading
                                    ? <span className="animate-pulse text-white/30">···</span>
                                    : animatedSol !== null
                                    ? `${animatedSol.toFixed(3)} SOL`
                                    : "— SOL"}
                            </p>
                            {trend && (
                                <span
                                    className="text-xs font-bold transition-colors"
                                    style={{ color: trend === "up" ? "#00ff88" : "#ef4444" }}
                                >
                                    {trend === "up" ? "▲" : "▼"}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] text-text-secondary mt-1">
                            {animatedSol !== null && solUsdPrice !== null
                                ? `~$${(animatedSol * solUsdPrice).toFixed(2)} USD`
                                : "~$— USD"}
                        </p>
                    </div>
                </div>
            </div>
        </aside>
    );
}
