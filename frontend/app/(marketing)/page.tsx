import Link from "next/link";
import Image from "next/image";
import type { CreatorSummary } from "@/lib/api";
import type { MktStats, MktCampaign, MktBrand } from "@/lib/marketplace";
import { formatSOL } from "@/lib/format";
import { LandingActivityBar } from "./components/LandingComponents";
import ValuationTool from "./components/ValuationTool";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

interface PlatformStats {
  creatorsListed: number;
  totalHolders: number;
  volumeTradedSol: number;
  activeIpos: number;
}

interface BatchPrice {
  pricePerToken: string;
  changePct24h: number;
}

async function safeFetch<T>(url: string, init: RequestInit, fallback: T): Promise<T> {
  try {
    const res = await fetch(url, init);
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

async function getPlatformStats(): Promise<PlatformStats> {
  const fallback = { creatorsListed: 0, totalHolders: 0, volumeTradedSol: 0, activeIpos: 0 };
  if (!API_BASE) return fallback;
  return safeFetch(`${API_BASE}/api/platform/stats`, { next: { revalidate: 300 } } as RequestInit, fallback);
}

async function getMarketplaceStats(): Promise<MktStats> {
  const fallback: MktStats = { openCampaigns: 0, escrowLockedUsdc: "0", paidToCreatorsUsdc: "0", brands: 0 };
  if (!API_BASE) return fallback;
  return safeFetch(`${API_BASE}/api/marketplace/stats`, { next: { revalidate: 120 } } as RequestInit, fallback);
}

async function getLiveIpos(): Promise<CreatorSummary[]> {
  if (!API_BASE) return [];
  const data = await safeFetch<{ creators?: CreatorSummary[] }>(
    `${API_BASE}/api/creators?status=IPO_ACTIVE&limit=3&page=1&sort=newest`,
    { next: { revalidate: 30 } } as RequestInit,
    {}
  );
  return data.creators ?? [];
}

async function getTopCreators(): Promise<CreatorSummary[]> {
  if (!API_BASE) return [];
  const data = await safeFetch<{ creators?: CreatorSummary[] }>(
    `${API_BASE}/api/creators?status=LISTED&limit=8&page=1&sort=newest`,
    { next: { revalidate: 60 } } as RequestInit,
    {}
  );
  return data.creators ?? [];
}

// Recent public campaigns (deals + quests) for the brand-marketplace cards.
async function getRecentDeals(): Promise<MktCampaign[]> {
  if (!API_BASE) return [];
  const data = await safeFetch<MktCampaign[]>(
    `${API_BASE}/api/marketplace/campaigns?sort=newest`,
    { next: { revalidate: 60 } } as RequestInit,
    []
  );
  return Array.isArray(data) ? data : [];
}

async function getBrands(): Promise<MktBrand[]> {
  if (!API_BASE) return [];
  const data = await safeFetch<MktBrand[]>(
    `${API_BASE}/api/marketplace/brands`,
    { next: { revalidate: 120 } } as RequestInit,
    []
  );
  return Array.isArray(data) ? data : [];
}

// Live price + 24h change for the Top Movers table — DB-only batch endpoint (no RPC).
async function getPrices(mints: string[]): Promise<Record<string, BatchPrice>> {
  if (!API_BASE || mints.length === 0) return {};
  const data = await safeFetch<{ prices?: Record<string, BatchPrice> }>(
    `${API_BASE}/api/trading/prices`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mints }) } as RequestInit,
    {}
  );
  return data.prices ?? {};
}

interface ActivityEvent {
  type: "BUY" | "SELL" | "PRESALE_BUY" | "IPO_LAUNCHED" | "DIVIDEND_FUNDED" | "NEW_CREATOR" | "ANNOUNCEMENT";
  handle: string;
  label: string;
  detail: string;
  timestamp: number;
}

async function getRecentActivity(): Promise<ActivityEvent[]> {
  if (!API_BASE) return [];
  const data = await safeFetch<{ events?: ActivityEvent[] }>(
    `${API_BASE}/api/activity/recent`,
    { next: { revalidate: 10 } } as RequestInit,
    {}
  );
  return (data.events ?? []).slice(0, 6);
}

// Native-unit USD-ish formatter for USDC amounts (6 decimals) — marketplace money only.
const fmtUsd = (raw: string | number | null | undefined): string => {
  if (raw == null) return "$0";
  const n = Number(raw) / 1e6;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
};

function dealStatus(status: string): { label: string; color: string; bg: string; border: string } {
  switch (status) {
    case "ACTIVE":
    case "FUNDED":
      return { label: status === "FUNDED" ? "Funded" : "Active", color: "var(--up)", bg: "rgba(61,220,151,0.1)", border: "rgba(61,220,151,0.25)" };
    case "COMPLETING":
      return { label: "Completing", color: "#fbbf24", bg: "rgba(251,191,36,0.1)", border: "rgba(251,191,36,0.25)" };
    case "SETTLED":
      return { label: "Settled", color: "var(--ink-3)", bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.1)" };
    default:
      return { label: status.replace(/_/g, " ").toLowerCase(), color: "var(--ink-2)", bg: "rgba(255,255,255,0.04)", border: "rgba(255,255,255,0.1)" };
  }
}

