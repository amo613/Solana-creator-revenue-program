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
            <div className="px-6 h-[96px] border-b border-card-border/50 flex items-center shrink-0">
                <Link href="/" className="flex items-start">
                    <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-neon-blue to-neon-purple tracking-tight">
                        CreatorFi<span className="text-white text-xs align-top ml-1 opacity-50">PRO</span>
                    </h1>
                </Link>
            </div>

            <nav className="flex-1 py-6 space-y-2 px-3 overflow-y-auto">
                {links.map((link) => {
                    const isActive = pathname?.startsWith(link.href) && (link.href !== "/" || pathname === "/");
                    return (
                        <Link
                            key={link.href}
                            href={link.href}
                            className={`flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-all group ${isActive
                                ? "bg-white/5 text-neon-blue"
                                : "text-text-secondary hover:text-white hover:bg-white/5"
                                }`}
                        >
                            {/* Fallback to simple text icons if material symbols aren't loaded yet, though we should load them in layout */}
                            <span className="material-symbols-outlined mr-3 text-[20px]" style={{ fontFamily: "Material Symbols Outlined" }}>
                                {link.icon}
                            </span>
                            {link.label}
                        </Link>
                    );
                })}
            </nav>

            {/* Dummy Balance Widget */}
            <div className="p-4 border-t border-card-border/50">
                <div className="bg-gradient-to-br from-indigo-900/40 to-purple-900/40 rounded-xl p-4 border border-white/5 relative overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-r from-neon-blue/10 to-neon-purple/10 opacity-50"></div>
                    <div className="relative z-10">
                        <p className="text-xs text-indigo-300 font-medium mb-1">Portfolio Balance</p>
                        <p className="text-xl font-bold text-white">0.00 SOL</p>
                        <p className="text-[10px] text-text-secondary mt-1">~$0.00 USD</p>
                    </div>
                </div>
            </div>
        </aside>
    );
}
