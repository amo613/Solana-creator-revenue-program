"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { usePrivy } from "@privy-io/react-auth";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { shortenAddress } from "@/lib/format";
import { getCreatorsByMints, getBadges, getPublicProfile, getMyReferral, type CreatorByMint, type PublicProfileTrade, type ReferralDashboard } from "@/lib/api";
import BadgeGrid from "@/components/badges/BadgeGrid";
import { BadgeData } from "@/components/badges/HexBadge";
import InsiderScore from "@/components/InsiderScore";
import {
  useWatchlist,
  usePriceAlerts,
  usePortfolioStats,
  useDividendCalendar,
  usePortfolioMarket,
  useSolPrice,
} from "@/lib/hooks";
import { claimLpFees, withdrawLiquidity } from "@/lib/solana/lpOperations";
import { enrichPositions, lamportsToSol } from "@/lib/portfolio";
import PortfolioHero from "@/components/portfolio/PortfolioHero";
import HoldingsTable from "@/components/portfolio/HoldingsTable";
import DividendsPanel from "@/components/portfolio/DividendsPanel";
import WatchlistCards from "@/components/portfolio/WatchlistCards";
import ActivityList from "@/components/portfolio/ActivityList";
import ReferralsPanel from "@/components/portfolio/ReferralsPanel";
import FailedIpoRefunds, { type FailedIpoItem } from "@/components/portfolio/FailedIpoRefunds";

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  decimals: number;
  creator?: { handle: string; displayName: string; status: string; avatarUrl?: string | null; ipoPricePerShareLamports?: string | null } | null;
}

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

interface LpPortfolioPosition {
  creatorMint: string;
  poolStateAddress: string | null;
  creatorHandle: string;
  nftMint: string;
  solDeposited: string;
  fixedWeight: string;
  feesClaimed: string;
  pendingFees?: string | null;
  lockedUntil: string | null;
  isLocked: boolean;
}

