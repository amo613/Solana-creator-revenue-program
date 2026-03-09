"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMemo } from "react";

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

const navLinks = [
    { href: "/creators", label: "Marketplace", icon: "grid_view" },
    { href: "/ipo", label: "IPOs / Live", icon: "trending_up" },
    { href: "/portfolio", label: "Portfolio", icon: "pie_chart" },
    { href: "/creator", label: "My Creator", icon: "analytics" },
    { href: "/creator-onboarding/step-1", label: "List Yourself", icon: "add_circle" },
];

export default function Sidebar() {
    const pathname = usePathname();
    const { publicKey } = useWallet();

    const links = useMemo(() => {
        const list = [...navLinks];
        if (publicKey && ADMIN_WALLET && publicKey.toBase58() === ADMIN_WALLET) {
            list.push({ href: "/admin", label: "Admin", icon: "shield" });
        }
        return list;
    }, [publicKey]);

    return (
        <aside className="w-64 glass-panel border-r border-card-border flex-shrink-0 flex flex-col z-20 h-full">
            {/* Logo */}
            <div className="px-6 h-16 border-b border-card-border/50 flex items-center shrink-0">
                <Link href="/" className="flex items-start group">
                    <h1 className="text-base font-bold tracking-tight logo-shimmer">
                        CreatorFi<span className="text-white/40 text-[10px] align-top ml-1">PRO</span>
                    </h1>
                </Link>
            </div>

            {/* Nav */}
            <nav className="flex-1 py-6 space-y-1 px-3 overflow-y-auto">
                {links.map((link) => {
                    const isActive = pathname === link.href || (pathname?.startsWith(link.href + "/") ?? false);
                    return (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={`relative flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-all group overflow-hidden ${isActive
                                ? "bg-neon-cyan/5 text-neon-cyan"
                                : "text-text-secondary hover:text-white hover:bg-white/5"
                                }`}
                            style={isActive ? { boxShadow: "inset 0 0 20px rgba(0,242,255,0.04)" } : {}}
                        >
                            {/* Active left-border glow */}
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
                        </Link>
                    );
                })}
            </nav>

            {/* Portfolio Balance Widget */}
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
                        <p className="text-[10px] text-neon-cyan/60 font-bold uppercase tracking-widest mb-1">Portfolio Balance</p>
                        <p className="text-xl font-bold text-white font-mono">0.00 SOL</p>
                        <p className="text-[10px] text-text-secondary mt-1">~$0.00 USD</p>
                    </div>
                </div>
            </div>
        </aside>
    );
}