function CreatorAvatar({ handle, avatarUrl, size = 28 }: { handle: string; avatarUrl?: string | null; size?: number }) {
  if (avatarUrl) {
    return (
      <Image src={avatarUrl} alt={handle} width={size} height={size}
        className="rounded-full object-cover flex-shrink-0"
        style={{ width: size, height: size, border: "1px solid rgba(255,255,255,0.08)" }}
        unoptimized />
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center font-mono font-semibold flex-shrink-0"
      style={{
        width: size, height: size,
        fontSize: size * 0.38,
        background: "linear-gradient(135deg, rgba(210,255,58,0.22), rgba(210,255,58,0.44))",
        border: "1px solid rgba(255,255,255,0.1)",
        color: "var(--lime)",
      }}
    >
      {handle.slice(0, 1).toUpperCase()}
    </div>
  );
}

// Square logo for a brand (real logoUrl) or an initial fallback.
function BrandMark({ name, logoUrl, size = 22 }: { name: string; logoUrl?: string | null; size?: number }) {
  if (logoUrl) {
    return (
      <Image src={logoUrl} alt={name} width={size} height={size} unoptimized
        className="object-cover flex-shrink-0"
        style={{ width: size, height: size, borderRadius: 6, border: "1px solid rgba(255,255,255,0.08)" }} />
    );
  }
  return (
    <div className="flex items-center justify-center flex-shrink-0 font-mono font-semibold" style={{
      width: size, height: size, borderRadius: 6, fontSize: size * 0.42,
      background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "var(--ink-1)",
    }}>
      {name.slice(0, 1).toUpperCase()}
    </div>
  );
}

export default async function Home() {
  const [liveIpos, stats, topCreators, recentActivity, mktStats, deals, brands] = await Promise.all([
    getLiveIpos(), getPlatformStats(), getTopCreators(), getRecentActivity(), getMarketplaceStats(), getRecentDeals(), getBrands(),
  ]);

  // Top Movers: enrich the listed creators with live price + 24h change, sort by mover.
  const moverMints = topCreators.map((c) => c.tokenMint).filter((m): m is string => !!m);
  const prices = await getPrices(moverMints);
  const movers = topCreators
    .map((c) => {
      const p = c.tokenMint ? prices[c.tokenMint] : undefined;
      return { c, price: p?.pricePerToken ?? "0", change: p?.changePct24h ?? 0 };
    })
    .sort((a, b) => b.change - a.change);

  const dealCards = deals.filter((d) => d.brand && Number(d.budgetUsdc) > 0).slice(0, 3);
  const brandList = brands.filter((b) => b.name).slice(0, 12);

  const fmtCompact = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  };

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>

      {/* ── HERO ─────────────────────────────────────────────────────── */}
      <section style={{ position: "relative", overflow: "hidden" }}>
        {/* Grid bg */}
        <div style={{
          position: "absolute", inset: 0,
          backgroundImage: "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse at 50% 30%, black 30%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 30%, black 30%, transparent 75%)",
          pointerEvents: "none",
        }} />
        {/* Lime glow */}
        <div style={{
          position: "absolute", top: "20%", left: "50%", transform: "translateX(-50%)",
          width: 900, height: 500, borderRadius: "50%",
          background: "radial-gradient(ellipse, rgba(210,255,58,0.12), transparent 70%)",
          filter: "blur(40px)", pointerEvents: "none",
        }} />

        <div className="relative max-w-[1280px] mx-auto text-center px-4 sm:px-8 pt-16 sm:pt-24 pb-10 sm:pb-12">
          {/* Two-markets badge */}
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 28 }}>
            <span style={{
              display: "inline-flex", alignItems: "center", gap: 8,
              padding: "5px 14px", borderRadius: 999,
              background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)",
              color: "var(--lime)",
              fontFamily: "var(--font-mono)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em",
            }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px var(--lime)", animation: "dot-pulse 1.8s ease-in-out infinite", flexShrink: 0 }} />
              Two markets · one creator economy
            </span>
          </div>

          {/* Main headline */}
          <h1 style={{
            fontFamily: "var(--font-sans)", fontWeight: 500,
            fontSize: "clamp(40px, 6.4vw, 92px)", lineHeight: 0.98,
            letterSpacing: "-0.04em", margin: "0 auto", maxWidth: 1100,
            color: "var(--ink-0)",
          }}>
            Trade{" "}
            <em style={{ fontFamily: "'Instrument Serif', 'Times New Roman', serif", fontStyle: "italic", fontWeight: 400, color: "var(--lime)", letterSpacing: "-0.01em" }}>
              creators
            </em>
            .
            <br />
            Brands{" "}
            <em style={{ fontFamily: "'Instrument Serif', 'Times New Roman', serif", fontStyle: "italic", fontWeight: 400, color: "var(--lime)", letterSpacing: "-0.01em" }}>
              pay
            </em>
            {" "}them on-chain.
          </h1>

          {/* Subtext */}
          <p style={{
            color: "var(--ink-2)", fontSize: 18, lineHeight: 1.55,
            margin: "28px auto 0", maxWidth: 640,
            fontFamily: "var(--font-sans)",
          }}>
            A stock market where you trade creator tokens — wired to a brand marketplace where those same creators get hired in escrow. Deal revenue pays dividends back to holders. One flywheel, settled on Solana.
          </p>

          {/* CTAs → the two markets */}
          <div style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 36, flexWrap: "wrap" }}>
            <Link href="/creators" className="btn btn-primary" style={{ padding: "12px 22px" }}>
              Start Trading →
            </Link>
            <Link href="/marketplace" className="btn btn-ghost" style={{ padding: "12px 22px" }}>
              Explore Brand Deals
            </Link>
          </div>
        </div>
      </section>

      {/* ── TWO MARKETS ──────────────────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto px-4 sm:px-8 mt-2 sm:mt-4">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-4 items-stretch">
          <Link href="/creators" style={{ textDecoration: "none" }}>
            <div className="panel market-card" style={{ padding: 26, height: "100%", position: "relative", overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
                <span style={{
                  width: 34, height: 34, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime)",
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 17l6-6 4 4 7-7" /><path d="M14 8h6v6" /></svg>
                </span>
                <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em" }}>/ Market</span>
              </div>
              <div style={{ fontSize: 22, fontWeight: 500, letterSpacing: "-0.02em", marginBottom: 6 }}>Trade creator tokens</div>
              <div style={{ fontSize: 13, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>24/7 on-chain AMM · live IPOs · dividends</div>
            </div>
          </Link>

          {/* ONE LOOP connector */}
          <div className="hidden lg:flex" style={{ flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: "0 6px" }}>
            <span style={{
              width: 40, height: 40, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center",
              background: "var(--bg-1)", border: "1px solid var(--line-2, rgba(255,255,255,0.1))", color: "var(--ink-2)",
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M7 10l-3 3 3 3" /><path d="M4 13h11" /><path d="M17 14l3-3-3-3" /><path d="M20 11H9" /></svg>
            </span>
            <span style={{ fontSize: 9, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em" }}>One loop</span>
          </div>

          <Link href="/marketplace" style={{ textDecoration: "none" }}>
            <div className="panel market-card" style={{ padding: 26, height: "100%", position: "relative", overflow: "hidden" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
                <span style={{
                  width: 34, height: 34, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center",
                  background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime)",
                }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></svg>
                </span>
                <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em" }}>/ Marketplace</span>
              </div>
              <div style={{ fontSize: 22, fontWeight: 500, letterSpacing: "-0.02em", marginBottom: 6 }}>Brands hire creators</div>
              <div style={{ fontSize: 13, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>USDC escrow · milestone-released deals</div>
            </div>
          </Link>
        </div>

        {/* Stats strip — all real (trading in SOL, marketplace in USDC) */}
        <div className="grid grid-cols-2 md:grid-cols-4 mt-4" style={{
          border: "1px solid rgba(255,255,255,0.06)",
          borderRadius: 10,
          background: "rgba(12,14,18,0.6)",
          backdropFilter: "blur(10px)",
        }}>
          {[
            { k: "Total Volume", v: `${fmtCompact(Math.round(stats.volumeTradedSol))} SOL`, sub: "Traded all-time" },
            { k: "Active Creators", v: stats.creatorsListed.toLocaleString(), sub: "Listed + in IPO" },
            { k: "Brand Deals", v: fmtUsd(mktStats.escrowLockedUsdc), sub: "In escrow now" },
            { k: "Total Holders", v: stats.totalHolders.toLocaleString(), sub: "Unique wallets" },
          ].map((s, idx) => (
            <div key={idx} className={[
              idx % 2 === 0 ? "border-r border-white/[0.06]" : idx < 3 ? "md:border-r md:border-white/[0.06]" : "",
              idx < 2 ? "border-b border-white/[0.06] md:border-b-0" : "",
            ].join(" ")} style={{ padding: "20px 18px", textAlign: "left" }}>
              <div style={{ color: "var(--ink-3)", fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
              <div style={{ fontFamily: "var(--font-mono)", fontSize: "clamp(20px, 4vw, 32px)", fontWeight: 500, marginTop: 4, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums" }}>{s.v}</div>
              <div style={{ color: "var(--ink-2)", fontSize: 12, marginTop: 2 }}>{s.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── ACTIVITY TICKER ─────────────────────────────────────────── */}
      <LandingActivityBar />

      {/* ── TOP MOVERS + LIVE FEED ───────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-16 px-4 sm:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-[1.6fr_1fr] gap-5">

          {/* Top Movers Table */}
          <div className="panel">
            <div style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              padding: "16px 20px", borderBottom: "1px solid rgba(255,255,255,0.06)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
                  Top Movers · 24h
                </div>
              </div>
              <Link href="/creators" style={{ fontSize: 12, color: "var(--ink-2)", textDecoration: "none" }} className="hover:text-white transition-colors">
                View all →
              </Link>
            </div>
            {movers.length > 0 ? (
              <div className="overflow-x-auto">
              <table style={{ width: "100%", minWidth: 520, borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ color: "var(--ink-3)", fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    <th style={{ textAlign: "left", padding: "10px 20px", fontWeight: 400 }}>#</th>
                    <th style={{ textAlign: "left", padding: "10px 8px", fontWeight: 400 }}>Creator</th>
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 400 }}>Price</th>
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 400 }}>24h %</th>
                    <th style={{ textAlign: "right", padding: "10px 20px", fontWeight: 400 }}>Mkt Cap</th>
                  </tr>
                </thead>
                <tbody>
                  {movers.map(({ c, price, change }, i) => {
                    const up = change >= 0;
                    const hasPrice = price !== "0";
                    return (
                      <tr key={c.handle}
                        style={{ borderTop: "1px solid rgba(255,255,255,0.04)", cursor: "pointer" }}
                        className="hover:bg-[var(--bg-2)] transition-colors"
                      >
                        <td style={{ padding: "12px 20px", color: "var(--ink-3)", fontSize: 11, fontFamily: "var(--font-mono)" }}>
                          {String(i + 1).padStart(2, "0")}
                        </td>
                        <td style={{ padding: "12px 8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                            <CreatorAvatar handle={c.handle} avatarUrl={c.avatarUrl} size={28} />
                            <div>
                              <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, fontWeight: 500 }}>${c.handle.toUpperCase().slice(0, 8)}</div>
                              <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{c.displayName}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: "12px 8px", textAlign: "right", fontFamily: "var(--font-mono)", fontWeight: 500 }}>
                          {hasPrice ? `${formatSOL(price)} SOL` : "—"}
                        </td>
                        <td style={{ padding: "12px 8px", textAlign: "right" }}>
                          {hasPrice ? (
                            <span style={{
                              display: "inline-block", padding: "2px 8px", borderRadius: 3,
                              fontSize: 11, fontFamily: "var(--font-mono)", fontWeight: 500,
                              background: up ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)",
                              color: up ? "var(--up)" : "var(--down)",
                              border: `1px solid ${up ? "rgba(61,220,151,0.2)" : "rgba(255,90,106,0.2)"}`,
                            }}>
                              {up ? "▲" : "▼"} {up ? "+" : ""}{change.toFixed(2)}%
                            </span>
                          ) : (
                            <span style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>—</span>
                          )}
                        </td>
                        <td style={{ padding: "12px 20px", textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>
                          {hasPrice ? `${fmtCompact(Number(price))} SOL` : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            ) : (
              <div style={{ padding: "48px 20px", textAlign: "center" }}>
                <p style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-3)" }}>No creators listed yet</p>
                <Link href="/creator-onboarding/step-1" className="btn btn-primary" style={{ marginTop: 16, display: "inline-flex" }}>
                  Be the first →
                </Link>
              </div>
            )}
          </div>

          {/* Live Activity Feed (real platform events) */}
          <div className="panel hidden lg:block">
            <div style={{
              display: "flex", justifyContent: "space-between", alignItems: "center",
              padding: "16px 20px", borderBottom: "1px solid rgba(255,255,255,0.06)",
            }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 6, height: 6, background: "var(--down)", borderRadius: "50%", animation: "dot-pulse 1.8s ease-in-out infinite", flexShrink: 0 }} />
                <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Live Activity</div>
              </div>
              <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>real-time</span>
            </div>
            <div>
              {recentActivity.length > 0 ? recentActivity.map((ev, i) => {
                const badgeMap: Record<string, { badge: string; bg: string; color: string; border: string }> = {
                  BUY:           { badge: "BUY",   bg: "rgba(61,220,151,0.1)",  color: "var(--up)",   border: "rgba(61,220,151,0.25)" },
                  SELL:          { badge: "SELL",  bg: "rgba(255,90,106,0.1)",  color: "var(--down)", border: "rgba(255,90,106,0.25)" },
                  PRESALE_BUY:   { badge: "IPO",   bg: "rgba(210,255,58,0.1)",  color: "var(--lime)", border: "rgba(210,255,58,0.25)" },
                  IPO_LAUNCHED:  { badge: "IPO",   bg: "rgba(210,255,58,0.1)",  color: "var(--lime)", border: "rgba(210,255,58,0.25)" },
                  DIVIDEND_FUNDED:{ badge: "DIV",  bg: "rgba(251,191,36,0.1)",  color: "#fbbf24",     border: "rgba(251,191,36,0.25)" },
                  NEW_CREATOR:   { badge: "NEW",   bg: "rgba(106,160,255,0.1)", color: "#6aa0ff",     border: "rgba(106,160,255,0.25)" },
                  ANNOUNCEMENT:  { badge: "INFO",  bg: "rgba(255,255,255,0.05)",color: "var(--ink-2)",border: "rgba(255,255,255,0.1)" },
                };
                const bc = badgeMap[ev.type] ?? badgeMap.BUY;
                const now = Date.now();
                const diffMs = now - ev.timestamp;
                const diffMin = Math.floor(diffMs / 60_000);
                const timeStr = diffMin < 1 ? "now" : diffMin < 60 ? `${diffMin}m` : `${Math.floor(diffMin / 60)}h`;
                return (
                  <div key={i} style={{
                    padding: "12px 20px", borderTop: i ? "1px solid rgba(255,255,255,0.04)" : "none",
                    display: "flex", gap: 12, alignItems: "flex-start",
                  }}>
                    <span style={{
                      padding: "2px 7px", borderRadius: 3,
                      fontSize: 9, fontFamily: "var(--font-mono)", textTransform: "uppercase" as const, fontWeight: 600,
                      letterSpacing: "0.06em", flexShrink: 0, marginTop: 2,
                      background: bc.bg, color: bc.color, border: `1px solid ${bc.border}`,
                    }}>
                      {bc.badge}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 2 }}>
                        <span style={{ color: "var(--ink-0)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", flex: 1, whiteSpace: "nowrap" as const }}>{ev.label}</span>
                        <span style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 10, flexShrink: 0 }}>{timeStr}</span>
                      </div>
                      <span style={{ color: "var(--ink-3)", fontSize: 11 }}>{ev.detail}</span>
                    </div>
                  </div>
                );
              }) : (
                <div style={{ padding: "32px 20px", textAlign: "center" }}>
                  <p style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-3)" }}>No activity yet</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── BRAND MARKETPLACE ────────────────────────────────────────── */}
      {(dealCards.length > 0 || brandList.length > 0) && (
        <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end mb-9 gap-4">
            <div>
              <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
                / Brand Marketplace · New
              </div>
              <h2 style={{ fontSize: "clamp(28px, 3vw, 44px)", fontWeight: 500, letterSpacing: "-0.035em", margin: 0, maxWidth: 640, lineHeight: 1.05 }}>
                Brands are{" "}
                <em style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "var(--lime)" }}>paying creators</em>
                {" "}on-chain.
              </h2>
            </div>
            <div style={{ maxWidth: 340 }}>
              <p style={{ color: "var(--ink-2)", fontSize: 14, lineHeight: 1.55, margin: "0 0 10px" }}>
                Escrow-funded, milestone-released brand deals — and the revenue that funds creator dividends.
              </p>
              <Link href="/marketplace" style={{ fontSize: 13, color: "var(--lime)", textDecoration: "none" }} className="hover:opacity-80 transition-opacity">
                Enter the Marketplace →
              </Link>
            </div>
          </div>

          {/* Brand logos (real brands) */}
          {brandList.length > 0 && (
            <div className="panel" style={{ padding: "18px 20px", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                <span style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em" }}>Funding creators</span>
                {brandList.map((b) => (
                  <Link key={b.id} href={`/marketplace/brands/${b.id}`} style={{ textDecoration: "none" }}>
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 8, padding: "5px 12px 5px 6px", borderRadius: 999,
                      background: "var(--bg-1)", border: "1px solid rgba(255,255,255,0.08)",
                    }} className="hover:border-white/20 transition-colors">
                      <BrandMark name={b.name} logoUrl={b.logoUrl} size={20} />
                      <span style={{ fontSize: 13, color: "var(--ink-1)" }}>{b.name}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Recent deal cards (real campaigns) */}
          {dealCards.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {dealCards.map((d) => {
                const st = dealStatus(d.status);
                return (
                  <Link key={d.id} href={`/marketplace/campaigns/${d.id}`} style={{ textDecoration: "none" }}>
                    <div className="panel" style={{ padding: 20, cursor: "pointer", height: "100%" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 16 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <BrandMark name={d.brand!.name} logoUrl={d.brand!.logoUrl} size={36} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.brand!.name}</div>
                            <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
                              {(d.category ?? "Brand")} · {d.mode === "QUEST" ? "Quest" : "Deal"}
                            </div>
                          </div>
                        </div>
                        <span style={{
                          display: "inline-flex", alignItems: "center", gap: 5, flexShrink: 0,
                          padding: "3px 9px", borderRadius: 999, fontSize: 10, fontFamily: "var(--font-mono)",
                          textTransform: "uppercase", letterSpacing: "0.04em",
                          background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                        }}>
                          <span style={{ width: 5, height: 5, borderRadius: "50%", background: st.color }} />
                          {st.label}
                        </span>
                      </div>

                      <div style={{ fontSize: 15, fontWeight: 500, letterSpacing: "-0.01em", lineHeight: 1.3, marginBottom: 18, minHeight: 40 }}>
                        {d.title}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 14 }}>
                        <span style={{ fontSize: 13, color: "var(--lime)", fontFamily: "var(--font-mono)" }}>View deal →</span>
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: 18, fontWeight: 500 }}>{fmtUsd(d.budgetUsdc)}</span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ── THE KLOUT FLYWHEEL ───────────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end mb-9 gap-4">
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em" }}>
            / The Klout Flywheel
          </div>
          <div style={{ color: "var(--ink-2)", fontSize: 14, maxWidth: 460, lineHeight: 1.55 }}>
            Brand spend becomes creator revenue becomes{" "}
            <span style={{ color: "var(--lime)" }}>holder dividends</span>.
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { n: "01", t: "Brands fund escrow", d: "USDC is locked on-chain before any work starts — proof of funds, not promises.", hot: false },
            { n: "02", t: "Creators deliver & earn", d: "Milestones release automatically as the AI + platform APIs verify each deliverable.", hot: false },
            { n: "03", t: "Holders collect dividends", d: "Deal revenue flows into quarterly dividends — paid straight to token holders.", hot: true },
          ].map((s) => (
            <div key={s.n} className="panel" style={{
              padding: 24, position: "relative", overflow: "hidden",
              border: s.hot ? "1px solid rgba(210,255,58,0.35)" : undefined,
            }}>
              {s.hot && (
                <div style={{
                  position: "absolute", inset: 0, pointerEvents: "none",
                  background: "radial-gradient(ellipse at 70% 0%, rgba(210,255,58,0.08), transparent 60%)",
                }} />
              )}
              <div style={{ position: "relative" }}>
                <span style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--ink-3)", letterSpacing: "0.06em" }}>{s.n}</span>
                <div style={{ fontSize: 19, fontWeight: 500, margin: "14px 0 10px", letterSpacing: "-0.02em", color: s.hot ? "var(--lime)" : "var(--ink-0)" }}>{s.t}</div>
                <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>{s.d}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── HOW IT WORKS ─────────────────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end mb-9">
          <div>
            <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
              / How it works
            </div>
            <h2 style={{
              fontSize: "clamp(28px, 3vw, 44px)", fontWeight: 500,
              letterSpacing: "-0.035em", margin: 0, maxWidth: 700, lineHeight: 1.05,
              fontFamily: "var(--font-sans)",
            }}>
              From{" "}
              <em style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400, color: "var(--ink-2)" }}>audience</em>
              {" "}to asset, in four steps.
            </h2>
          </div>
          <div className="hidden sm:block" style={{ color: "var(--ink-2)", fontSize: 14, maxWidth: 320, lineHeight: 1.55 }}>
            Creators onboard, verify socials, IPO at a fixed price, then trade on our native AMM. Holders earn quarterly dividends.
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { n: "01", t: "Verify", d: "Connect YouTube, TikTok, and X. Each platform unlocks a multiplier. An admin reviews the application.", badge: "SOCIAL AUTH" },
            { n: "02", t: "IPO", d: "Every token supply is fixed at 1B. Creator chooses how much to offer. Fixed price, 7-day window, or sold out.", badge: "FIXED PRICE" },
            { n: "03", t: "Trade", d: "After sellout, the market moves to our on-chain AMM. Buy, sell, and chart 24/7. 5% of supply seeds liquidity.", badge: "AMM" },
            { n: "04", t: "Dividends", d: "Every 3 months, the creator pays dividends. Holders claim their share directly in USDC.", badge: "QUARTERLY" },
          ].map((s) => (
            <div key={s.n} className="panel" style={{ padding: 24, position: "relative" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
                <span style={{
                  fontFamily: "var(--font-mono)", fontSize: 44, color: "var(--lime)", fontWeight: 300,
                  letterSpacing: "-0.04em", lineHeight: 1,
                }}>
                  {s.n}
                </span>
                <span style={{
                  display: "inline-flex", padding: "3px 8px", borderRadius: 4,
                  fontSize: 9, fontFamily: "var(--font-mono)", letterSpacing: "0.06em", textTransform: "uppercase",
                  background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "var(--ink-2)",
                }}>
                  {s.badge}
                </span>
              </div>
              <div style={{ fontSize: 20, fontWeight: 500, marginBottom: 10, letterSpacing: "-0.02em" }}>{s.t}</div>
              <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>{s.d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ── FOR CREATORS / FOR BRANDS / FOR TRADERS ──────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              eyebrow: "For Creators",
              title: "Turn followers into stakeholders.",
              body: "Raise capital from the people who love your work — then earn brand deals on top of trading fees.",
              points: [
                "IPO at a fixed price of your choosing",
                "Keep 75% vested, 20% floated, 5% for liquidity",
                "Unlock vested supply by hitting milestones",
                "Earn brand deals on top of trading fees",
              ],
              cta: "Apply to List",
              href: "/creator-onboarding/step-1",
              tone: "lime" as const,
            },
            {
              eyebrow: "For Brands",
              title: "Hire creators with escrow, not trust.",
              body: "Fund a deal once. Milestones release automatically as deliverables verify on-chain.",
              points: [
                "Post a deal or invite a creator directly",
                "USDC escrow — released per verified milestone",
                "AI + platform APIs check every deliverable",
                "Dispute window on every release",
              ],
              cta: "Post a Deal",
              href: "/marketplace/studio",
              tone: "ghost" as const,
            },
            {
              eyebrow: "For Traders",
              title: "Invest in culture before it scales.",
              body: "Discover creators early. Ride the IPO. Compound through dividends and trading.",
              points: [
                "Participate in IPOs at fixed launch price",
                "Trade 24/7 on our on-chain AMM",
                "Claim dividends every quarter",
                "Track portfolio, watchlist & PNL in real-time",
              ],
              cta: "Browse Creators",
              href: "/creators",
              tone: "ghost" as const,
            },
          ].map((c, i) => (
            <div key={i} className="panel p-6 sm:p-8" style={{ position: "relative", overflow: "hidden" }}>
              {c.tone === "lime" && (
                <div style={{
                  position: "absolute", top: -80, right: -80, width: 260, height: 260, borderRadius: "50%",
                  background: "radial-gradient(circle, rgba(210,255,58,0.12), transparent 70%)",
                  filter: "blur(20px)", pointerEvents: "none",
                }} />
              )}
              <div style={{ position: "relative" }}>
                <div style={{
                  fontSize: 11, color: c.tone === "lime" ? "var(--lime)" : "var(--ink-3)",
                  fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 16,
                }}>
                  / {c.eyebrow}
                </div>
                <div style={{ fontSize: "clamp(20px, 2vw, 26px)", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.15, marginBottom: 14, maxWidth: 340 }}>
                  {c.title}
                </div>
                <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.55, marginBottom: 24, maxWidth: 420 }}>
                  {c.body}
                </div>
                <ul style={{ listStyle: "none", padding: 0, margin: "0 0 28px 0" }}>
                  {c.points.map(p => (
                    <li key={p} style={{
                      padding: "10px 0", borderTop: "1px solid rgba(255,255,255,0.06)",
                      fontSize: 13, color: "var(--ink-1)", display: "flex", gap: 12, alignItems: "center",
                    }}>
                      <span style={{
                        width: 16, height: 16, borderRadius: 3, flexShrink: 0,
                        background: c.tone === "lime" ? "rgba(210,255,58,0.08)" : "rgba(255,255,255,0.04)",
                        color: c.tone === "lime" ? "var(--lime)" : "var(--ink-1)",
                        display: "inline-flex", alignItems: "center", justifyContent: "center",
                        fontSize: 9, fontWeight: 700,
                      }}>
                        ✓
                      </span>
                      {p}
                    </li>
                  ))}
                </ul>
                <Link
                  href={c.href}
                  className={c.tone === "lime" ? "btn btn-primary" : "btn btn-ghost"}
                  style={{ padding: "12px 20px" }}
                >
                  {c.cta} →
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── VALUATION TOOL ───────────────────────────────────────────── */}
      <section id="valuation" className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
            / Free Tool
          </div>
          <h2 style={{ fontSize: "clamp(28px, 3vw, 44px)", fontWeight: 500, letterSpacing: "-0.035em", margin: "0 0 12px", lineHeight: 1.05 }}>
            What are you worth?
          </h2>
          <p style={{ color: "var(--ink-2)", fontSize: 15, maxWidth: 520, lineHeight: 1.55 }}>
            Enter any YouTube, X, or TikTok account and get an instant valuation — powered by real metrics.
          </p>
        </div>
        <ValuationTool />
      </section>

      {/* ── LIVE IPOS ────────────────────────────────────────────────── */}
      {liveIpos.length > 0 && (
        <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
          <div className="flex justify-between items-end mb-7">
            <div>
              <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
                / Live Now
              </div>
              <h2 style={{ fontSize: "clamp(24px, 2.5vw, 36px)", fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>
                IPOs closing this week
              </h2>
            </div>
            <Link href="/ipo" style={{ fontSize: 13, color: "var(--ink-2)", textDecoration: "none" }} className="hover:text-white transition-colors">
              All IPOs →
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveIpos.map(ipo => (
              <Link key={ipo.handle} href={`/ipo/${ipo.handle}`} style={{ textDecoration: "none" }} className="ipo-card-link">
                <div className="panel ipo-card" style={{ padding: 20, cursor: "pointer" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
                    <CreatorAvatar handle={ipo.handle} avatarUrl={ipo.avatarUrl} size={44} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 500 }}>{ipo.displayName}</div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-3)" }}>
                        ${ipo.handle.toUpperCase().slice(0, 8)}
                      </div>
                    </div>
                    <span style={{
                      display: "inline-flex", alignItems: "center", gap: 5,
                      padding: "3px 9px", borderRadius: 999,
                      fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.04em",
                      background: "rgba(255,90,106,0.1)", border: "1px solid rgba(255,90,106,0.25)", color: "var(--down)",
                    }}>
                      <span style={{ width: 5, height: 5, borderRadius: "50%", background: "var(--down)", animation: "dot-pulse 1.8s ease-in-out infinite" }} />
                      LIVE
                    </span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 14 }}>
                    <div>
                      <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>IPO Price</div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: 18, fontWeight: 500, marginTop: 3 }}>
                        {ipo.ipoPricePerShareLamports ? `${formatSOL(ipo.ipoPricePerShareLamports)} SOL` : "—"}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Float</div>
                      <div style={{ fontFamily: "var(--font-mono)", fontSize: 18, fontWeight: 500, marginTop: 3 }}>
                        {ipo.offeredPct != null ? `${ipo.offeredPct}%` : "—"}
                      </div>
                    </div>
                  </div>

                  {(ipo as any).presaleProgressPct != null && (
                    <>
                      <div style={{ marginBottom: 6, display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>
                        <span>{Math.round((ipo as any).presaleProgressPct)}% filled</span>
                      </div>
                      <div style={{ height: 4, background: "rgba(255,255,255,0.06)", borderRadius: 2, overflow: "hidden" }}>
                        <div style={{
                          width: `${Math.min(100, (ipo as any).presaleProgressPct)}%`, height: "100%",
                          background: "linear-gradient(90deg, var(--lime), rgba(210,255,58,0.6))",
                          boxShadow: "0 0 12px rgba(210,255,58,0.2)",
                        }} />
                      </div>
                    </>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ── CTA BAND ─────────────────────────────────────────────────── */}
      <section className="max-w-[1280px] mx-auto mt-16 sm:mt-24 px-4 sm:px-8">
        <div style={{
          position: "relative", overflow: "hidden",
          border: "1px solid rgba(255,255,255,0.1)", borderRadius: 14,
          background: "var(--bg-1)",
        }} className="p-8 sm:py-[72px] sm:px-14">
          {/* Grid bg */}
          <div style={{
            position: "absolute", inset: 0, pointerEvents: "none", opacity: 0.6,
            backgroundImage: "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }} />
          {/* Lime glow right */}
          <div style={{
            position: "absolute", inset: 0, pointerEvents: "none",
            background: "radial-gradient(ellipse at 80% 50%, rgba(210,255,58,0.1), transparent 60%)",
          }} />
          <div className="relative flex flex-col sm:flex-row sm:justify-between sm:items-center gap-8">
            <div>
              <h2 style={{
                fontSize: "clamp(32px, 4vw, 56px)", fontWeight: 500,
                letterSpacing: "-0.035em", lineHeight: 1.05, margin: 0, maxWidth: 600,
              }}>
                Ready to back<br />the next big thing?
              </h2>
              <p style={{ color: "var(--ink-2)", fontSize: 15, marginTop: 16, maxWidth: 480, lineHeight: 1.55 }}>
                Connect your wallet, deposit SOL, and join {stats.totalHolders > 0 ? `${fmtCompact(stats.totalHolders)}` : "thousands of"} other traders investing in creators.
              </p>
            </div>
            <div className="flex flex-row sm:flex-col gap-2.5 sm:flex-shrink-0">
              <Link href="/creators" className="btn btn-primary" style={{ padding: "14px 28px", fontSize: 15 }}>
                Launch the App →
              </Link>
              <Link href="/creator-onboarding/step-1" className="btn btn-ghost" style={{ padding: "14px 28px", fontSize: 15 }}>
                I&apos;m a Creator
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div style={{ height: 80 }} />

      {/* ── FOOTER ───────────────────────────────────────────────────── */}
      <footer style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-8 flex flex-wrap justify-between items-center gap-4">
          <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-4)", margin: 0 }}>
            © {new Date().getFullYear()} Klout-Market — Solana Devnet Beta. All tokens are for testing purposes only.
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <a href="https://x.com/KLOUT_Market" target="_blank" rel="noopener noreferrer"
              style={{ color: "var(--ink-4)" }} className="hover:text-white transition-colors">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.261 5.636 5.903-5.636Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
              </svg>
            </a>
            <nav style={{ display: "flex", gap: 20, fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-4)" }}>
              <a href="/whitepaper" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Whitepaper</a>
              <a href="/terms" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Terms</a>
              <a href="/privacy" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Privacy</a>
              <a href="/impressum" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Impressum</a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
