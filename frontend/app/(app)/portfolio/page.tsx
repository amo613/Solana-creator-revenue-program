"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { shortenAddress, formatSOL } from "@/lib/format";
import { getCreatorsByMints, getBadges, getPublicProfile } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";
import BadgeGrid from "@/components/badges/BadgeGrid";
import { BadgeData } from "@/components/badges/HexBadge";
import InsiderScore from "@/components/InsiderScore";
import { useWatchlist, usePriceAlerts, usePortfolioStats, useCountUp, useDividendCalendar } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import DividendCalendar from "@/components/DividendCalendar";
import { claimLpFees, withdrawLiquidity } from "@/lib/solana/lpOperations";

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  decimals: number;
  creator?: { handle: string; displayName: string; status: string; avatarUrl?: string | null } | null;
}

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

function AnimatedShares({ balance }: { balance: string }) {
  const target = parseFloat(balance) || 0;
  const animated = useCountUp(target, 700);
  const display = animated !== null ? Math.round(animated) : target;
  return <>{display.toLocaleString()}</>;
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

export default function PortfolioPage() {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [holdings, setHoldings] = useState<TokenHolding[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [badges, setBadges] = useState<BadgeData[]>([]);
  const [badgesLoading, setBadgesLoading] = useState(false);
  const [showAllBadges, setShowAllBadges] = useState(false);
  const [activeTab, setActiveTab] = useState<"holdings" | "calendar">("holdings");
  const [creatorProfile, setCreatorProfile] = useState<{ avatarUrl: string | null; displayName: string } | null>(null);

  const [lpPositions, setLpPositions] = useState<LpPortfolioPosition[]>([]);
  const [lpLoading, setLpLoading] = useState(false);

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
        setHoldings(tokens.map((t) => ({ ...t, creator: creatorsByMint[t.mint] ?? undefined })));
      })
      .catch((e) => {
        setLoadError(e?.message ?? "Failed to load portfolio");
        setHoldings([]);
      })
      .finally(() => setLoading(false));

    getPublicProfile(wallet)
      .then((p) => setCreatorProfile(p.creator))
      .catch(() => setCreatorProfile(null));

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
  }, [publicKey, connected, connection]);

  useEffect(() => {
    if (!publicKey || !connected) { setLpPositions([]); return; }
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    setLpLoading(true);
    fetch(`${apiBase}/api/liquidity/positions?wallet=${publicKey.toBase58()}`, { credentials: "include" })
      .then((r) => r.ok ? r.json() : null)
      .then((data) => setLpPositions(data?.positions ?? []))
      .catch(() => setLpPositions([]))
      .finally(() => setLpLoading(false));
  }, [publicKey, connected]);

  const walletStr = publicKey?.toBase58() ?? "";
  const { watchlist, toggle: toggleWatch } = useWatchlist();
  const { alerts, deleteAlert } = usePriceAlerts();
  const { data: portfolioStats } = usePortfolioStats(connected ? walletStr : null);
  const holdingMints = holdings.filter((h) => h.creator).map((h) => h.mint);
  const { rounds: calendarRounds, loading: calendarLoading } = useDividendCalendar(holdingMints);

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
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-0)" }}>
      {/* Header */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 relative z-10">
          <div className="flex items-center gap-4">
            {/* Avatar */}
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
                className="w-13 h-13 rounded-full flex-shrink-0"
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

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Stats bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Positions", value: loading ? "—" : String(holdings.length), color: "var(--lime)" },
            {
              label: "Win Rate",
              value: portfolioStats?.summary?.winRate != null ? `${Math.round(portfolioStats.summary.winRate)}%` : "—",
              color: "var(--up)",
            },
            {
              label: "Total Dividends",
              value: portfolioStats ? `$${(Number(portfolioStats.summary?.totalDividendsUsdcClaimed ?? 0) / 1_000_000).toFixed(2)}` : "—",
              color: "#fbbf24",
            },
            {
              label: "Total Trades",
              value: portfolioStats ? String(portfolioStats.summary?.totalTradeCount ?? 0) : "—",
              color: "var(--ink-1)",
            },
          ].map(({ label, value, color }) => (
            <div
              key={label}
              className="rounded-xl px-4 py-3.5"
              style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
            >
              <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-3)" }}>{label}</div>
              <div className="text-xl font-black font-mono leading-none" style={{ color }}>{value}</div>
            </div>
          ))}
        </div>

        {/* Badges */}
        <div className="rounded-xl p-5" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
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
          ) : showAllBadges ? (
            <BadgeGrid earnedBadges={badges} />
          ) : (
            <BadgeGrid earnedBadges={badges} compact />
          )}
        </div>

        {/* Insider Score */}
        <InsiderScore badges={badges} />

        {/* Tab buttons */}
        <div className="flex items-center gap-1 p-1 rounded-xl w-fit" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
          {(["holdings", "calendar"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className="px-5 py-2 rounded-lg text-[12px] font-bold uppercase tracking-wider transition-all"
              style={activeTab === tab
                ? { background: "var(--lime)", color: "#07080a" }
                : { color: "var(--ink-2)" }
              }
            >
              {tab === "holdings" ? "Holdings" : "Dividend Calendar"}
            </button>
          ))}
        </div>

        {/* Dividend Calendar tab */}
        {activeTab === "calendar" && (
          <DividendCalendar rounds={calendarRounds} loading={calendarLoading} />
        )}

        {/* Holdings tab */}
        {activeTab === "holdings" && (
          <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div className="flex items-center gap-2 px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
              <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Holdings</span>
              <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                {loading ? "…" : `${holdings.length} position${holdings.length !== 1 ? "s" : ""}`}
              </span>
            </div>

            {loading ? (
              <div>
                {[...Array(3)].map((_, i) => (
                  <div key={i} className="flex items-center gap-4 px-5 py-4 border-t" style={{ borderColor: "var(--line-1)" }}>
                    <div className="w-9 h-9 rounded-full animate-pulse flex-shrink-0" style={{ background: "var(--bg-3)" }} />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 rounded animate-pulse w-32" style={{ background: "var(--bg-3)" }} />
                      <div className="h-2.5 rounded animate-pulse w-20" style={{ background: "var(--bg-3)" }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="px-5 py-10 text-center">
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
            ) : holdings.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>No shares found</p>
                <Link
                  href="/ipo"
                  className="text-[11px] font-bold transition-opacity opacity-60 hover:opacity-100"
                  style={{ color: "var(--lime)" }}
                >
                  Browse IPOs →
                </Link>
              </div>
            ) : (
              <div>
                {holdings.map((token) => {
                  const stats = portfolioStats?.perMint?.[token.mint];
                  return (
                    <div
                      key={token.mint}
                      className="flex flex-col sm:flex-row sm:items-center gap-4 px-5 py-4 border-t transition-colors"
                      style={{ borderColor: "var(--line-1)" }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                    >
                      {/* Left: avatar + name */}
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div
                          className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black flex-shrink-0 overflow-hidden"
                          style={{ background: walletGradient(token.mint), border: "1px solid var(--line-1)" }}
                        >
                          {token.creator?.avatarUrl ? (
                            <Image
                              src={token.creator.avatarUrl}
                              alt={token.creator.displayName ?? "Creator"}
                              width={36} height={36}
                              className="w-full h-full object-cover"
                              unoptimized
                            />
                          ) : (
                            <span style={{ color: "var(--lime)", fontSize: 13, fontWeight: 700 }}>
                              {token.creator?.displayName?.[0]?.toUpperCase() ?? "?"}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          {token.creator ? (
                            <>
                              <Link
                                href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                                className="text-sm font-bold text-white block truncate hover:opacity-80 transition-opacity"
                              >
                                {token.creator.displayName}
                              </Link>
                              <div className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>@{token.creator.handle}</div>
                            </>
                          ) : (
                            <>
                              <a
                                href={solscanTokenUrl(token.mint)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-sm hover:opacity-80 transition-opacity"
                                style={{ color: "var(--ink-1)" }}
                              >
                                {shortenAddress(token.mint, 6)}
                              </a>
                              <div className="text-[10px]" style={{ color: "var(--ink-3)" }}>Unknown Token</div>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right: stats + actions */}
                      <div className="flex items-center gap-5 sm:gap-6 flex-shrink-0">
                        <div className="text-right">
                          <div className="text-sm font-bold font-mono tabular-nums text-white">
                            <AnimatedShares balance={token.balance} />
                          </div>
                          <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>shares</div>
                        </div>

                        {stats && (
                          <div className="text-right hidden sm:block">
                            <div className="text-sm font-mono tabular-nums" style={{ color: "var(--ink-1)" }}>
                              {formatSOL(Number(stats.avgBuyPriceLamports))}
                            </div>
                            <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>avg buy</div>
                          </div>
                        )}

                        {stats && (
                          <div className="text-right hidden sm:block">
                            <div className="text-sm font-mono tabular-nums" style={{ color: "#fbbf24" }}>
                              ${(Number(stats.totalDividendsUsdcClaimed) / 1_000_000).toFixed(2)}
                            </div>
                            <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>dividends</div>
                          </div>
                        )}

                        {token.creator && (
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <Link
                              href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                              style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-1)" }}
                            >
                              View
                            </Link>
                            {(token.creator.status === "IPO_ACTIVE" || token.creator.status === "LISTED") && (
                              <Link
                                href={token.creator.status === "IPO_ACTIVE"
                                  ? `/ipo/${encodeURIComponent(token.creator.handle)}`
                                  : `/creators/${encodeURIComponent(token.creator.handle)}`}
                                className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime)" }}
                              >
                                {token.creator.status === "IPO_ACTIVE" ? "Buy more" : "Trade"}
                              </Link>
                            )}
                            <Link
                              href={`/creators/${encodeURIComponent(token.creator.handle)}/dividends`}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                              style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.18)", color: "#fbbf24" }}
                            >
                              Dividends
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Watchlist */}
        <div className="rounded-xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
          <div className="flex items-center gap-2 px-5 py-3.5 border-b" style={{ borderColor: "var(--line-1)" }}>
            <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Watchlist</span>
            <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
              {watchlist.length} creator{watchlist.length !== 1 ? "s" : ""}
            </span>
          </div>

          {watchlist.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>No creators on your watchlist yet</p>
              <Link href="/creators" className="text-[11px] font-bold transition-opacity opacity-60 hover:opacity-100" style={{ color: "var(--lime)" }}>
                Browse creators →
              </Link>
            </div>
          ) : (
            <div>
              {watchlist.map((c) => (
                <div
                  key={c.handle}
                  className="flex items-center gap-3 px-5 py-3 border-t transition-colors group"
                  style={{ borderColor: "var(--line-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 overflow-hidden"
                    style={{ background: "var(--bg-3)", border: "1px solid var(--line-1)" }}
                  >
                    {c.avatarUrl ? (
                      <Image src={c.avatarUrl} alt={c.displayName} width={32} height={32} className="w-full h-full object-cover" unoptimized />
                    ) : (
                      <span style={{ color: "var(--lime)" }}>{c.displayName?.[0]?.toUpperCase() ?? "?"}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/creators/${encodeURIComponent(c.handle)}`}
                      className="text-sm font-semibold text-white truncate block hover:opacity-80 transition-opacity"
                    >
                      {c.displayName}
                    </Link>
                    <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>@{c.handle}</span>
                  </div>
                  <StatusBadge status={c.status} />
                  {c.offeredPct != null && (
                    <span className="text-[10px] font-mono hidden sm:block" style={{ color: "var(--ink-3)" }}>{c.offeredPct}%</span>
                  )}
                  <button
                    onClick={() => toggleWatch(c.handle)}
                    title="Remove from watchlist"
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

        {/* Price Alerts */}
        <div className="rounded-xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
          <div className="flex items-center gap-2 px-5 py-3.5 border-b" style={{ borderColor: "var(--line-1)" }}>
            <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Active Price Alerts</span>
            <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>{alerts.length} active</span>
          </div>

          {alerts.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm" style={{ color: "var(--ink-2)" }}>No active price alerts</p>
              <p className="text-[11px] mt-1" style={{ color: "var(--ink-3)" }}>Set alerts from any creator&apos;s profile page</p>
            </div>
          ) : (
            <div>
              {alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex items-center gap-3 px-5 py-3 border-t transition-colors group"
                  style={{ borderColor: "var(--line-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <Link
                        href={`/creators/${encodeURIComponent(alert.creatorHandle)}`}
                        className="text-sm font-semibold text-white hover:opacity-80 transition-opacity"
                      >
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

        {/* ── Active LP Positions ──────────────────────────────────── */}
        <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.07)" }}>
          <div
            className="flex items-center justify-between px-5 py-3.5"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full" style={{ background: "var(--lime)" }} />
              <span className="font-mono text-[11px] uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>
                Active LP Positions
              </span>
            </div>
            <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
              {lpPositions.length} position{lpPositions.length !== 1 ? "s" : ""}
            </span>
          </div>

          {lpLoading ? (
            <div className="py-10 text-center font-mono text-sm" style={{ color: "var(--ink-3)" }}>Loading…</div>
          ) : lpPositions.length === 0 ? (
            <div className="py-10 text-center">
              <p className="font-mono text-sm mb-2" style={{ color: "var(--ink-3)" }}>No LP positions yet</p>
              <Link href="/creators" className="font-mono text-[12px] hover:underline" style={{ color: "var(--lime)" }}>
                Browse creators to provide liquidity →
              </Link>
            </div>
          ) : (
            <>
              {/* Summary bar */}
              <div
                className="grid grid-cols-3 divide-x px-0 py-0"
                style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", divideColor: "rgba(255,255,255,0.06)" } as any}
              >
                {[
                  {
                    label: "Total Deposited",
                    value: `${(lpPositions.reduce((s, p) => s + Number(p.solDeposited), 0) / 1e9).toFixed(3)} SOL`,
                    color: "var(--ink-0)",
                  },
                  {
                    label: "Pending Fees",
                    value: `${(lpPositions.reduce((s, p) => s + Number(p.pendingFees ?? 0), 0) / 1e9).toFixed(6)} SOL`,
                    color: "var(--lime)",
                  },
                  {
                    label: "Total Claimed",
                    value: `${(lpPositions.reduce((s, p) => s + Number(p.feesClaimed), 0) / 1e9).toFixed(6)} SOL`,
                    color: "var(--ink-2)",
                  },
                ].map(({ label, value, color }, i) => (
                  <div key={label} className="px-5 py-3" style={{ borderRight: i < 2 ? "1px solid rgba(255,255,255,0.06)" : "none" }}>
                    <div className="font-mono text-[9px] uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>{label}</div>
                    <div className="font-mono text-[15px] font-semibold" style={{ color }}>{value}</div>
                  </div>
                ))}
              </div>

              {/* Table */}
              <LpPositionsTable positions={lpPositions} onRefresh={() => {
                const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
                setLpLoading(true);
                fetch(`${apiBase}/api/liquidity/positions?wallet=${publicKey!.toBase58()}`, { credentials: "include" })
                  .then((r) => r.ok ? r.json() : null)
                  .then((data) => setLpPositions(data?.positions ?? []))
                  .catch(() => {})
                  .finally(() => setLpLoading(false));
              }} />
            </>
          )}
        </div>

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
