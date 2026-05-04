import Link from "next/link";
import Image from "next/image";
import type { CreatorSummary } from "@/lib/api";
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

function CreatorAvatar({ handle, avatarUrl, size = 28 }: { handle: string; avatarUrl?: string | null; size?: number }) {
  const dim = `w-[${size}px] h-[${size}px]`;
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

function Sparkline({ up, seed }: { up: boolean; seed: number }) {
  const pts: number[] = [];
  let v = 20 + (seed * 7) % 10;
  for (let i = 0; i < 10; i++) {
    v = Math.max(4, Math.min(28, v + ((seed * (i + 3)) % 7) - (up ? 2 : 4)));
    pts.push(v);
  }
  const xs = pts.map((_, i) => (i / 9) * 72);
  const ys = pts.map(p => 28 - p);
  const d = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x},${ys[i]}`).join(" ");
  return (
    <svg width="72" height="28" viewBox="0 0 72 28" fill="none">
      <path d={d + ` L${xs[xs.length-1]},28 L0,28 Z`} fill={up ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)"} />
      <path d={d} stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.5" fill="none" />
    </svg>
  );
}

export default async function Home() {
  const [liveIpos, stats, topCreators, recentActivity] = await Promise.all([
    getLiveIpos(), getPlatformStats(), getTopCreators(), getRecentActivity(),
  ]);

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

        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "96px 32px 64px", textAlign: "center" }}>
          {/* Live badge */}
          <div style={{ display: "flex", justifyContent: "center", marginBottom: 28 }}>
            <span style={{
              display: "inline-flex", alignItems: "center", gap: 8,
              padding: "5px 14px", borderRadius: 999,
              background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)",
              color: "var(--lime)",
              fontFamily: "var(--font-mono)", fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em",
            }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px var(--lime)", animation: "dot-pulse 1.8s ease-in-out infinite", flexShrink: 0 }} />
              {stats.activeIpos > 0 ? `${stats.activeIpos} Live IPOs` : "Live Creator Markets"} · 24H VOL ${fmtCompact(Math.round(stats.volumeTradedSol))} SOL
            </span>
          </div>

          {/* Main headline */}
          <h1 style={{
            fontFamily: "var(--font-sans)", fontWeight: 500,
            fontSize: "clamp(48px, 7vw, 100px)", lineHeight: 0.95,
            letterSpacing: "-0.04em", margin: "0 auto", maxWidth: 1100,
            color: "var(--ink-0)",
          }}>
            The stock market{" "}
            <br />
            for{" "}
            <em style={{
              fontFamily: "'Instrument Serif', 'Times New Roman', serif",
              fontStyle: "italic",
              fontWeight: 400,
              color: "var(--lime)",
              letterSpacing: "-0.01em",
            }}>
              creators
            </em>
            .
          </h1>

          {/* Subtext */}
          <p style={{
            color: "var(--ink-2)", fontSize: 18, lineHeight: 1.55,
            margin: "28px auto 0", maxWidth: 620,
            fontFamily: "var(--font-sans)",
          }}>
            Buy a stake in the creators, building the internet&apos;s culture. IPO, trade, and collect dividends — all settled on Solana.
          </p>

          {/* CTAs */}
          <div style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 36 }}>
            <Link href="/ipo" className="btn btn-primary" style={{ padding: "12px 22px" }}>
              Launch App →
            </Link>
            <Link href="/creators" className="btn btn-ghost" style={{ padding: "12px 22px" }}>
              Browse Creators
            </Link>
          </div>

          {/* Stats strip */}
          <div style={{
            display: "grid", gridTemplateColumns: "repeat(4, 1fr)",
            marginTop: 72,
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: 10,
            background: "rgba(12,14,18,0.6)",
            backdropFilter: "blur(10px)",
          }}>
            {[
              { k: "Total Volume", v: `${fmtCompact(Math.round(stats.volumeTradedSol))} SOL`, sub: "All time" },
              { k: "Active Creators", v: stats.creatorsListed.toLocaleString(), sub: "On platform" },
              { k: "Total Holders", v: stats.totalHolders.toLocaleString(), sub: "Unique wallets" },
              { k: "Active IPOs", v: stats.activeIpos.toLocaleString(), sub: "Live now" },
            ].map((s, i) => (
              <div key={i} style={{
                padding: "28px 32px", textAlign: "left",
                borderRight: i < 3 ? "1px solid rgba(255,255,255,0.06)" : "none",
              }}>
                <div style={{ color: "var(--ink-3)", fontSize: 11, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 32, fontWeight: 500, marginTop: 6, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums" }}>{s.v}</div>
                <div style={{ color: "var(--ink-2)", fontSize: 12, marginTop: 4 }}>{s.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── ACTIVITY TICKER ─────────────────────────────────────────── */}
      <LandingActivityBar />

      {/* ── TOP MOVERS + LIVE FEED ───────────────────────────────────── */}
      <section style={{ maxWidth: 1280, margin: "64px auto 0", padding: "0 32px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1.6fr 1fr", gap: 20 }}>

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
            {topCreators.length > 0 ? (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ color: "var(--ink-3)", fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    <th style={{ textAlign: "left", padding: "10px 20px", fontWeight: 400 }}>#</th>
                    <th style={{ textAlign: "left", padding: "10px 8px", fontWeight: 400 }}>Creator</th>
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 400 }}>IPO Price</th>
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 400 }}>Float</th>
                    <th style={{ textAlign: "right", padding: "10px 8px", fontWeight: 400 }}>Status</th>
                    <th style={{ textAlign: "right", padding: "10px 20px", fontWeight: 400 }}>Chart</th>
                  </tr>
                </thead>
                <tbody>
                  {topCreators.map((c, i) => (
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
                        {c.ipoPricePerShareLamports ? `${formatSOL(c.ipoPricePerShareLamports)} SOL` : "—"}
                      </td>
                      <td style={{ padding: "12px 8px", textAlign: "right", fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>
                        {c.offeredPct != null ? `${c.offeredPct}%` : "—"}
                      </td>
                      <td style={{ padding: "12px 8px", textAlign: "right" }}>
                        <span style={{
                          display: "inline-block", padding: "2px 8px", borderRadius: 3,
                          fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.04em",
                          background: c.status === "LISTED" ? "rgba(61,220,151,0.1)" : c.status === "IPO_ACTIVE" ? "rgba(210,255,58,0.1)" : "rgba(255,255,255,0.04)",
                          color: c.status === "LISTED" ? "var(--up)" : c.status === "IPO_ACTIVE" ? "var(--lime)" : "var(--ink-3)",
                          border: `1px solid ${c.status === "LISTED" ? "rgba(61,220,151,0.2)" : c.status === "IPO_ACTIVE" ? "rgba(210,255,58,0.2)" : "rgba(255,255,255,0.08)"}`,
                        }}>
                          {c.status === "LISTED" ? "Listed" : c.status === "IPO_ACTIVE" ? "IPO" : c.status?.replace("_", " ")}
                        </span>
                      </td>
                      <td style={{ padding: "8px 20px", textAlign: "right" }}>
                        <Sparkline up={i % 3 !== 0} seed={i + 1} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div style={{ padding: "48px 20px", textAlign: "center" }}>
                <p style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-3)" }}>No creators listed yet</p>
                <Link href="/creator-onboarding/step-1" className="btn btn-primary" style={{ marginTop: 16, display: "inline-flex" }}>
                  Be the first →
                </Link>
              </div>
            )}
          </div>

          {/* Live Activity Feed */}
          <div className="panel">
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
                const isUp = ev.type === "BUY" || ev.type === "PRESALE_BUY" || ev.type === "IPO_LAUNCHED" || ev.type === "NEW_CREATOR" || ev.type === "DIVIDEND_FUNDED";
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

      {/* ── HOW IT WORKS ─────────────────────────────────────────────── */}
      <section style={{ maxWidth: 1280, margin: "96px auto 0", padding: "0 32px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 36 }}>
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
          <div style={{ color: "var(--ink-2)", fontSize: 14, maxWidth: 320, lineHeight: 1.55 }}>
            Creators onboard, verify socials, IPO at a fixed price, then trade on our native AMM. Holders earn quarterly dividends.
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
          {[
            { n: "01", t: "Verify", d: "Connect YouTube, TikTok, and X. Each platform unlocks a multiplier. An admin reviews the application.", badge: "SOCIAL AUTH" },
            { n: "02", t: "IPO", d: "Every token supply is fixed at 1B. Creator chooses how much to offer. Fixed price, 7-day window, or sold out.", badge: "FIXED PRICE" },
            { n: "03", t: "Trade", d: "After sellout, the market moves to our on-chain AMM. Buy, sell, and chart 24/7. 5% of supply seeds liquidity.", badge: "AMM" },
            { n: "04", t: "Dividends", d: "Every 3 months, the creator pays dividends. Holders claim their share directly in USDC.", badge: "QUARTERLY" },
          ].map((s, i) => (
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

      {/* ── FOR CREATORS / FOR TRADERS ───────────────────────────────── */}
      <section style={{ maxWidth: 1280, margin: "96px auto 0", padding: "0 32px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          {[
            {
              eyebrow: "For Creators",
              title: "Turn followers into stakeholders.",
              body: "Raise capital from the people who love your work. No middlemen, no equity dilution in your company — only in your token.",
              points: [
                "IPO at a fixed price of your choosing",
                "Keep 75% vested, 20% floated, 5% for liquidity",
                "Unlock vested supply by hitting milestones",
                "Schedule dividends quarterly, earn fees on every trade",
              ],
              cta: "Apply to List",
              href: "/creator-onboarding/step-1",
              tone: "lime" as const,
            },
            {
              eyebrow: "For Traders",
              title: "Invest in culture before it scales.",
              body: "Discover creators early. Ride the IPO. Compound through dividends and trading. One unified dashboard.",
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
            <div key={i} className="panel" style={{ padding: 40, position: "relative", overflow: "hidden" }}>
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
                <div style={{ fontSize: "clamp(22px, 2.2vw, 32px)", fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.1, marginBottom: 16, maxWidth: 400 }}>
                  {c.title}
                </div>
                <div style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.55, marginBottom: 28, maxWidth: 440 }}>
                  {c.body}
                </div>
                <ul style={{ listStyle: "none", padding: 0, margin: "0 0 32px 0" }}>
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
      <section style={{ maxWidth: 1280, margin: "96px auto 0", padding: "0 32px" }}>
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
            / Free Tool
          </div>
          <h2 style={{ fontSize: "clamp(28px, 3vw, 44px)", fontWeight: 500, letterSpacing: "-0.035em", margin: "0 0 12px", lineHeight: 1.05 }}>
            What are you worth?
          </h2>
          <p style={{ color: "var(--ink-2)", fontSize: 15, maxWidth: 520, lineHeight: 1.55 }}>
            Enter any YouTube channel or X account and get an instant valuation — powered by real metrics.
          </p>
        </div>
        <ValuationTool />
      </section>

      {/* ── LIVE IPOS ────────────────────────────────────────────────── */}
      {liveIpos.length > 0 && (
        <section style={{ maxWidth: 1280, margin: "96px auto 0", padding: "0 32px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 28 }}>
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
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(liveIpos.length, 3)}, 1fr)`, gap: 16 }}>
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
      <section style={{ maxWidth: 1280, margin: "96px auto 0", padding: "0 32px" }}>
        <div style={{
          position: "relative", overflow: "hidden",
          border: "1px solid rgba(255,255,255,0.1)", borderRadius: 14,
          padding: "72px 56px",
          background: "var(--bg-1)",
        }}>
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
          <div style={{ position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 32 }}>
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
            <div style={{ display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
              <Link href="/ipo" className="btn btn-primary" style={{ padding: "14px 28px", fontSize: 15 }}>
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
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "32px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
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
