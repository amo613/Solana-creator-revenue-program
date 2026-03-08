"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { formatShares, shortenAddress } from "@/lib/format";
import { getCreatorsByMints, getBadges } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";
import BadgeGrid from "@/components/badges/BadgeGrid";
import { BadgeData } from "@/components/badges/HexBadge";
import InsiderScore from "@/components/InsiderScore";
import { useWatchlist, usePriceAlerts } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  decimals: number;
  creator?: { handle: string; displayName: string; status: string } | null;
}

function walletGradient(wallet: string): string {
  // Generate a consistent gradient from the wallet address
  const h1 = parseInt(wallet.slice(2, 6), 16) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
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

    // Load badges
    setBadgesLoading(true);
    getBadges(wallet)
      .then((res) => setBadges(res.badges ?? []))
      .catch(() => setBadges([]))
      .finally(() => setBadgesLoading(false));
  }, [publicKey, connected, connection]);

  const walletStr = publicKey?.toBase58() ?? "";
  const { watchlist, toggle: toggleWatch } = useWatchlist();
  const { alerts, deleteAlert } = usePriceAlerts();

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
          <div
            className="w-14 h-14 rounded-full flex-shrink-0 flex items-center justify-center text-xl font-bold shadow-lg ring-2 ring-white/10"
            style={{ background: walletGradient(walletStr) }}
          >
            {walletStr[0]?.toUpperCase()}
          </div>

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
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider">Badges</h2>
            {badges.length > 0 && (
              <button
                onClick={() => setShowAllBadges((v) => !v)}
                className="text-xs text-primary-400 hover:text-primary-300 transition"
              >
                {showAllBadges ? "Ausblenden" : `Alle ${6} anzeigen`}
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

      {/* ── Holdings ─────────────────────────────────────────────────────────── */}
      <div>
        <h2 className="text-lg font-semibold mb-4">Positionen</h2>

        {loading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="card animate-pulse h-16" />
            ))}
          </div>
        ) : loadError ? (
          <div className="card text-center py-12 border-red-500/20">
            <p className="text-red-400 mb-4">Fehler: {loadError}</p>
            <button type="button" onClick={() => window.location.reload()} className="btn-secondary">
              Neu laden
            </button>
          </div>
        ) : holdings.length === 0 ? (
          <div className="card text-center py-12">
            <p className="text-white/40 text-lg mb-4">Keine Shares gefunden</p>
            <Link href="/ipo" className="btn-primary">IPOs durchsuchen</Link>
          </div>
        ) : (
          <div className="space-y-2">
            {holdings.map((token) => (
              <div
                key={token.mint}
                className="card flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 hover:border-white/15 transition-colors"
              >
                <div className="flex items-center gap-4">
                  {/* Creator avatar */}
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ring-1 ring-white/10"
                    style={{ background: walletGradient(token.mint) }}
                  >
                    {token.creator?.displayName?.[0]?.toUpperCase() ?? "?"}
                  </div>

                  <div className="min-w-0">
                    {token.creator ? (
                      <>
                        <Link
                          href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                          className="font-semibold hover:text-primary-400 transition block truncate"
                        >
                          {token.creator.displayName}
                        </Link>
                        <div className="text-xs text-white/35">@{token.creator.handle} · Creator Shares</div>
                      </>
                    ) : (
                      <>
                        <a
                          href={solscanTokenUrl(token.mint)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-sm hover:text-primary-400 transition"
                        >
                          {shortenAddress(token.mint, 6)}
                        </a>
                        <div className="text-xs text-white/35">Creator Shares</div>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-4 sm:gap-6">
                  <div className="text-right">
                    <div className="font-semibold tabular-nums">{formatShares(token.balance)}</div>
                    <div className="text-xs text-white/40">shares</div>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {token.creator && (
                      <>
                        <Link
                          href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                          className="btn-secondary text-sm py-1.5 px-3"
                        >
                          View
                        </Link>
                        {token.creator.status === "IPO_ACTIVE" && (
                          <Link href={`/ipo/${encodeURIComponent(token.creator.handle)}`} className="btn-primary text-sm py-1.5 px-3">
                            Buy more
                          </Link>
                        )}
                        {token.creator.status === "LISTED" && (
                          <Link href={`/creators/${encodeURIComponent(token.creator.handle)}`} className="btn-primary text-sm py-1.5 px-3">
                            Trade
                          </Link>
                        )}
                        <Link
                          href={`/creators/${encodeURIComponent(token.creator.handle)}/dividends`}
                          className="btn-secondary text-sm py-1.5 px-3"
                        >
                          Dividends
                        </Link>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
                  {c.displayName?.[0]?.toUpperCase() ?? "?"}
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
        Zeigt Token-2022 Holdings ·{" "}
        <Link href="/creators" className="text-primary-400 hover:underline">
          Alle Creators ansehen
        </Link>
      </p>
    </div>
  );
}