function LpPositionsTable({ positions, onRefresh }: { positions: LpPortfolioPosition[]; onRefresh: () => void }) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const [busy, setBusy] = useState<Record<string, "claim" | "withdraw">>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function syncPos(nftMint: string, creatorMint: string, action: "claim" | "withdraw") {
    try {
      await fetch(`${apiBase}/api/liquidity/${creatorMint}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ nftMint, walletAddress: wallet.publicKey!.toBase58(), action }),
      });
    } catch {}
  }

  async function handleClaim(pos: LpPortfolioPosition) {
    if (!wallet.publicKey) return;
    setBusy((b) => ({ ...b, [pos.nftMint]: "claim" }));
    setErrors((e) => ({ ...e, [pos.nftMint]: "" }));
    try {
      await claimLpFees(connection, wallet, pos.creatorMint, pos.poolStateAddress, pos.nftMint);
      await syncPos(pos.nftMint, pos.creatorMint, "claim");
      onRefresh();
    } catch (err: any) {
      const msg: string = err?.message ?? "Claim failed";
      const isNoFees =
        msg.toLowerCase().includes("unexpected") ||
        msg.toLowerCase().includes("simulation") ||
        msg.toLowerCase().includes("nofees") ||
        msg.toLowerCase().includes("no fees");
      setErrors((e) => ({ ...e, [pos.nftMint]: isNoFees ? "No fees to claim yet, or already claimed." : msg }));
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[pos.nftMint]; return n; });
    }
  }

  async function handleWithdraw(pos: LpPortfolioPosition) {
    if (!wallet.publicKey || pos.isLocked) return;
    setBusy((b) => ({ ...b, [pos.nftMint]: "withdraw" }));
    setErrors((e) => ({ ...e, [pos.nftMint]: "" }));
    try {
      await withdrawLiquidity(connection, wallet, pos.creatorMint, pos.poolStateAddress, pos.nftMint);
      await syncPos(pos.nftMint, pos.creatorMint, "withdraw");
      onRefresh();
    } catch (err: any) {
      setErrors((e) => ({ ...e, [pos.nftMint]: err.message ?? "Withdrawal failed" }));
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[pos.nftMint]; return n; });
    }
  }

  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
      <thead>
        <tr className="font-mono text-[9px] uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>
          {["Creator", "Deposited", "Claimed", "Cooldown", "Actions"].map((h) => (
            <th key={h} style={{ textAlign: "left", padding: "10px 20px", fontWeight: 400 }}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {positions.map((pos) => {
          const isBusy = !!busy[pos.nftMint];
          const err = errors[pos.nftMint];
          const lockedUntilMs = pos.lockedUntil ? new Date(pos.lockedUntil).getTime() : 0;
          const diff = lockedUntilMs - Date.now();
          const lockLabel = diff > 0
            ? (() => { const d = Math.floor(diff / 86400000); const h = Math.floor((diff % 86400000) / 3600000); return d > 0 ? `${d}d ${h}h` : `${h}h`; })()
            : null;

          return (
            <tr key={pos.nftMint} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
              <td style={{ padding: "12px 20px" }}>
                <Link href={`/creators/${encodeURIComponent(pos.creatorHandle)}`} className="font-mono text-[12px] hover:underline" style={{ color: "var(--lime)" }}>
                  @{pos.creatorHandle}
                </Link>
                <div className="font-mono text-[9px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                  NFT: {pos.nftMint.slice(0, 6)}…{pos.nftMint.slice(-4)}
                </div>
              </td>
              <td className="font-mono" style={{ padding: "12px 20px", color: "var(--ink-1)" }}>
                {(Number(pos.solDeposited) / 1e9).toFixed(3)} SOL
              </td>
              <td className="font-mono" style={{ padding: "12px 20px", color: "var(--ink-2)" }}>
                {(Number(pos.feesClaimed) / 1e9).toFixed(6)} SOL
              </td>
              <td style={{ padding: "12px 20px" }}>
                {lockLabel ? (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full" style={{ background: "rgba(251,191,36,0.1)", color: "#fbbf24" }}>
                    🔒 {lockLabel}
                  </span>
                ) : (
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded-full" style={{ background: "rgba(210,255,58,0.1)", color: "var(--lime)" }}>
                    Unlocked
                  </span>
                )}
              </td>
              <td style={{ padding: "12px 20px" }}>
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={() => handleClaim(pos)}
                    disabled={isBusy}
                    className="font-mono text-[10px] px-3 py-1 rounded-full transition-opacity disabled:opacity-50"
                    style={{ background: "rgba(210,255,58,0.15)", color: "var(--lime)", border: "1px solid rgba(210,255,58,0.3)" }}
                  >
                    {busy[pos.nftMint] === "claim" ? "Claiming…" : "Claim Fees"}
                  </button>
                  {!pos.isLocked && (
                    <button
                      onClick={() => handleWithdraw(pos)}
                      disabled={isBusy}
                      className="font-mono text-[10px] px-3 py-1 rounded-full transition-opacity disabled:opacity-50"
                      style={{ background: "rgba(239,68,68,0.1)", color: "#f87171", border: "1px solid rgba(239,68,68,0.2)" }}
                    >
                      {busy[pos.nftMint] === "withdraw" ? "Withdrawing…" : "Withdraw"}
                    </button>
                  )}
                </div>
                {err && <div className="font-mono text-[9px] mt-1" style={{ color: "#f87171" }}>{err}</div>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type Tab = "holdings" | "refunds" | "activity" | "liquidity" | "dividends" | "referrals" | "alerts" | "watchlist";

/** Live "updated Xs ago" label — isolated so only it re-renders (no network). */
function UpdatedAgo({ since }: { since: number | null }) {
  const [, force] = useState(0);
  useEffect(() => {
    if (since == null) return;
    const id = setInterval(() => force((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, [since]);
  if (since == null) return <>—</>;
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  if (s < 5) return <>just now</>;
  if (s < 60) return <>{s}s ago</>;
  const m = Math.floor(s / 60);
  if (m < 60) return <>{m}m ago</>;
  return <>{Math.floor(m / 60)}h ago</>;
}

export default function PortfolioPage() {
  const { publicKey, connected } = useWallet();
  const { login: privyLogin } = usePrivy();
  const { connection } = useConnection();
  const [holdings, setHoldings] = useState<TokenHolding[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [badges, setBadges] = useState<BadgeData[]>([]);
  const [badgesLoading, setBadgesLoading] = useState(false);
  const [showAllBadges, setShowAllBadges] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("holdings");
  const [creatorProfile, setCreatorProfile] = useState<{ avatarUrl: string | null; displayName: string } | null>(null);
  const [recentTrades, setRecentTrades] = useState<PublicProfileTrade[]>([]);
  const [creatorMap, setCreatorMap] = useState<Record<string, CreatorByMint | undefined>>({});

  const [lpPositions, setLpPositions] = useState<LpPortfolioPosition[]>([]);
  const [lpLoading, setLpLoading] = useState(false);

  const [referral, setReferral] = useState<ReferralDashboard | null>(null);
  const [referralLoading, setReferralLoading] = useState(false);

  // Manual / focus refresh — bumping refreshKey re-runs every data fetch. No polling.
  const [refreshKey, setRefreshKey] = useState(0);
  const lastRefreshRef = useRef(Date.now());
  const refresh = useCallback(() => {
    lastRefreshRef.current = Date.now();
    setRefreshKey((k) => k + 1);
  }, []);

  // Auto-refresh when the user returns to the tab (debounced to once per 10s).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastRefreshRef.current > 10_000) {
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  useEffect(() => {
    if (!publicKey || !connected) {
      setHoldings([]);
      setBadges([]);
      setLoadError(null);
      return;
    }

    const wallet = publicKey.toBase58();

    setLoading(true);
    setLoadError(null);
    connection
      .getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_2022_PROGRAM_ID })
      .then(async (res) => {
        const tokens: TokenHolding[] = res.value
          .map((acc) => {
            const info = acc.account.data.parsed.info;
            return {
              mint: info.mint,
              balance: info.tokenAmount.uiAmountString || "0",
              balanceRaw: info.tokenAmount.amount || "0",
              decimals: info.tokenAmount.decimals,
            };
          })
          .filter((t) => t.balance !== "0" && parseFloat(t.balance) > 0);

        const creatorsByMint = await getCreatorsByMints(tokens.map((t) => t.mint));
        setCreatorMap((prev) => ({ ...prev, ...creatorsByMint }));
        setHoldings(tokens.map((t) => ({ ...t, creator: creatorsByMint[t.mint] ?? undefined })));
      })
      .catch((e) => {
        setLoadError(e?.message ?? "Failed to load portfolio");
        setHoldings([]);
      })
      .finally(() => setLoading(false));

    getPublicProfile(wallet)
      .then(async (p) => {
        setCreatorProfile(p.creator);
        setRecentTrades(p.recentTrades ?? []);
        // Resolve creators for trade mints we don't already know about
        const tradeMints = [...new Set((p.recentTrades ?? []).map((t) => t.creatorMint))];
        if (tradeMints.length > 0) {
          getCreatorsByMints(tradeMints)
            .then((m) => setCreatorMap((prev) => ({ ...prev, ...m })))
            .catch(() => {});
        }
      })
      .catch(() => {
        setCreatorProfile(null);
        setRecentTrades([]);
      });

    setBadgesLoading(true);
    getBadges(wallet)
      .then((res) => {
        const seen = new Set<string>();
        const unique = (res.badges ?? []).filter((b: BadgeData) => {
          if (seen.has(b.badgeType)) return false;
          seen.add(b.badgeType);
          return true;
        });
        setBadges(unique);
      })
      .catch(() => setBadges([]))
      .finally(() => setBadgesLoading(false));
  }, [publicKey, connected, connection, refreshKey]);

  const fetchLp = useCallback(() => {
    if (!publicKey) return;
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    setLpLoading(true);
    fetch(`${apiBase}/api/liquidity/positions?wallet=${publicKey.toBase58()}`, { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setLpPositions(data?.positions ?? []))
      .catch(() => setLpPositions([]))
      .finally(() => setLpLoading(false));
  }, [publicKey]);

  useEffect(() => {
    if (!publicKey || !connected) { setLpPositions([]); return; }
    fetchLp();
  }, [publicKey, connected, fetchLp, refreshKey]);

  useEffect(() => {
    if (!publicKey || !connected) { setReferral(null); return; }
    setReferralLoading(true);
    getMyReferral()
      .then(setReferral)
      .catch(() => setReferral(null))
      .finally(() => setReferralLoading(false));
  }, [publicKey, connected, refreshKey]);

  const walletStr = publicKey?.toBase58() ?? "";
  const { watchlist, toggle: toggleWatch } = useWatchlist();
  const { alerts, deleteAlert } = usePriceAlerts();
  const { data: portfolioStats } = usePortfolioStats(connected ? walletStr : null, refreshKey);
  const { rounds: calendarRounds, loading: calendarLoading } = useDividendCalendar(connected ? walletStr : "", refreshKey);
  const solUsd = useSolPrice();

  const mints = useMemo(() => holdings.map((h) => h.mint), [holdings]);

  // Failed-IPO refunds (NEW-IPO.md): holdings whose creator's IPO was cancelled below soft cap.
  const failedIpoHoldings = useMemo<FailedIpoItem[]>(
    () =>
      holdings
        .filter((h) => h.creator?.status === "IPO_FAILED" && Number(h.balanceRaw) > 0)
        .map((h) => ({
          mint: h.mint,
          handle: h.creator!.handle,
          displayName: h.creator!.displayName,
          avatarUrl: h.creator!.avatarUrl ?? null,
          shares: Number(h.balanceRaw),
          priceLamports: Number(h.creator!.ipoPricePerShareLamports ?? 0),
        })),
    [holdings]
  );
  const { priceSolByMint, loading: marketLoading, updatedAt } = usePortfolioMarket(mints, refreshKey);

  // ── Derived portfolio numbers ───────────────────────────────────────────────
  const { positions, totalValueSol, totalCostBasisSol } = useMemo(
    () => enrichPositions(holdings, portfolioStats?.perMint, priceSolByMint),
    [holdings, portfolioStats?.perMint, priceSolByMint]
  );

  const holdingsForSeries = useMemo(
    () =>
      holdings
        .map((h) => ({ mint: h.mint, shares: parseFloat(h.balance) || 0 }))
        .filter((h) => h.shares > 0),
    [holdings]
  );

  const totalShares = useMemo(() => holdings.reduce((s, h) => s + (parseFloat(h.balance) || 0), 0), [holdings]);

  const totalValueUsd = solUsd != null ? totalValueSol * solUsd : null;
  const costBasisUsd = solUsd != null && totalCostBasisSol > 0 ? totalCostBasisSol * solUsd : null;
  const unrealizedPnlUsd =
    totalValueUsd != null && costBasisUsd != null ? totalValueUsd - costBasisUsd : null;
  const totalPnlPct =
    unrealizedPnlUsd != null && costBasisUsd && costBasisUsd > 0 ? unrealizedPnlUsd / costBasisUsd : null;
  const totalDividendsUsd = Number(portfolioStats?.summary?.totalDividendsUsdcClaimed ?? 0) / 1_000_000;
  const referralClaimableSol = referral ? Number(referral.totalClaimableLamports) / 1e9 : null;

  const realizedPnlUsd = useMemo(() => {
    if (!portfolioStats?.perMint || solUsd == null) return null;
    const sol = Object.values(portfolioStats.perMint).reduce(
      (s, m) => s + lamportsToSol(m.realizedPnlLamports),
      0
    );
    return sol * solUsd;
  }, [portfolioStats?.perMint, solUsd]);

  const heroLoading = loading;

  // ── Not connected ──────────────────────────────────────────────────────────
  if (!connected) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: "var(--bg-0)" }}>
        <div className="text-center">
          <div
            className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center"
            style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}
          >
            <span className="material-symbols-outlined text-2xl" style={{ color: "var(--lime)" }}>account_balance_wallet</span>
          </div>
          <h1 className="text-2xl font-black text-white mb-2">My Portfolio</h1>
          <p className="text-sm mb-6" style={{ color: "var(--ink-2)" }}>Connect your wallet to view your holdings &amp; badges</p>
          <button
            onClick={() => privyLogin()}
            className="px-6 py-3 rounded-xl text-sm font-bold transition-all"
            style={{ background: "var(--lime)", color: "#07080a" }}
          >
            Connect Wallet
          </button>
        </div>
      </div>
    );
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "holdings", label: "Holdings", count: positions.length },
    ...(failedIpoHoldings.length > 0
      ? [{ id: "refunds" as Tab, label: "Failed IPO", count: failedIpoHoldings.length }]
      : []),
    { id: "activity", label: "Activity", count: recentTrades.length },
    { id: "liquidity", label: "Liquidity", count: lpPositions.length },
    { id: "dividends", label: "Dividends", count: calendarRounds.length },
    { id: "referrals", label: "Referrals", count: referral?.referred.length ?? 0 },
    { id: "alerts", label: "Alerts", count: alerts.length },
    { id: "watchlist", label: "Watchlist", count: watchlist.length },
  ];

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-0)" }}>
      {/* ── Header (unchanged) ────────────────────────────────────────────── */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 relative z-10">
          <div className="flex items-center gap-4">
            {creatorProfile?.avatarUrl ? (
              <Image
                src={creatorProfile.avatarUrl}
                alt={creatorProfile.displayName}
                width={52} height={52}
                className="rounded-full flex-shrink-0 object-cover"
                style={{ border: "2px solid rgba(210,255,58,0.3)" }}
                unoptimized
              />
            ) : (
              <div
                className="rounded-full flex-shrink-0"
                style={{ width: 52, height: 52, background: walletGradient(walletStr), border: "2px solid rgba(210,255,58,0.2)" }}
              />
            )}

            <div className="flex-1 min-w-0">
              <div
                className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-1 px-2 py-0.5 rounded-full"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.15)", color: "var(--lime)" }}
              >
                / Portfolio
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="font-mono text-sm" style={{ color: "var(--ink-2)" }}>{shortenAddress(walletStr, 6)}</span>
                <button
                  title="Copy address"
                  onClick={() => navigator.clipboard.writeText(walletStr)}
                  className="transition-opacity opacity-40 hover:opacity-80"
                  style={{ color: "var(--ink-1)" }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                </button>
              </div>
            </div>

            <div className="text-right flex-shrink-0">
              <div className="text-2xl font-black font-mono" style={{ color: "var(--lime)" }}>
                {loading ? "—" : holdings.length}
              </div>
              <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Positions</div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* ── Refresh bar ─────────────────────────────────────────────────── */}
        <div className="flex items-center justify-end gap-3 -mb-2">
          <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>
            Updated <UpdatedAgo since={updatedAt} />
          </span>
          <button
            onClick={refresh}
            disabled={marketLoading}
            title="Refresh portfolio"
            className="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-60"
            style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", color: "var(--ink-1)" }}
          >
            <svg
              className={marketLoading ? "animate-spin" : ""}
              width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            >
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            Refresh
          </button>
        </div>

        {/* ── Hero ────────────────────────────────────────────────────────── */}
        <PortfolioHero
          totalValueUsd={totalValueUsd}
          costBasisUsd={costBasisUsd}
          unrealizedPnlUsd={unrealizedPnlUsd}
          totalPnlPct={totalPnlPct}
          totalDividendsUsd={totalDividendsUsd}
          holdings={holdingsForSeries}
          solUsd={solUsd}
          positions={positions}
          loading={heroLoading}
          refreshKey={refreshKey}
          referralClaimableSol={referralClaimableSol}
        />

        {/* ── Secondary stats ─────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Positions", value: loading ? "—" : String(holdings.length), color: "var(--ink-0)" },
            {
              label: "Win Rate",
              value: portfolioStats?.summary?.winRate != null ? `${Math.round(portfolioStats.summary.winRate)}%` : "—",
              color: "var(--up)",
            },
            {
              label: "Realized PnL",
              value: realizedPnlUsd == null ? "—" : `${realizedPnlUsd >= 0 ? "+" : "−"}$${Math.round(Math.abs(realizedPnlUsd)).toLocaleString()}`,
              color: realizedPnlUsd == null ? "var(--ink-1)" : realizedPnlUsd >= 0 ? "var(--up)" : "var(--down)",
            },
            {
              label: "Total Trades",
              value: portfolioStats ? String(portfolioStats.summary?.totalTradeCount ?? 0) : "—",
              color: "var(--ink-1)",
            },
          ].map(({ label, value, color }) => (
            <div key={label} className="rounded-xl px-4 py-3.5" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
              <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-3)" }}>{label}</div>
              <div className="text-xl font-black font-mono leading-none tabular-nums" style={{ color }}>{value}</div>
            </div>
          ))}
        </div>

        {/* ── Investor score + badges ─────────────────────────────────────── */}
        <div className="grid lg:grid-cols-[1.15fr_1fr] gap-4 items-start">
          <InsiderScore badges={badges} />

          <div className="rounded-2xl p-5 h-full" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div className="flex items-center gap-2 mb-4">
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Badges</span>
              {badges.length > 0 && (
                <button
                  onClick={() => setShowAllBadges((v) => !v)}
                  className="ml-auto text-[10px] font-bold uppercase tracking-widest transition-opacity opacity-60 hover:opacity-100"
                  style={{ color: "var(--lime)" }}
                >
                  {showAllBadges ? "Hide" : `Show all ${badges.length}`}
                </button>
              )}
            </div>
            {badgesLoading ? (
              <div className="flex gap-4">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="w-[72px] h-[88px] rounded-xl animate-pulse" style={{ background: "var(--bg-2)" }} />
                ))}
              </div>
            ) : (
              <BadgeGrid earnedBadges={badges} compact={!showAllBadges} />
            )}
          </div>
        </div>

        {/* ── Tabs ────────────────────────────────────────────────────────── */}
        <div className="flex items-center gap-1 overflow-x-auto border-b" style={{ borderColor: "var(--line-1)" }}>
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className="relative px-4 py-3 text-[13px] font-bold whitespace-nowrap transition-colors"
                style={{ color: active ? "var(--ink-0)" : "var(--ink-2)" }}
              >
                {t.label}
                <span className="ml-1.5 text-[10px] font-mono" style={{ color: active ? "var(--lime)" : "var(--ink-3)" }}>
                  [{t.count}]
                </span>
                {active && (
                  <span className="absolute left-0 right-0 bottom-0 h-0.5 rounded-full" style={{ background: "var(--lime)" }} />
                )}
              </button>
            );
          })}
        </div>

        {/* ── Tab content ─────────────────────────────────────────────────── */}
        {activeTab === "holdings" && (
          loadError ? (
            <div className="rounded-2xl px-5 py-10 text-center" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
              <p className="text-sm mb-4" style={{ color: "#f87171" }}>Error: {loadError}</p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="text-xs font-bold px-4 py-2 rounded-xl transition-all"
                style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.2)", color: "#f87171" }}
              >
                Reload
              </button>
            </div>
          ) : (
            <HoldingsTable
              positions={positions}
              solUsd={solUsd}
              totalValueUsd={totalValueUsd}
              totalPnlUsd={unrealizedPnlUsd}
              totalPnlPct={totalPnlPct}
              totalShares={totalShares}
              loading={loading}
            />
          )
        )}

        {activeTab === "refunds" && (
          <FailedIpoRefunds items={failedIpoHoldings} onClaimed={refresh} />
        )}

        {activeTab === "activity" && (
          <ActivityList trades={recentTrades} creatorByMint={creatorMap} />
        )}

        {activeTab === "dividends" && (
          <DividendsPanel
            positions={positions}
            totalDividendsUsd={totalDividendsUsd}
            rounds={calendarRounds}
            loading={calendarLoading}
          />
        )}

        {activeTab === "referrals" && (
          <ReferralsPanel data={referral} loading={referralLoading} onClaimed={refresh} solUsd={solUsd} />
        )}

        {activeTab === "watchlist" && (
          watchlist.length === 0 ? (
            <div className="rounded-2xl px-5 py-14 text-center" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
              <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>No creators on your watchlist yet</p>
              <Link href="/creators" className="text-[11px] font-bold transition-opacity opacity-60 hover:opacity-100" style={{ color: "var(--lime)" }}>
                Browse creators →
              </Link>
            </div>
          ) : (
            <WatchlistCards watchlist={watchlist} onRemove={toggleWatch} refreshKey={refreshKey} />
          )
        )}

        {activeTab === "alerts" && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div className="flex items-center gap-2 px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Active Price Alerts</span>
              <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>{alerts.length} active</span>
            </div>

            {alerts.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="text-sm" style={{ color: "var(--ink-2)" }}>No active price alerts</p>
                <p className="text-[11px] mt-1" style={{ color: "var(--ink-3)" }}>Set alerts from any creator&apos;s profile page</p>
              </div>
            ) : (
              <div>
                {alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="flex items-center gap-3 px-5 py-3.5 border-t transition-colors group"
                    style={{ borderColor: "var(--line-1)" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <Link href={`/creators/${encodeURIComponent(alert.creatorHandle)}`} className="text-sm font-semibold text-white hover:opacity-80 transition-opacity">
                          @{alert.creatorHandle}
                        </Link>
                        <span
                          className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                          style={alert.direction === "ABOVE"
                            ? { background: "rgba(61,220,151,0.1)", border: "1px solid rgba(61,220,151,0.25)", color: "var(--up)" }
                            : { background: "rgba(255,90,106,0.1)", border: "1px solid rgba(255,90,106,0.25)", color: "var(--down)" }
                          }
                        >
                          {alert.direction === "ABOVE" ? "▲" : "▼"} {alert.direction}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono" style={{ color: "var(--ink-2)" }}>
                        {(Number(alert.targetPrice) / 1e9).toFixed(8)} SOL
                      </span>
                    </div>
                    <button
                      onClick={() => deleteAlert(alert.id)}
                      title="Delete alert"
                      className="opacity-0 group-hover:opacity-100 transition-opacity"
                      style={{ color: "var(--ink-2)" }}
                      onMouseEnter={(e) => (e.currentTarget.style.color = "#f87171")}
                      onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-2)")}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "liquidity" && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div className="flex items-center justify-between px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full" style={{ background: "var(--lime)" }} />
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Active LP Positions</span>
              </div>
              <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
                {lpPositions.length} position{lpPositions.length !== 1 ? "s" : ""}
              </span>
            </div>

            {lpLoading ? (
              <div className="py-12 text-center font-mono text-sm" style={{ color: "var(--ink-3)" }}>Loading…</div>
            ) : lpPositions.length === 0 ? (
              <div className="py-12 text-center">
                <p className="font-mono text-sm mb-2" style={{ color: "var(--ink-3)" }}>No LP positions yet</p>
                <Link href="/creators" className="font-mono text-[12px] hover:underline" style={{ color: "var(--lime)" }}>
                  Browse creators to provide liquidity →
                </Link>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 px-0" style={{ borderBottom: "1px solid var(--line-1)" }}>
                  {[
                    { label: "Total Deposited", value: `${(lpPositions.reduce((s, p) => s + Number(p.solDeposited), 0) / 1e9).toFixed(3)} SOL`, color: "var(--ink-0)" },
                    { label: "Pending Fees", value: `${(lpPositions.reduce((s, p) => s + Number(p.pendingFees ?? 0), 0) / 1e9).toFixed(6)} SOL`, color: "var(--lime)" },
                    { label: "Total Claimed", value: `${(lpPositions.reduce((s, p) => s + Number(p.feesClaimed), 0) / 1e9).toFixed(6)} SOL`, color: "var(--ink-2)" },
                  ].map(({ label, value, color }, i) => (
                    <div key={label} className="px-5 py-3" style={{ borderRight: i < 2 ? "1px solid var(--line-1)" : "none" }}>
                      <div className="font-mono text-[9px] uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>{label}</div>
                      <div className="font-mono text-[15px] font-semibold" style={{ color }}>{value}</div>
                    </div>
                  ))}
                </div>
                <LpPositionsTable positions={lpPositions} onRefresh={fetchLp} />
              </>
            )}
          </div>
        )}

        <p className="text-center text-xs pb-4" style={{ color: "var(--ink-3)" }}>
          Shows Token-2022 Holdings ·{" "}
          <Link href="/creators" className="hover:opacity-80 transition-opacity" style={{ color: "var(--lime)" }}>
            Browse Creators
          </Link>
        </p>
      </div>
    </div>
  );
}
