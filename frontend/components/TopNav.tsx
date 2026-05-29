"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useEffect, useState, useCallback, useMemo } from "react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import dynamic from "next/dynamic";
import { useCreatorMe, usePortfolioValue } from "@/lib/hooks";
import SearchField from "@/components/SearchField";

const WalletMultiButton = dynamic(
  () => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton),
  { ssr: false }
);

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

type NavItem = { href?: string; label: string; action?: () => void };

const NAV_LINKS: NavItem[] = [
  { href: "/creators",   label: "Creators"    },
  { href: "/ipo",        label: "IPOs"        },
  { href: "/leaderboard",label: "Leaderboard" },
  { href: "/portfolio",  label: "Portfolio"   },
  { href: "/creator",    label: "My Creator"  },
];

export default function TopNav() {
  const pathname  = usePathname();
  const router    = useRouter();
  const { publicKey }    = useWallet();
  const { connection }   = useConnection();
  const { data: creatorMe, loading: creatorLoading } = useCreatorMe();
  const { totalSol } = usePortfolioValue();
  const [balance, setBalance] = useState<number | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  /* SOL wallet balance */
  useEffect(() => {
    if (!publicKey) { setBalance(null); return; }
    connection.getBalance(publicKey).then((l) => setBalance(l / LAMPORTS_PER_SOL)).catch(() => {});
    const id = connection.onAccountChange(publicKey, (info) => setBalance(info.lamports / LAMPORTS_PER_SOL));
    return () => { connection.removeAccountChangeListener(id); };
  }, [publicKey, connection]);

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

  /* Dynamic links (admin + creator onboarding) */
  const extraLinks = useMemo(() => {
    const out: { href?: string; label: string; action?: () => void }[] = [];
    if (!creatorLoading) {
      if (!creatorMe) {
        out.push({ href: "/creator-onboarding/step-1", label: "List Yourself" });
      } else if (creatorMe.offeredPct == null) {
        out.push({ label: "Continue Application", action: handleContinueOnboarding });
      }
    }
    const walletStr = publicKey?.toBase58();
    if (walletStr && ADMIN_WALLET && walletStr === ADMIN_WALLET) {
      out.push({ href: "/admin", label: "Admin" });
    }
    return out;
  }, [publicKey, creatorMe, creatorLoading, handleContinueOnboarding]);

  const allLinks: NavItem[] = [...NAV_LINKS, ...extraLinks];

  function isActive(href?: string) {
    if (!href) return false;
    return pathname === href || (pathname?.startsWith(href + "/") ?? false);
  }

  return (
    <header
      className="fixed top-0 left-0 right-0 z-50 h-14 flex items-center px-4 sm:px-6"
      style={{
        background: "rgba(7,8,10,0.92)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        borderBottom: "1px solid rgba(255,255,255,0.07)",
      }}
    >
      {/* Logo */}
      <Link href="/" className="flex-shrink-0 mr-6">
        <Image
          src="/Klout-logo.svg"
          alt="Klout"
          width={110}
          height={36}
          className="object-contain"
          priority
          unoptimized
        />
      </Link>

      {/* Desktop nav links */}
      <nav className="hidden md:flex items-center gap-1 mr-4">
        {allLinks.map((link) => {
          const active = isActive(link.href);
          const cls = `px-3 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-150 ${
            active
              ? "text-white"
              : "text-white/45 hover:text-white/80 hover:bg-white/5"
          }`;
          const style = active
            ? { color: "var(--lime)", background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.15)" }
            : {};

          return link.action ? (
            <button key={link.label} onClick={link.action} className={cls} style={style}>
              {link.label}
            </button>
          ) : (
            <Link key={link.href} href={link.href!} className={cls} style={style}>
              {link.label}
            </Link>
          );
        })}
      </nav>

      {/* More dropdown (Whale Watch + Bundles) */}
      <div className="hidden md:block relative">
        <button
          onClick={() => setMoreOpen((o) => !o)}
          className={`px-3 py-1.5 rounded-lg text-[13px] font-medium transition-all ${moreOpen ? "text-white bg-white/5" : "text-white/45 hover:text-white/80 hover:bg-white/5"}`}
          aria-label="More"
        >
          •••
        </button>
        {moreOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
            <div
              className="absolute top-full left-0 mt-1.5 w-48 rounded-xl py-1.5 z-50"
              style={{
                background: "rgba(7,8,10,0.98)",
                backdropFilter: "blur(20px)",
                border: "1px solid rgba(255,255,255,0.08)",
                boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
              }}
            >
              <Link
                href="/whale-watch"
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2.5 text-[13px] text-white/50 hover:text-white hover:bg-white/5 transition-all rounded-lg mx-1"
              >
                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 animate-pulse" style={{ background: "#3ddc97" }} />
                Whale Watch
              </Link>
              <Link
                href="/bundles"
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2.5 text-[13px] text-white/50 hover:text-white hover:bg-white/5 transition-all rounded-lg mx-1"
              >
                <span className="material-symbols-outlined text-[14px] flex-shrink-0" style={{ color: "var(--lime)" }}>package_2</span>
                Bundles
              </Link>
              {publicKey && (
                <Link
                  href="/settings"
                  onClick={() => setMoreOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2.5 text-[13px] text-white/50 hover:text-white hover:bg-white/5 transition-all rounded-lg mx-1"
                >
                  <span className="material-symbols-outlined text-[14px] flex-shrink-0" style={{ color: "var(--ink-2)" }}>settings</span>
                  Settings
                </Link>
              )}
            </div>
          </>
        )}
      </div>

      {/* Search — grows to fill middle */}
      <div className="hidden md:block flex-1 max-w-xs mr-4">
        <SearchField />
      </div>

      {/* Right: portfolio value + wallet */}
      <div className="ml-auto flex items-center gap-3">
        {/* Portfolio value pill (desktop only) */}
        {publicKey && totalSol !== null && (
          <div
            className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-mono"
            style={{
              background: "rgba(210,255,58,0.06)",
              border: "1px solid rgba(210,255,58,0.14)",
              color: "rgba(210,255,58,0.8)",
            }}
          >
            <span className="text-[9px] uppercase tracking-widest font-bold text-white/25 mr-1">Portfolio</span>
            {totalSol.toFixed(3)} SOL
          </div>
        )}

        {/* Wallet balance (subtle, desktop) */}
        {balance !== null && (
          <span className="hidden sm:block text-[12px] font-mono text-white/35">
            {balance.toFixed(2)} SOL
          </span>
        )}

        <WalletMultiButton />

        {/* Mobile hamburger */}
        <button
          className="md:hidden p-2 rounded-lg text-white/50 hover:text-white/80 hover:bg-white/5 transition-all"
          onClick={() => setMobileOpen((o) => !o)}
          aria-label="Toggle menu"
        >
          {mobileOpen ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          )}
        </button>
      </div>

      {/* Mobile dropdown */}
      {mobileOpen && (
        <div
          className="absolute top-full left-0 right-0 z-50 md:hidden"
          style={{
            background: "rgba(7,8,10,0.98)",
            backdropFilter: "blur(24px)",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
            boxShadow: "0 8px 40px rgba(0,0,0,0.6)",
          }}
        >
          <div className="px-4 py-3 border-b border-white/[0.06]">
            <SearchField />
          </div>
          <nav className="px-3 py-2 space-y-0.5 pb-3">
            {allLinks.map((link) => {
              const active = isActive(link.href);
              const cls = `flex items-center px-4 py-3 rounded-xl text-[14px] font-medium transition-all ${
                active ? "" : "text-white/50 hover:text-white hover:bg-white/5"
              }`;
              const style = active
                ? { color: "var(--lime)", background: "rgba(210,255,58,0.07)" }
                : {};

              return link.action ? (
                <button key={link.label} onClick={link.action} className={`w-full text-left ${cls}`} style={style}>
                  {link.label}
                </button>
              ) : (
                <Link key={link.href} href={link.href!} className={cls} style={style} onClick={() => setMobileOpen(false)}>
                  {link.label}
                </Link>
              );
            })}
            {/* Whale Watch + Bundles */}
            <div className="border-t border-white/[0.05] pt-1.5 mt-1.5">
              <Link href="/whale-watch" onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 px-4 py-3 rounded-xl text-[14px] font-medium text-white/50 hover:text-white hover:bg-white/5 transition-all">
                <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 animate-pulse" style={{ background: "#3ddc97" }} />
                Whale Watch
              </Link>
              <Link href="/bundles" onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2.5 px-4 py-3 rounded-xl text-[14px] font-medium text-white/50 hover:text-white hover:bg-white/5 transition-all">
                <span className="material-symbols-outlined text-[14px] flex-shrink-0" style={{ color: "var(--lime)" }}>package_2</span>
                Bundles
              </Link>
              {publicKey && (
                <Link href="/settings" onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-3 rounded-xl text-[14px] font-medium text-white/50 hover:text-white hover:bg-white/5 transition-all">
                  <span className="material-symbols-outlined text-[14px] flex-shrink-0" style={{ color: "var(--ink-2)" }}>settings</span>
                  Settings
                </Link>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
