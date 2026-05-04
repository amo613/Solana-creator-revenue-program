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

function PanelHeader({ dot, title, badge }: { dot?: string; title: string; badge?: React.ReactNode }) {
  return (
    <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ width: 6, height: 6, borderRadius: "50%", background: dot ?? "var(--lime)", boxShadow: dot ? `0 0 6px ${dot}` : "0 0 6px rgba(210,255,58,0.5)", flexShrink: 0 }} />
      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>{title}</span>
      {badge && <div style={{ marginLeft: "auto" }}>{badge}</div>}
    </div>
  );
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
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!walletAddr) return;
    setProfileLoading(true);
    getPublicProfile(walletAddr).then(setProfile).catch(() => setProfile(null)).finally(() => setProfileLoading(false));
    setBadgesLoading(true);
    getBadges(walletAddr).then((res) => {
      const seen = new Set<string>();
      const unique = (res.badges ?? []).filter((b: BadgeData) => { if (seen.has(b.badgeType)) return false; seen.add(b.badgeType); return true; });
      setBadges(unique);
    }).catch(() => setBadges([])).finally(() => setBadgesLoading(false));
  }, [walletAddr]);

  useEffect(() => {
    if (!walletAddr) return;
    setHoldingsLoading(true);
    let pk: PublicKey;
    try { pk = new PublicKey(walletAddr); } catch { setHoldingsLoading(false); return; }
    connection.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_2022_PROGRAM_ID }).then(async (res) => {
      const tokens: TokenHolding[] = res.value.map((acc) => {
        const info = acc.account.data.parsed.info;
        return { mint: info.mint, balance: info.tokenAmount.uiAmountString || "0", balanceRaw: info.tokenAmount.amount || "0" };
      }).filter((t) => t.balance !== "0" && parseFloat(t.balance) > 0);
      const creators = await getCreatorsByMints(tokens.map((t) => t.mint));
      setCreatorMap(creators);
      setHoldings(tokens.map((t) => ({ ...t, creator: creators[t.mint] ?? null })));
    }).catch(() => setHoldings([])).finally(() => setHoldingsLoading(false));
  }, [walletAddr, connection]);

  useEffect(() => {
    if (!profile?.recentTrades.length) return;
    const mints = [...new Set(profile.recentTrades.map((t) => t.creatorMint))];
    const missing = mints.filter((m) => !creatorMap[m]);
    if (missing.length === 0) return;
    getCreatorsByMints(missing).then((res) => setCreatorMap((prev) => ({ ...prev, ...res })));
  }, [profile, creatorMap]);

  const memberDate = profile?.memberSince
    ? new Date(profile.memberSince).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : null;

  const handleCopy = () => {
    navigator.clipboard.writeText(walletAddr);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (profileLoading && badgesLoading) {
    return (
      <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 24px" }}>
          <div className="panel rounded-2xl animate-pulse" style={{ height: 180 }} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginTop: 16 }}>
            {[...Array(4)].map((_, i) => <div key={i} className="panel rounded-xl animate-pulse" style={{ height: 80 }} />)}
          </div>
        </div>
      </div>
    );
  }

  const statsConfig = [
    { label: "Positions", value: String(profile?.stats.totalPositions ?? "—"), color: "var(--lime)", dot: "var(--lime)" },
    { label: "Win Rate", value: profile?.stats.winRate != null ? `${Math.round(profile.stats.winRate)}%` : "—", color: "var(--up)", dot: "var(--up)" },
    { label: "Dividends", value: `$${(Number(profile?.stats.totalDividendsUsdcClaimed ?? 0) / 1_000_000).toFixed(2)}`, color: "#fbbf24", dot: "#fbbf24" },
    { label: "Total Trades", value: String(profile?.stats.totalTradeCount ?? "—"), color: "#8B5CF6", dot: "#8B5CF6" },
  ];

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>

      {/* Hero */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div style={{ maxWidth: 900, margin: "0 auto", padding: "32px 24px 28px", position: "relative", zIndex: 10 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 16 }}>
            / Public Profile
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {/* Avatar */}
            <div style={{ width: 64, height: 64, borderRadius: "50%", flexShrink: 0, overflow: "hidden", border: "2px solid var(--line-2)" }}>
              {profile?.creator?.avatarUrl ? (
                <Image src={profile.creator.avatarUrl} alt={profile.creator.displayName} width={64} height={64} style={{ width: "100%", height: "100%", objectFit: "cover" }} unoptimized />
              ) : (
                <div style={{ width: "100%", height: "100%", background: walletGradient(walletAddr) }} />
              )}
            </div>

            {/* Name + address */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                {profile?.creator ? (
                  <Link href={`/creators/${profile.creator.handle}`} style={{ fontSize: 22, fontWeight: 800, color: "var(--ink-0)", textDecoration: "none", letterSpacing: "-0.02em" }}>
                    {profile.creator.displayName}
                  </Link>
                ) : (
                  <span style={{ fontSize: 22, fontWeight: 800, color: "var(--ink-0)", fontFamily: "var(--font-mono)", letterSpacing: "-0.02em" }}>
                    {shortenAddress(walletAddr, 6)}
                  </span>
                )}
                {memberDate && (
                  <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Member {memberDate}</span>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 6, flexWrap: "wrap" }}>
                <span style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{shortenAddress(walletAddr, 8)}</span>
                <button onClick={handleCopy} title="Copy address" style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", alignItems: "center", gap: 4, color: copied ? "var(--lime)" : "var(--ink-3)", fontSize: 11, fontFamily: "var(--font-mono)", transition: "color 0.15s" }}>
                  {copied ? (
                    <><svg width="11" height="11" viewBox="0 0 12 12" fill="none"><path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> Copied</>
                  ) : (
                    <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg> Copy</>
                  )}
                </button>
                <a href={solscanAccountUrl(walletAddr)} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textDecoration: "none", display: "flex", alignItems: "center", gap: 4 }}>
                  Solscan
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "24px 24px 60px" }}>

        {/* Stats strip */}
        {profile && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 12, marginBottom: 24 }}>
            {statsConfig.map(({ label, value, color, dot }) => (
              <div key={label} className="panel rounded-xl" style={{ padding: "16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  <div style={{ width: 5, height: 5, borderRadius: "50%", background: dot, flexShrink: 0 }} />
                  <span style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{label}</span>
                </div>
                <div style={{ fontSize: 22, fontWeight: 800, fontFamily: "var(--font-mono)", color, lineHeight: 1 }}>{value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Badges */}
        <div className="panel rounded-2xl" style={{ overflow: "hidden", marginBottom: 20 }}>
          <PanelHeader dot="rgba(255,255,255,0.4)" title="Badges" badge={
            badges.length > 0 ? (
              <button onClick={() => setShowAllBadges(v => !v)} style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--lime)", fontFamily: "var(--font-mono)", background: "none", border: "none", cursor: "pointer" }}>
                {showAllBadges ? "Weniger" : `Alle ${badges.length} anzeigen`}
              </button>
            ) : undefined
          } />
          <div style={{ padding: "16px 20px" }}>
            {badgesLoading ? (
              <div style={{ display: "flex", gap: 12 }}>
                {[...Array(4)].map((_, i) => <div key={i} style={{ width: 72, height: 88, background: "var(--bg-2)", borderRadius: 12 }} className="animate-pulse" />)}
              </div>
            ) : showAllBadges ? (
              <BadgeGrid earnedBadges={badges} hideShare />
            ) : (
              <BadgeGrid earnedBadges={badges} compact hideShare />
            )}
          </div>
        </div>

        {/* Insider Score */}
        <div style={{ marginBottom: 20 }}>
          <InsiderScore badges={badges} />
        </div>

        {/* Holdings + Stats */}
        <div style={{ display: "grid", gridTemplateColumns: "3fr 2fr", gap: 16, marginBottom: 20 }}>

          {/* Holdings */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <PanelHeader title="Holdings" />
            {holdingsLoading ? (
              <div>
                {[...Array(3)].map((_, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 20px", borderBottom: "1px solid var(--line-1)" }}>
                    <div style={{ width: 32, height: 32, borderRadius: "50%", background: "var(--bg-2)" }} className="animate-pulse" />
                    <div style={{ flex: 1 }}>
                      <div style={{ height: 12, background: "var(--bg-2)", borderRadius: 4, width: "60%", marginBottom: 6 }} className="animate-pulse" />
                      <div style={{ height: 9, background: "var(--bg-2)", borderRadius: 4, width: "40%" }} className="animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : holdings.filter(h => h.creator).length > 0 ? (
              <div style={{ maxHeight: 320, overflowY: "auto", scrollbarWidth: "none" }}>
                {holdings.filter(h => h.creator).sort((a, b) => parseFloat(b.balance) - parseFloat(a.balance)).map((h) => (
                  <Link key={h.mint} href={`/creators/${h.creator!.handle}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: "1px solid var(--line-1)", textDecoration: "none", transition: "background 0.15s" }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--bg-2)"; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                  >
                    {h.creator?.avatarUrl ? (
                      <Image src={h.creator.avatarUrl} alt="" width={32} height={32} style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} unoptimized />
                    ) : (
                      <div style={{ width: 32, height: 32, borderRadius: "50%", background: "linear-gradient(135deg, rgba(139,92,246,0.3), rgba(210,255,58,0.15))", flexShrink: 0 }} />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-0)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.creator?.displayName ?? shortenAddress(h.mint)}</div>
                      <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>@{h.creator?.handle}</div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>{formatShares(parseFloat(h.balance))}</div>
                      <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>shares</div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 120, padding: "0 20px" }}>
                <p style={{ fontSize: 13, color: "var(--ink-3)", textAlign: "center" }}>Keine Creator-Token Holdings gefunden.</p>
              </div>
            )}
          </div>

          {/* Stats */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <PanelHeader dot="#8B5CF6" title="Stats" />
            {profile ? (
              <div>
                {[
                  { label: "Total Volume", value: `${formatSOL(profile.stats.totalVolumeLamports)} SOL` },
                  { label: "Wins", value: String(profile.stats.winsCount) },
                  { label: "Losses", value: String(profile.stats.lossesCount) },
                  { label: "Unique Creators", value: String(profile.stats.totalPositions) },
                  { label: "Dividends Claimed", value: `$${(Number(profile.stats.totalDividendsUsdcClaimed) / 1_000_000).toFixed(2)}` },
                ].map(({ label, value }, i, arr) => (
                  <div key={label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 20px", borderBottom: i < arr.length - 1 ? "1px solid var(--line-1)" : "none" }}>
                    <span style={{ fontSize: 12, color: "var(--ink-3)" }}>{label}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>{value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 120 }}>
                <p style={{ fontSize: 13, color: "var(--ink-3)" }}>Keine Aktivität.</p>
              </div>
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
          <PanelHeader dot="rgba(255,255,255,0.35)" title="Recent Activity" />
          {profile?.recentTrades.length ? (
            <div style={{ maxHeight: 400, overflowY: "auto", scrollbarWidth: "none" }}>
              {profile.recentTrades.map((t) => {
                const creator = creatorMap[t.creatorMint];
                return (
                  <div key={t.txSignature} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: "1px solid var(--line-1)", transition: "background 0.15s" }}
                    onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "var(--bg-2)"; }}
                    onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
                  >
                    {/* Type badge */}
                    <div style={{ width: 32, height: 32, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: 11, fontWeight: 800, fontFamily: "var(--font-mono)", background: t.isBuy ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)", color: t.isBuy ? "var(--up)" : "var(--down)", border: `1px solid ${t.isBuy ? "rgba(61,220,151,0.25)" : "rgba(255,90,106,0.25)"}` }}>
                      {t.isBuy ? "B" : "S"}
                    </div>

                    {/* Creator + detail */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {creator ? (
                        <Link href={`/creators/${creator.handle}`} style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-0)", textDecoration: "none", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {creator.displayName}
                        </Link>
                      ) : (
                        <span style={{ fontSize: 13, fontFamily: "var(--font-mono)", color: "var(--ink-2)", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shortenAddress(t.creatorMint)}</span>
                      )}
                      <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
                        {t.isBuy ? "+" : "-"}{formatShares(Number(t.tokenAmount))} shares @ {formatSOL(t.pricePerToken)} SOL
                      </div>
                    </div>

                    {/* Amount + time */}
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, fontFamily: "var(--font-mono)", color: t.isBuy ? "var(--up)" : "var(--down)" }}>
                        {t.isBuy ? "-" : "+"}{formatSOL(t.solAmount)} SOL
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", marginTop: 2 }}>
                        <span style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{timeAgo(t.timestamp)}</span>
                        <a href={solscanTxUrl(t.txSignature)} target="_blank" rel="noopener noreferrer" style={{ color: "var(--ink-3)", display: "flex" }}>
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                            <polyline points="15 3 21 3 21 9"/>
                            <line x1="10" y1="14" x2="21" y2="3"/>
                          </svg>
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 100 }}>
              <p style={{ fontSize: 13, color: "var(--ink-3)" }}>Keine Handelsaktivität vorhanden.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
