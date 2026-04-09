"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { getPublicProfile, getBadges, getCreatorsByMints, type PublicProfileData, type CreatorByMint } from "@/lib/api";
import { shortenAddress, formatSOL, formatShares, timeAgo } from "@/lib/format";
import { solscanAccountUrl, solscanTxUrl } from "@/lib/explorer";
import BadgeGrid from "@/components/badges/BadgeGrid";
import { BadgeData } from "@/components/badges/HexBadge";
import InsiderScore from "@/components/InsiderScore";

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  creator?: CreatorByMint | null;
}

export default function PublicProfilePage() {
  const params = useParams();
  const walletAddr = params.wallet as string;
  const { connection } = useConnection();

  const [profile, setProfile] = useState<PublicProfileData | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [badges, setBadges] = useState<BadgeData[]>([]);
  const [badgesLoading, setBadgesLoading] = useState(true);
  const [holdings, setHoldings] = useState<TokenHolding[]>([]);
  const [holdingsLoading, setHoldingsLoading] = useState(true);
  const [creatorMap, setCreatorMap] = useState<Record<string, CreatorByMint>>({});
  const [showAllBadges, setShowAllBadges] = useState(false);

  // Fetch profile + badges
  useEffect(() => {
    if (!walletAddr) return;

    setProfileLoading(true);
    getPublicProfile(walletAddr)
      .then(setProfile)
      .catch(() => setProfile(null))
      .finally(() => setProfileLoading(false));

    setBadgesLoading(true);
    getBadges(walletAddr)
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
  }, [walletAddr]);

  // Fetch on-chain holdings
  useEffect(() => {
    if (!walletAddr) return;
    setHoldingsLoading(true);

    let pk: PublicKey;
    try {
      pk = new PublicKey(walletAddr);
    } catch {
      setHoldingsLoading(false);
      return;
    }

    connection
      .getParsedTokenAccountsByOwner(pk, { programId: TOKEN_2022_PROGRAM_ID })
      .then(async (res) => {
        const tokens: TokenHolding[] = res.value
          .map((acc) => {
            const info = acc.account.data.parsed.info;
            return {
              mint: info.mint,
              balance: info.tokenAmount.uiAmountString || "0",
              balanceRaw: info.tokenAmount.amount || "0",
            };
          })
          .filter((t) => t.balance !== "0" && parseFloat(t.balance) > 0);

        const creators = await getCreatorsByMints(tokens.map((t) => t.mint));
        setCreatorMap(creators);
        setHoldings(tokens.map((t) => ({ ...t, creator: creators[t.mint] ?? null })));
      })
      .catch(() => setHoldings([]))
      .finally(() => setHoldingsLoading(false));
  }, [walletAddr, connection]);

  // Resolve creator info for recent trades
  useEffect(() => {
    if (!profile?.recentTrades.length) return;
    const mints = [...new Set(profile.recentTrades.map((t) => t.creatorMint))];
    const missing = mints.filter((m) => !creatorMap[m]);
    if (missing.length === 0) return;
    getCreatorsByMints(missing).then((res) => {
      setCreatorMap((prev) => ({ ...prev, ...res }));
    });
  }, [profile, creatorMap]);

  const memberDate = profile?.memberSince
    ? new Date(profile.memberSince).toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : null;

  const isLoading = profileLoading && badgesLoading;

  if (isLoading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="rounded-2xl p-8 border border-white/8 animate-pulse" style={{ background: "rgba(8,8,22,0.9)" }}>
          <div className="flex items-center gap-5 mb-6">
            <div className="w-14 h-14 rounded-full bg-white/10" />
            <div className="space-y-2 flex-1">
              <div className="h-5 bg-white/10 rounded w-48" />
              <div className="h-3 bg-white/5 rounded w-32" />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-16 bg-white/5 rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Hero */}
      <div
        className="rounded-2xl p-6 sm:p-8 border border-white/8 relative overflow-hidden"
        style={{ background: "rgba(8,8,22,0.9)" }}
      >
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: walletGradient(walletAddr) }}
        />

        <div className="flex items-center gap-5 mb-6 relative z-10">
          {profile?.creator?.avatarUrl ? (
            <Image
              src={profile.creator.avatarUrl}
              alt={profile.creator.displayName}
              width={56} height={56}
              className="w-14 h-14 rounded-full flex-shrink-0 shadow-lg ring-2 ring-white/10 object-cover"
              unoptimized
            />
          ) : (
            <div
              className="w-14 h-14 rounded-full flex-shrink-0 shadow-lg ring-2 ring-white/10"
              style={{ background: walletGradient(walletAddr) }}
            />
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {profile?.creator ? (
                <Link href={`/creators/${profile.creator.handle}`} className="text-lg font-bold text-white/90 hover:text-neon-cyan transition-colors">
                  {profile.creator.displayName}
                </Link>
              ) : (
                <span className="font-mono text-lg font-bold text-white/90">{shortenAddress(walletAddr, 6)}</span>
              )}
              <button
                title="Copy address"
                onClick={() => navigator.clipboard.writeText(walletAddr)}
                className="text-white/30 hover:text-white/60 transition"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              </button>
              <a
                href={solscanAccountUrl(walletAddr)}
                target="_blank"
                rel="noopener noreferrer"
                className="text-white/30 hover:text-neon-cyan transition text-xs font-mono"
              >
                Solscan
              </a>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              {profile?.creator && (
                <span className="font-mono text-xs text-white/30">{shortenAddress(walletAddr, 4)}</span>
              )}
              {memberDate && (
                <span className="text-xs text-white/30">{profile?.creator ? "·" : "Member since"} {memberDate}</span>
              )}
            </div>
          </div>
        </div>

        {/* Badge showcase */}
        <div className="pt-5 border-t border-white/[0.06] relative z-10">
          <div className="flex items-center gap-2 mb-3">
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "rgba(255,255,255,0.45)", display: "inline-block", flexShrink: 0 }} />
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
            <BadgeGrid earnedBadges={badges} hideShare />
          ) : (
            <BadgeGrid earnedBadges={badges} compact hideShare />
          )}
        </div>
      </div>

      {/* Insider Score */}
      <InsiderScore badges={badges} />

      {/* Stats Bar */}
      {profile && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Positions", value: String(profile.stats.totalPositions), color: "#00f2ff", dot: "#00f2ff" },
            { label: "Win Rate", value: profile.stats.winRate != null ? `${Math.round(profile.stats.winRate)}%` : "—", color: "#00ff88", dot: "#00ff88" },
            { label: "Dividends", value: `$${(Number(profile.stats.totalDividendsUsdcClaimed) / 1_000_000).toFixed(2)}`, color: "#fbbf24", dot: "#fbbf24" },
            { label: "Total Trades", value: String(profile.stats.totalTradeCount), color: "#8B5CF6", dot: "#8B5CF6" },
          ].map(({ label, value, color, dot }) => (
            <div
              key={label}
              className="rounded-xl px-4 py-3.5 flex flex-col gap-1"
              style={{ background: "rgba(6,6,16,0.85)", border: `1px solid ${dot}30` }}
            >
              <div className="flex items-center gap-1.5">
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: dot, boxShadow: `0 0 6px ${dot}`, display: "inline-block", flexShrink: 0 }} />
                <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">{label}</span>
              </div>
              <div className="text-xl font-black font-mono leading-none" style={{ color }}>{value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Holdings + Stats Side by Side */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Holdings */}
        <div className="lg:col-span-3 rounded-2xl overflow-hidden flex flex-col" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(0,242,255,0.15)" }}>
          <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06] flex-shrink-0">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#00f2ff", boxShadow: "0 0 8px #00f2ff", display: "inline-block", flexShrink: 0 }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Holdings</span>
          </div>

          {holdingsLoading ? (
            <div className="divide-y divide-white/[0.04]">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-5 py-3.5">
                  <div className="w-8 h-8 bg-white/5 rounded-full animate-pulse" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 bg-white/5 rounded animate-pulse w-24" />
                    <div className="h-2 bg-white/5 rounded animate-pulse w-16" />
                  </div>
                  <div className="h-3 bg-white/5 rounded animate-pulse w-20" />
                </div>
              ))}
            </div>
          ) : holdings.length > 0 ? (
            <div className="divide-y divide-white/[0.04] overflow-y-auto max-h-[350px] [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
              {holdings
                .filter((h) => h.creator)
                .sort((a, b) => parseFloat(b.balance) - parseFloat(a.balance))
                .map((h) => (
                  <Link
                    key={h.mint}
                    href={`/creators/${h.creator!.handle}`}
                    className="flex items-center gap-3 px-5 py-3.5 hover:bg-white/[0.02] transition-colors"
                  >
                    {h.creator?.avatarUrl ? (
                      <Image src={h.creator.avatarUrl} alt="" width={32} height={32} className="w-8 h-8 rounded-full object-cover flex-shrink-0" unoptimized />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-neon-purple/30 to-neon-cyan/30 flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-white/90 truncate">{h.creator?.displayName ?? shortenAddress(h.mint)}</div>
                      <div className="text-[10px] text-white/30 font-mono">@{h.creator?.handle}</div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-bold font-mono text-white/90">{formatShares(parseFloat(h.balance))}</div>
                      <div className="text-[10px] font-mono text-white/30">shares</div>
                    </div>
                  </Link>
                ))}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center min-h-[140px] px-6">
              <p className="text-white/25 text-sm text-center">No creator token holdings found.</p>
            </div>
          )}
        </div>

        {/* Volume + Extra Stats */}
        <div className="lg:col-span-2 rounded-2xl overflow-hidden flex flex-col" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.15)" }}>
          <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06] flex-shrink-0">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block", flexShrink: 0 }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Stats</span>
          </div>

          {profile ? (
            <div className="divide-y divide-white/[0.04]">
              {[
                { label: "Total Volume", value: `${formatSOL(profile.stats.totalVolumeLamports)} SOL` },
                { label: "Wins", value: String(profile.stats.winsCount) },
                { label: "Losses", value: String(profile.stats.lossesCount) },
                { label: "Unique Creators", value: String(profile.stats.totalPositions) },
                { label: "Dividends Claimed", value: `$${(Number(profile.stats.totalDividendsUsdcClaimed) / 1_000_000).toFixed(2)}` },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-center justify-between px-5 py-3">
                  <span className="text-xs text-white/40">{label}</span>
                  <span className="text-sm font-bold font-mono text-white/80">{value}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center min-h-[140px]">
              <p className="text-white/25 text-sm">No trading activity yet.</p>
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "rgba(255,255,255,0.35)", display: "inline-block", flexShrink: 0 }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Recent Activity</span>
        </div>

        {profile?.recentTrades.length ? (
          <div className="divide-y divide-white/[0.04] overflow-y-auto max-h-[420px] [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
            {profile.recentTrades.map((t) => {
              const creator = creatorMap[t.creatorMint];
              return (
                <div key={t.txSignature} className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.02] transition-colors">
                  {/* Buy/Sell indicator */}
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 text-[11px] font-black"
                    style={{
                      background: t.isBuy ? "rgba(0,255,136,0.1)" : "rgba(239,68,68,0.1)",
                      color: t.isBuy ? "#00ff88" : "#EF4444",
                      border: `1px solid ${t.isBuy ? "rgba(0,255,136,0.2)" : "rgba(239,68,68,0.2)"}`,
                    }}
                  >
                    {t.isBuy ? "B" : "S"}
                  </div>

                  {/* Creator + amount */}
                  <div className="flex-1 min-w-0">
                    {creator ? (
                      <Link href={`/creators/${creator.handle}`} className="text-sm font-semibold text-white/90 hover:text-neon-cyan transition-colors truncate block">
                        {creator.displayName}
                      </Link>
                    ) : (
                      <span className="text-sm font-mono text-white/50 truncate block">{shortenAddress(t.creatorMint)}</span>
                    )}
                    <div className="text-[10px] text-white/30 font-mono">
                      {t.isBuy ? "+" : "-"}{formatShares(Number(t.tokenAmount))} shares @ {formatSOL(t.pricePerToken)} SOL
                    </div>
                  </div>

                  {/* SOL amount + time */}
                  <div className="text-right flex-shrink-0">
                    <div className="text-sm font-bold font-mono" style={{ color: t.isBuy ? "#00ff88" : "#EF4444" }}>
                      {t.isBuy ? "-" : "+"}{formatSOL(t.solAmount)} SOL
                    </div>
                    <div className="flex items-center gap-1.5 justify-end">
                      <span className="text-[10px] text-white/25">{timeAgo(t.timestamp)}</span>
                      <a
                        href={solscanTxUrl(t.txSignature)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-white/20 hover:text-neon-cyan transition"
                        title="View on Solscan"
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                          <polyline points="15 3 21 3 21 9" />
                          <line x1="10" y1="14" x2="21" y2="3" />
                        </svg>
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center justify-center min-h-[120px] px-6">
            <p className="text-white/25 text-sm text-center">No trading activity yet.</p>
          </div>
        )}
      </div>
    </div>
  );
}
