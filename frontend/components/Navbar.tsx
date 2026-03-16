"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCreatorMe } from "@/lib/hooks";

const WalletMultiButton = dynamic(
  () =>
    import("@solana/wallet-adapter-react-ui").then(
      (mod) => mod.WalletMultiButton
    ),
  { ssr: false }
);

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

const baseNavLinks = [
  { href: "/creators", label: "Creators" },
  { href: "/ipo", label: "IPOs" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/creator", label: "My Creator" },
  { href: "/creator-onboarding/step-1", label: "List Yourself" },
];

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { publicKey } = useWallet();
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
    setMobileOpen(false);
  }, [creatorMe, router]);

  const navLinks = useMemo(() => {
    const links: { href: string; label: string; action?: () => void }[] =
      baseNavLinks.filter((l) => l.href !== "/creator-onboarding/step-1");

    if (!creatorLoading) {
      if (!creatorMe) {
        links.push({ href: "/creator-onboarding/step-1", label: "List Yourself" });
      } else if (creatorMe.offeredPct == null) {
        links.push({ href: "/creator-onboarding/step-1", label: "Continue Application", action: handleContinueOnboarding });
      }
    }

    const walletStr = publicKey?.toBase58();
    if (walletStr && ADMIN_WALLET && walletStr === ADMIN_WALLET) {
      links.push({ href: "/admin", label: "Admin" });
    }
    return links;
  }, [publicKey, creatorMe, creatorLoading, handleContinueOnboarding]);

  return (
    <nav className="sticky top-0 z-50 bg-[#080812]/80 backdrop-blur-xl border-b border-white/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link
            href="/"
            className="text-xl font-bold bg-gradient-to-r from-primary-400 to-accent-400 bg-clip-text text-transparent"
          >
            Creator Economy
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {navLinks.map((link) => {
              const cls = `px-4 py-2 rounded-lg text-sm font-medium transition-all ${pathname?.startsWith(link.href) ? "bg-white/10 text-white" : "text-white/60 hover:text-white hover:bg-white/5"}`;
              return link.action ? (
                <button key={link.href} onClick={link.action} className={cls}>{link.label}</button>
              ) : (
                <Link key={link.href} href={link.href} className={cls}>{link.label}</Link>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <WalletMultiButton />
            <button
              className="md:hidden p-2 text-white/60 hover:text-white"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                {mobileOpen ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                )}
              </svg>
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden pb-4 space-y-1">
            {navLinks.map((link) => {
              const cls = `block px-4 py-2 rounded-lg text-sm font-medium ${pathname?.startsWith(link.href) ? "bg-white/10 text-white" : "text-white/60 hover:text-white hover:bg-white/5"}`;
              return link.action ? (
                <button key={link.href} onClick={link.action} className={`w-full text-left ${cls}`}>{link.label}</button>
              ) : (
                <Link key={link.href} href={link.href} onClick={() => setMobileOpen(false)} className={cls}>{link.label}</Link>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
}
