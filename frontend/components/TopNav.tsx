"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useEffect, useState, useCallback, useMemo } from "react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { usePrivy } from "@privy-io/react-auth";
import { useAuth, useCreatorMe, usePortfolioValue } from "@/lib/hooks";
import { useAgencyMe, usePendingAgencyInviteCount } from "@/lib/useAgencyMe";
import SearchField from "@/components/SearchField";

const ADMIN_WALLET = process.env.NEXT_PUBLIC_ADMIN_WALLET || "";

type NavItem = { href?: string; label: string; action?: () => void };

const NAV_LINKS: NavItem[] = [
  { href: "/creators",   label: "Creators"    },
  // Marketplace is reached via the dedicated ⇄ world-switch button (not a buried nav link)
  { href: "/ipo",        label: "IPOs"        },
  { href: "/leaderboard",label: "Leaderboard" },
  { href: "/portfolio",  label: "Portfolio"   },
  { href: "/creator",    label: "My Creator"  },
];

export default function TopNav() {
  const pathname  = usePathname();
  const router    = useRouter();
  const { publicKey, disconnect } = useWallet();
  const { connection }   = useConnection();
  const { ready: privyReady, authenticated: privyAuthed, login: privyLogin, logout: privyLogout } = usePrivy();
  const { logout: backendLogout } = useAuth();
  const { data: creatorMe, loading: creatorLoading } = useCreatorMe();
  const { data: agencyMe, loading: agencyLoading } = useAgencyMe();
  const pendingAgencyInvites = usePendingAgencyInviteCount();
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

  /* Full sign-out across all three layers. The button used to call only
     privyLogout(), leaving a half-state: Privy out, but wallet still connected
     and the backend JWT still live. Privy goes first so privyAuthed flips false
     and PrivyAuthBridge won't try to re-connect the wallet we're dropping. */
  const handleLogout = useCallback(async () => {
    try { await privyLogout(); } catch {}
    try { await disconnect(); } catch {}     // wallet-adapter (also triggers useAuth auto-logout)
    try { await backendLogout(); } catch {}  // clear backend JWT/CSRF cookie
  }, [privyLogout, disconnect, backendLogout]);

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

  // On the marketplace, the SAME header swaps to marketplace links + a switch back
  // to the exchange (P17) — keeps all the wallet/login machinery, drops the stock
  // links + the live ticker (the ticker is gated out in the app layout).
  const inMarketplace = pathname?.startsWith("/marketplace") ?? false;
  const MARKET_LINKS: NavItem[] = [
    { href: "/marketplace", label: "Discover" },
    { href: "/marketplace/studio", label: "Studio" },
    { href: "/marketplace/my-deals", label: "My Deals" },
    { href: "/marketplace/inbox", label: "Inbox" },
    { href: "/marketplace/brands", label: "Brands" },
    { href: "/marketplace/hire", label: "Creators" },
    { href: "/marketplace/leaderboard", label: "Leaderboard" },
  ];
  const adminLink = (() => {
    const w = publicKey?.toBase58();
    return w && ADMIN_WALLET && w === ADMIN_WALLET ? [{ href: "/admin", label: "Admin" }] : [];
  })();
  // L5: the Agency tab is visible ONLY when logged in as an agency.
  const agencyLink: NavItem[] = (!agencyLoading && agencyMe)
    ? [{ href: "/marketplace/agency", label: "Agency" }]
    : [];
  const allLinks: NavItem[] = inMarketplace
    ? [...MARKET_LINKS, ...agencyLink, ...adminLink]   // ⇄ back-to-Exchange is the dedicated switch button
    : [...NAV_LINKS, ...extraLinks];

  function isActive(href?: string) {
    if (!href) return false;
    if (href === "/marketplace" || href === "/creators") return pathname === href; // exact (avoid matching sub-routes)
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
      <Link href="/" className="flex-shrink-0 mr-3">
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

      {/* World switch — Exchange ⇄ Marketplace, ALWAYS visible (pathname-driven, no
          build-time env gate — same as the nav link-swap that already works) */}
      <Link
        href={inMarketplace ? "/creators" : "/marketplace"}
        className="flex-shrink-0 mr-3 sm:mr-5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12.5px] font-semibold transition-all"
        style={{ background: "rgba(210,255,58,0.10)", border: "1px solid rgba(210,255,58,0.30)", color: "var(--lime)", whiteSpace: "nowrap" }}
        title={inMarketplace ? "Back to the Exchange" : "Go to the Marketplace"}
      >
        <span style={{ fontSize: 13 }}>⇄</span>
        {inMarketplace ? "Exchange" : "Marketplace"}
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
              {link.href === "/marketplace/my-deals" && pendingAgencyInvites > 0 && (
                <span title={`${pendingAgencyInvites} agency invite${pendingAgencyInvites === 1 ? "" : "s"} awaiting your response`}
                  style={{ marginLeft: 6, display: "inline-block", minWidth: 15, height: 15, lineHeight: "15px", textAlign: "center", fontSize: 9.5, fontWeight: 700, borderRadius: 999, background: "var(--lime)", color: "#07080a", padding: "0 4px", verticalAlign: "middle" }}>
                  {pendingAgencyInvites}
                </span>
              )}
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
              {/* Whale Watch + Bundles are exchange-only — hidden in the marketplace world */}
              {!inMarketplace && (
                <>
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
                </>
              )}
              {/* Settings: reachable in BOTH worlds + for Privy-only sessions (no
                  wallet-adapter publicKey) — same auth signal as the Logout button. */}
              {(privyAuthed || publicKey) && (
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

        {/* Connected wallet address chip (replaces the old WalletMultiButton readout) */}
        {publicKey && (
          <span
            className="hidden sm:flex items-center px-2.5 py-1.5 rounded-lg text-[12px] font-mono"
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.10)",
              color: "rgba(255,255,255,0.55)",
            }}
            title={publicKey.toBase58()}
          >
            {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}
          </span>
        )}

        {/* Privy is the single login surface (WalletMultiButton removed). Always show
            an escape: Logout whenever ANYTHING is connected/authed (Privy session OR a
            wallet-adapter wallet that autoConnect restored independently of Privy —
            otherwise that split-brain state leaves the user with no button at all).
            Log in only when truly nothing is connected. */}
        {privyReady && (privyAuthed || publicKey) ? (
          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-all hover:opacity-90"
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.10)",
              color: "rgba(255,255,255,0.6)",
            }}
            title="Log out — Privy session, wallet & backend"
          >
            <span className="material-symbols-outlined text-[14px]">logout</span>
            Logout
          </button>
        ) : privyReady && !publicKey ? (
          <button
            onClick={privyLogin}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-all hover:opacity-90"
            style={{
              background: "rgba(139,92,246,0.10)",
              border: "1px solid rgba(139,92,246,0.30)",
              color: "#a78bfa",
            }}
            title="Log in or sign up — email, social or an external wallet"
          >
            <span className="material-symbols-outlined text-[14px]">login</span>
            Log in
          </button>
        ) : null}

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
                  {link.href === "/marketplace/my-deals" && pendingAgencyInvites > 0 && (
                    <span style={{ marginLeft: 8, display: "inline-block", minWidth: 16, height: 16, lineHeight: "16px", textAlign: "center", fontSize: 10, fontWeight: 700, borderRadius: 999, background: "var(--lime)", color: "#07080a", padding: "0 4px" }}>
                      {pendingAgencyInvites}
                    </span>
                  )}
                </Link>
              );
            })}
            {/* Whale Watch + Bundles are exchange-only (hidden in marketplace, same as desktop);
                Settings stays reachable in BOTH worlds + for Privy-only sessions. */}
            <div className="border-t border-white/[0.05] pt-1.5 mt-1.5">
              {!inMarketplace && (
                <>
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
                </>
              )}
              {(privyAuthed || publicKey) && (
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
