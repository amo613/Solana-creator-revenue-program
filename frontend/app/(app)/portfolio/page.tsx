"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { formatShares, shortenAddress, formatSOL } from "@/lib/format";
import { getCreatorsByMints, getBadges, getPublicProfile } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";
import BadgeGrid from "@/components/badges/BadgeGrid";
import { BadgeData } from "@/components/badges/HexBadge";
import InsiderScore from "@/components/InsiderScore";
import { useWatchlist, usePriceAlerts, usePortfolioStats, useCountUp, useDividendCalendar } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import DividendCalendar from "@/components/DividendCalendar";

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  decimals: number;
  creator?: { handle: string; displayName: string; status: string; avatarUrl?: string | null } | null;
}

function walletGradient(wallet: string): string {
  // Use charCodeAt sum — Base58 addresses contain non-hex chars, parseInt(,16) produces NaN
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

  useEffect(() => {
    if (!publicKey || !connected) {
      setHoldings([]);
      setBadges([]);
      setLoadError(null);
      return;
    }

    const wallet = publicKey.toBase58();

    // Load holdings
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
        const withCreators = tokens.map((t) => ({
          ...t,
          creator: creatorsByMint[t.mint] ?? undefined,
        }));
        setHoldings(withCreators);
      })
      .catch((e) => {
        setLoadError(e?.message ?? "Failed to load portfolio");
        setHoldings([]);
      })
      .finally(() => setLoading(false));

    // Load creator profile (for avatar)
    getPublicProfile(wallet)
      .then((p) => setCreatorProfile(p.creator))
      .catch(() => setCreatorProfile(null));

    // Load badges
    setBadgesLoading(true);
    getBadges(wallet)
      .then((res) => {
        // Deduplicate by badgeType — DB may have multiple rows per badge type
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

  const walletStr = publicKey?.toBase58() ?? "";
  const { watchlist, toggle: toggleWatch } = useWatchlist();
  const { alerts, deleteAlert } = usePriceAlerts();
  const { data: portfolioStats } = usePortfolioStats(connected ? walletStr : null);
  const holdingMints = holdings.filter((h) => h.creator).map((h) => h.mint);
  const { rounds: calendarRounds, loading: calendarLoading } = useDividendCalendar(holdingMints);

  // ── Not connected ──────────────────────────────────────────────────────────
  if (!connected) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="card text-center py-20 border-white/5">
          <div className="text-5xl mb-4">🔒</div>
          <h1 className="text-2xl font-bold mb-2">My Portfolio</h1>
          <p className="text-white/40 mb-6">Connect your wallet to view your holdings & badges</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">

      {/* ── Hero ─────────────────────────────────────────────────────────────── */}
      <div
        className="rounded-2xl p-6 sm:p-8 border border-white/8 relative overflow-hidden"
        style={{ background: "rgba(8,8,22,0.9)" }}
      >
        {/* Background glow */}
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: walletGradient(walletStr) }}
        />

        <div className="flex items-center gap-5 mb-6">
          {/* Avatar */}
          {creatorProfile?.avatarUrl ? (
            <Image
              src={creatorProfile.avatarUrl}
              alt={creatorProfile.displayName}
              width={56} height={56}
              className="w-14 h-14 rounded-full flex-shrink-0 shadow-lg ring-2 ring-white/10 object-cover"
              unoptimized
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full flex-shrink-0 shadow-lg ring-2 ring-white/10"
              style={{ background: walletGradient(walletStr) }}
            />
          )}

          <div>
            <h1 className="text-2xl font-bold">My Portfolio</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="font-mono text-sm text-white/40">{shortenAddress(walletStr, 6)}</span>
              <button
                title="Copy address"
                onClick={() => navigator.clipboard.writeText(walletStr)}
                className="text-white/30 hover:text-white/60 transition"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              </button>
            </div>
          </div>

          <div className="ml-auto text-right">
            <div className="text-2xl font-bold">
              {loading ? "—" : holdings.length}
            </div>
            <div className="text-xs text-white/40">Creator Tokens</div>
          </div>
        </div>

        {/* ── Badge showcase strip ─────────────────────────────────────────── */}
        <div className="pt-5 border-t border-white/[0.06]">
          <div className="flex items-center gap-2 mb-3">
            <span
              style={{ width: 7, height: 7, borderRadius: "50%", background: "rgba(255,255,255,0.45)", display: "inline-block", flexShrink: 0 }}
            />
            <h2 className="text-[11px] font-bold uppercase tracking-widest text-white/35">Badges</h2>
            {badges.length > 0 && (
              <button
                onClick={() => setShowAllBadges((v) => !v)}
                className="ml-auto text-[10px] font-bold uppercase tracking-widest transition"
                style={{ color: "#00f2ff" }}
              >
                {showAllBadges ? "Hide" : `Show all ${badges.length}`}
              </button>
            )}
          </div>


          {badgesLoading ? (
            <div className="flex gap-4">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="w-[72px] h-[88px] bg-white/5 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : showAllBadges ? (
            <BadgeGrid earnedBadges={badges} />
          ) : (
            <BadgeGrid earnedBadges={badges} compact />
          )}
        </div>
      </div>

      {/* ── Insider Score ───────────────────────────────────────────────────── */}
      <InsiderScore badges={badges} />

      {/* ── Portfolio Stats Bar ──────────────────────────────────────────────── */}
      {connected && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            {
              label: "Positions",
              value: loading ? "—" : String(holdings.length),
              color: "#00f2ff",
              dot: "#00f2ff",
            },
            {
              label: "Win Rate",
              value: portfolioStats ? (portfolioStats.summary?.winRate != null ? `${Math.round(portfolioStats.summary.winRate)}%` : "—") : "—",
              color: "#00ff88",
              dot: "#00ff88",
            },
            {
              label: "Total Dividends",
              value: portfolioStats
                ? `$${(Number(portfolioStats.summary?.totalDividendsUsdcClaimed ?? 0) / 1_000_000).toFixed(2)}`
                : "—",
              color: "#fbbf24",
              dot: "#fbbf24",
            },
            {
              label: "Total Trades",
              value: portfolioStats ? String(portfolioStats.summary?.totalTradeCount ?? 0) : "—",
              color: "#8B5CF6",
              dot: "#8B5CF6",
            },
          ].map(({ label, value, color, dot }) => (
            <div
              key={label}
              className="rounded-xl px-4 py-3.5 flex flex-col gap-1"
              style={{ background: "rgba(6,6,16,0.85)", border: `1px solid ${dot}30` }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  style={{ width: 6, height: 6, borderRadius: "50%", background: dot, boxShadow: `0 0 6px ${dot}`, display: "inline-block", flexShrink: 0 }}
                />
                <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">{label}</span>
              </div>
              <div className="text-xl font-black font-mono leading-none" style={{ color }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── Tab buttons ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-1 p-1 rounded-xl w-fit"
        style={{ background: "rgba(18,20,30,0.8)", border: "1px solid rgba(255,255,255,0.08)" }}
      >
        {(["holdings", "calendar"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-5 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === tab
                ? "text-neon-cyan"
                : "text-white/40 hover:text-white/70 hover:bg-white/5"
            }`}
            style={activeTab === tab ? {
              background: "rgba(0,242,255,0.08)",
              border: "1px solid rgba(0,242,255,0.25)",
              boxShadow: "0 0 12px rgba(0,242,255,0.12)",
            } : {}}
          >
            {tab === "holdings" ? "Holdings" : "Dividend Calendar"}
          </button>
        ))}
      </div>

      {/* ── Dividend Calendar tab ─────────────────────────────────────────────── */}
      {activeTab === "calendar" && (
        <DividendCalendar rounds={calendarRounds} loading={calendarLoading} />
      )}

      {/* ── Holdings ─────────────────────────────────────────────────────────── */}
      {activeTab === "holdings" && (
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(0,242,255,0.15)" }}>
        {/* Header */}
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#00f2ff", boxShadow: "0 0 8px #00f2ff", display: "inline-block", flexShrink: 0 }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Holdings</span>
          <span className="ml-auto text-[10px] text-cyan-400/50 font-mono">
            {loading ? "…" : `${holdings.length} position${holdings.length !== 1 ? "s" : ""}`}
          </span>
        </div>

        {loading ? (
          <div className="divide-y divide-white/[0.04]">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-4">
                <div className="w-9 h-9 rounded-full bg-white/5 animate-pulse flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-white/5 rounded animate-pulse w-32" />
                  <div className="h-2.5 bg-white/5 rounded animate-pulse w-20" />
                </div>
                <div className="h-3 bg-white/5 rounded animate-pulse w-16" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="px-5 py-10 text-center">
            <p className="text-red-400 text-sm mb-4">Error: {loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="text-[11px] font-bold px-4 py-2 rounded-xl transition-all"
              style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }}
            >
              Reload
            </button>
          </div>
        ) : holdings.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-white/30 text-sm mb-3">No shares found</p>
            <Link
              href="/ipo"
              className="text-[11px] font-bold text-cyan-400/70 hover:text-cyan-400 transition-colors"
            >
              Browse IPOs →
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {holdings.map((token) => {
              const stats = portfolioStats?.perMint?.[token.mint];
              return (
                <div
                  key={token.mint}
                  className="flex flex-col sm:flex-row sm:items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors"
                >
                  {/* Left: avatar + name */}
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black flex-shrink-0 ring-1 ring-white/10"
                      style={{ background: walletGradient(token.mint) }}
                    >
                      {token.creator?.avatarUrl ? (
                        <Image
                          src={token.creator.avatarUrl}
                          alt={token.creator.displayName ?? "Creator avatar"}
                          width={36} height={36}
                          className="w-full h-full rounded-full object-cover"
                          unoptimized
                        />
                      ) : (
                        token.creator?.displayName?.[0]?.toUpperCase() ?? "?"
                      )}
                    </div>
                    <div className="min-w-0">
                      {token.creator ? (
                        <>
                          <Link
                            href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                            className="text-sm font-bold text-white hover:text-cyan-300 transition-colors block truncate"
                          >
                            {token.creator.displayName}
                          </Link>
                          <div className="text-[10px] text-white/30 font-mono">@{token.creator.handle}</div>
                        </>
                      ) : (
                        <>
                          <a
                            href={solscanTokenUrl(token.mint)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-sm text-white/70 hover:text-cyan-300 transition-colors"
                          >
                            {shortenAddress(token.mint, 6)}
                          </a>
                          <div className="text-[10px] text-white/30">Unknown Token</div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: stats + actions */}
                  <div className="flex items-center gap-5 sm:gap-6 flex-shrink-0">
                    {/* Shares */}
                    <div className="text-right">
                      <div className="text-sm font-bold font-mono tabular-nums text-white/90"><AnimatedShares balance={token.balance} /></div>
                      <div className="text-[10px] text-white/30 uppercase tracking-wider">shares</div>
                    </div>

                    {/* Avg buy */}
                    {stats && (
                      <div className="text-right hidden sm:block">
                        <div className="text-sm font-mono tabular-nums text-white/60">
                          {formatSOL(Number(stats.avgBuyPriceLamports))}
                        </div>
                        <div className="text-[10px] text-white/30 uppercase tracking-wider">avg buy</div>
                      </div>
                    )}

                    {/* Dividends */}
                    {stats && (
                      <div className="text-right hidden sm:block">
                        <div className="text-sm font-mono tabular-nums" style={{ color: "#fbbf24" }}>
                          ${(Number(stats.totalDividendsUsdcClaimed) / 1_000_000).toFixed(2)}
                        </div>
                        <div className="text-[10px] text-white/30 uppercase tracking-wider">dividends</div>
                      </div>
                    )}

                    {/* Action buttons */}
                    {token.creator && (
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Link
                          href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                          className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                          style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.6)" }}
                        >
                          View
                        </Link>
                        {(token.creator.status === "IPO_ACTIVE" || token.creator.status === "LISTED") && (
                          <Link
                            href={token.creator.status === "IPO_ACTIVE"
                              ? `/ipo/${encodeURIComponent(token.creator.handle)}`
                              : `/creators/${encodeURIComponent(token.creator.handle)}`}
                            className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                            style={{ background: "rgba(0,242,255,0.08)", border: "1px solid rgba(0,242,255,0.25)", color: "#00f2ff" }}
                          >
                            {token.creator.status === "IPO_ACTIVE" ? "Buy more" : "Trade"}
                          </Link>
                        )}
                        <Link
                          href={`/creators/${encodeURIComponent(token.creator.handle)}/dividends`}
                          className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all"
                          style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)", color: "#fbbf24" }}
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

      {/* ── Watchlist ─────────────────────────────────────────────────────────── */}
      <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(251,191,36,0.2)" }}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fbbf24", boxShadow: "0 0 8px #fbbf24", display: "inline-block" }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Watchlist</span>
          <span className="ml-auto text-[10px] text-amber-400/50 font-mono">{watchlist.length} creator{watchlist.length !== 1 ? "s" : ""}</span>
        </div>

        {watchlist.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-white/30 text-sm mb-3">No creators on your watchlist yet</p>
            <Link href="/creators" className="text-[11px] font-bold text-amber-400/70 hover:text-amber-400 transition-colors">
              Browse creators →
            </Link>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {watchlist.map((c) => (
              <div key={c.handle} className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.02] transition-colors group">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                  style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }}>
                  {c.avatarUrl ? (
                    <Image
                      src={c.avatarUrl}
                      alt={c.displayName}
                      width={32} height={32}
                      className="w-full h-full rounded-full object-cover"
                      unoptimized
                    />
                  ) : (
                    c.displayName?.[0]?.toUpperCase() ?? "?"
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <Link href={`/creators/${encodeURIComponent(c.handle)}`}
                    className="text-sm font-semibold text-white hover:text-amber-300 transition-colors truncate block">
                    {c.displayName}
                  </Link>
                  <span className="text-[10px] text-white/30 font-mono">@{c.handle}</span>
                </div>
                <StatusBadge status={c.status} />
                {c.offeredPct != null && (
                  <span className="text-[10px] text-white/25 font-mono hidden sm:block">{c.offeredPct}%</span>
                )}
                <button
                  onClick={() => toggleWatch(c.handle)}
                  title="Remove from watchlist"
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-amber-400/60 hover:text-amber-400"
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

      {/* ── Active Price Alerts ──────────────────────────────────────────────── */}
      <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(139,92,246,0.2)" }}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Active Price Alerts</span>
          <span className="ml-auto text-[10px] text-violet-400/50 font-mono">{alerts.length} active</span>
        </div>

        {alerts.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-white/30 text-sm">No active price alerts</p>
            <p className="text-[11px] text-white/20 mt-1">Set alerts from any creator&apos;s profile page</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {alerts.map((alert) => (
              <div key={alert.id} className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.02] transition-colors group">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <Link href={`/creators/${encodeURIComponent(alert.creatorHandle)}`}
                      className="text-sm font-semibold text-white hover:text-violet-300 transition-colors">
                      @{alert.creatorHandle}
                    </Link>
                    <span
                      className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                      style={alert.direction === "ABOVE"
                        ? { background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }
                        : { background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }
                      }
                    >
                      {alert.direction === "ABOVE" ? "▲" : "▼"} {alert.direction}
                    </span>
                  </div>
                  <span className="text-[11px] text-white/35 font-mono">
                    {(Number(alert.targetPrice) / 1e9).toFixed(8)} SOL
                  </span>
                </div>
                <button
                  onClick={() => deleteAlert(alert.id)}
                  title="Delete alert"
                  className="opacity-0 group-hover:opacity-100 transition-opacity text-white/30 hover:text-red-400"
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

      {/* ── Footer hint ──────────────────────────────────────────────────────── */}
      <p className="text-center text-white/20 text-xs">
        Shows Token-2022 Holdings ·{" "}
        <Link href="/creators" className="text-primary-400 hover:underline">
          Browse Creators
        </Link>
      </p>
    </div>
  );
}
