import Link from "next/link";
import Image from "next/image";
import type { CreatorSummary } from "@/lib/api";
import { formatSOL } from "@/lib/format";
import {
  AnimateIn,
  CounterStat,
  HeroPreviewCard,
  LandingActivityBar,
} from "./components/LandingComponents";
import ValuationTool from "./components/ValuationTool";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

interface PlatformStats {
  creatorsListed: number;
  totalHolders: number;
  volumeTradedSol: number;
  activeIpos: number;
}

async function getPlatformStats(): Promise<PlatformStats> {
  const fallback = { creatorsListed: 0, totalHolders: 0, volumeTradedSol: 0, activeIpos: 0 };
  if (!API_BASE) return fallback;
  try {
    const res = await fetch(`${API_BASE}/api/platform/stats`, { next: { revalidate: 300 } });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

async function getLiveIpos(): Promise<CreatorSummary[]> {
  if (!API_BASE) return [];
  try {
    const res = await fetch(
      `${API_BASE}/api/creators?status=IPO_ACTIVE&limit=4&page=1&sort=newest`,
      { next: { revalidate: 30 } }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return data.creators ?? [];
  } catch {
    return [];
  }
}

function CreatorAvatar({
  handle,
  avatarUrl,
  size = "md",
}: {
  handle: string;
  avatarUrl?: string | null;
  size?: "sm" | "md";
}) {
  const dim = size === "sm" ? "w-8 h-8 text-xs" : "w-11 h-11 text-sm";
  if (avatarUrl) {
    const px = size === "sm" ? 32 : 44;
    return (
      <Image
        src={avatarUrl}
        alt={handle}
        width={px} height={px}
        className={`${dim} rounded-full object-cover border border-white/10 flex-shrink-0`}
        unoptimized
      />
    );
  }
  return (
    <div
      className={`${dim} rounded-full flex items-center justify-center font-bold text-white/70 flex-shrink-0`}
      style={{
        background:
          "linear-gradient(135deg, rgba(0,242,255,0.22), rgba(139,92,246,0.18))",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
    >
      {handle.slice(0, 1).toUpperCase()}
    </div>
  );
}

export default async function Home() {
  const [liveIpos, stats] = await Promise.all([getLiveIpos(), getPlatformStats()]);

  return (
    <div className="relative overflow-x-hidden">
      {/* ── 1. HERO ─────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden min-h-[88vh] flex items-center">
        {/* Background grid */}
        <div className="absolute inset-0 tradingview-grid opacity-30 pointer-events-none" />

        {/* Animated ambient orbs */}
        <div
          className="landing-orb-1 absolute -top-48 left-1/4 w-[600px] h-[600px] rounded-full bg-neon-cyan/8 blur-[140px] pointer-events-none"
        />
        <div
          className="landing-orb-2 absolute top-20 right-0 w-[500px] h-[500px] rounded-full bg-neon-purple/12 blur-[160px] pointer-events-none"
        />
        <div
          className="landing-orb-3 absolute bottom-0 left-0 w-[400px] h-[400px] rounded-full bg-neon-blue/6 blur-[120px] pointer-events-none"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 relative w-full">
          <div className="grid lg:grid-cols-2 gap-14 items-center">
            {/* Left — Text */}
            <div>
              <AnimateIn delay={0}>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold text-neon-cyan border border-neon-cyan/25 bg-neon-cyan/8 mb-7">
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-neon-cyan block"
                    style={{ animation: "dot-pulse 2s ease-in-out infinite" }}
                  />
                  Live creator markets on Solana
                </div>
              </AnimateIn>

              <AnimateIn delay={80}>
                <h1 className="text-5xl sm:text-6xl xl:text-7xl font-black tracking-tight leading-[1.05]">
                  The stock market
                  <span
                    className="block mt-1"
                    style={{
                      background:
                        "linear-gradient(90deg, #00f2ff 0%, #8B5CF6 60%, #c084fc 100%)",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      backgroundClip: "text",
                    }}
                  >
                    for creators.
                  </span>
                </h1>
              </AnimateIn>

              <AnimateIn delay={160}>
                <p className="text-lg sm:text-xl text-white/55 mt-6 max-w-lg leading-relaxed">
                  Buy shares of your favorite creators during their IPO. Trade
                  on-chain. Earn USDC when they win.
                </p>
              </AnimateIn>

              <AnimateIn delay={240}>
                <div className="flex flex-col sm:flex-row gap-3 mt-8">
                  <Link
                    href="/ipo"
                    className="btn-neon-cyan text-sm px-7 py-3 text-center"
                  >
                    Browse IPOs
                  </Link>
                  <Link
                    href="/creator-onboarding/step-1"
                    className="btn-secondary text-sm px-7 py-3 text-center"
                  >
                    List Yourself →
                  </Link>
                </div>
              </AnimateIn>

              <AnimateIn delay={340}>
                <div className="grid sm:grid-cols-2 gap-3 mt-10">
                  <div className="glass-panel rounded-2xl p-4 border border-white/[0.07]">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-white/35 font-mono">
                      For Investors
                    </p>
                    <p className="text-sm text-white/65 mt-2 leading-relaxed">
                      Buy into IPOs at a fixed price. Trade on the AMM. Claim
                      USDC rewards every quarter.
                    </p>
                  </div>
                  <div className="glass-panel rounded-2xl p-4 border border-white/[0.07]">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-white/35 font-mono">
                      For Creators
                    </p>
                    <p className="text-sm text-white/65 mt-2 leading-relaxed">
                      Raise capital from your community. Share your success.
                      Reward your most loyal holders.
                    </p>
                  </div>
                </div>
              </AnimateIn>
            </div>

            {/* Right — Animated Preview Card */}
            <AnimateIn direction="left" delay={200} className="hidden lg:block">
              <HeroPreviewCard />
            </AnimateIn>
          </div>
        </div>
      </section>

      {/* ── 2. ACTIVITY BAR ─────────────────────────────────────────────────── */}
      <LandingActivityBar />

      {/* ── 2b. VALUATION TOOL — "Tokenize Me" viral widget ─────────────────── */}
      <section id="valuation" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <AnimateIn className="text-center mb-10">
          <p className="text-[10px] uppercase tracking-[0.22em] text-white/35 font-mono">
            Free Tool
          </p>
          <h2 className="text-3xl sm:text-4xl font-bold mt-3">
            What are you worth?
          </h2>
          <p className="text-white/45 mt-3 max-w-lg mx-auto">
            Enter any YouTube channel or X account and get an instant valuation — powered by real metrics.
          </p>
        </AnimateIn>
        <ValuationTool />
      </section>

      {/* ── 3. STATS BAR ────────────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="glass-panel rounded-3xl border border-white/[0.07] p-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 divide-x divide-white/[0.06]">
            <CounterStat value={stats.creatorsListed} label="Creators Listed" />
            <div className="pl-8">
              <CounterStat value={stats.totalHolders} suffix="+" label="Total Holders" />
            </div>
            <div className="pl-8">
              <CounterStat value={Math.round(stats.volumeTradedSol)} suffix=" SOL" label="Volume Traded" />
            </div>
            <div className="pl-8">
              <CounterStat value={stats.activeIpos} label="Active IPOs" />
            </div>
          </div>
        </div>
      </section>

      {/* ── 4. LIVE IPOS ────────────────────────────────────────────────────── */}
      {liveIpos.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
          <AnimateIn>
            <div className="flex items-center justify-between mb-6">
              <div>
                <p className="text-[10px] uppercase tracking-[0.22em] text-white/35 font-mono">
                  Live Now
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold mt-1">
                  Active creator IPOs
                </h2>
              </div>
              <Link
                href="/ipo"
                className="text-sm text-neon-cyan hover:text-neon-cyan/75 transition-colors"
              >
                View all →
              </Link>
            </div>
          </AnimateIn>

          <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
            {liveIpos.map((creator, i) => (
              <AnimateIn key={creator.id} delay={i * 80} className="flex-shrink-0">
                <Link
                  href={`/ipo/${creator.handle}`}
                  className="min-w-[260px] glass-panel landing-feature-card rounded-2xl p-4 border border-white/[0.07] block"
                >
                  <div className="flex items-center gap-3">
                    <CreatorAvatar
                      handle={creator.handle}
                      avatarUrl={creator.avatarUrl}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">
                        {creator.displayName}
                      </p>
                      <p className="text-xs text-white/45">@{creator.handle}</p>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-lg bg-white/[0.04] border border-white/[0.07] p-2">
                      <p className="text-[9px] text-white/35 font-mono uppercase tracking-[0.15em]">
                        IPO Price
                      </p>
                      <p className="text-sm font-semibold mt-1">
                        {creator.ipoPricePerShareLamports
                          ? `${formatSOL(creator.ipoPricePerShareLamports)} SOL`
                          : "—"}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white/[0.04] border border-white/[0.07] p-2">
                      <p className="text-[9px] text-white/35 font-mono uppercase tracking-[0.15em]">
                        Float
                      </p>
                      <p className="text-sm font-semibold mt-1">
                        {creator.offeredPct != null
                          ? `${creator.offeredPct}%`
                          : "—"}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 inline-flex items-center gap-1.5 text-xs text-neon-green">
                    <span className="w-1.5 h-1.5 rounded-full bg-neon-green animate-pulse" />
                    IPO ACTIVE
                  </div>
                </Link>
              </AnimateIn>
            ))}
          </div>
        </section>
      )}

      {/* ── 5. FEATURES ─────────────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <AnimateIn className="text-center mb-14">
          <p className="text-[10px] uppercase tracking-[0.22em] text-white/35 font-mono">
            How It Works
          </p>
          <h2 className="text-3xl sm:text-4xl font-bold mt-3">
            A real market. Not a meme.
          </h2>
          <p className="text-white/45 mt-3 max-w-lg mx-auto">
            Built on Solana with on-chain ownership, verified revenue, and
            quarterly USDC distributions.
          </p>
        </AnimateIn>

        {/* Feature 1 — Verified Revenue */}
        <AnimateIn className="mb-6">
          <div className="glass-panel landing-feature-card rounded-3xl border border-white/[0.07] overflow-hidden">
            <div className="grid lg:grid-cols-[1fr,420px] gap-0">
              <div className="p-8 lg:p-10 flex flex-col justify-center">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold text-neon-cyan border border-neon-cyan/20 bg-neon-cyan/8 w-fit mb-5">
                  <span className="material-symbols-outlined text-sm">verified</span>
                  Step 1
                </div>
                <h3 className="text-2xl sm:text-3xl font-bold leading-tight">
                  Real revenue.
                  <br />
                  <span className="text-white/50">Verified on-chain.</span>
                </h3>
                <p className="text-white/55 mt-4 leading-relaxed max-w-md">
                  Every creator proves their income before listing. Admin
                  verification anchors the valuation to real monthly earnings —
                  not follower counts or speculation.
                </p>
                <ul className="mt-6 space-y-2">
                  {[
                    "Monthly revenue verified by admin",
                    "IPO price calculated from real data",
                    "Proof stored and auditable on Solana",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2 text-sm text-white/60">
                      <span className="text-neon-cyan text-xs">✓</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              {/* Mini mockup */}
              <div className="hidden lg:flex items-center justify-center p-8 border-l border-white/[0.05]">
                <div className="w-full max-w-[320px] glass-panel rounded-2xl p-5 border border-white/[0.07]">
                  <div className="flex items-center gap-3 mb-4">
                    <div
                      className="w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center text-sm font-bold"
                      style={{
                        background:
                          "linear-gradient(135deg, rgba(0,242,255,0.3), rgba(139,92,246,0.2))",
                        border: "1px solid rgba(255,255,255,0.1)",
                      }}
                    >
                      K
                    </div>
                    <div>
                      <p className="text-sm font-semibold">@kreator</p>
                      <div className="flex items-center gap-1 mt-0.5">
                        <span className="text-[10px] text-neon-cyan font-mono">VERIFIED</span>
                        <span className="text-neon-cyan text-[10px]">✓</span>
                      </div>
                    </div>
                    <div className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold text-neon-green bg-neon-green/10 border border-neon-green/25">
                      IPO LIVE
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { l: "Monthly Revenue", v: "$12,400" },
                      { l: "IPO Price", v: "0.0012 SOL" },
                      { l: "Community Float", v: "20%" },
                      { l: "Valuation", v: "$620K" },
                    ].map((s) => (
                      <div
                        key={s.l}
                        className="rounded-lg bg-white/[0.04] border border-white/[0.06] p-2.5"
                      >
                        <p className="text-[9px] text-white/30 font-mono uppercase tracking-[0.1em]">
                          {s.l}
                        </p>
                        <p className="text-sm font-semibold mt-1">{s.v}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </AnimateIn>

        {/* Feature 2 — AMM Trading */}
        <AnimateIn delay={80} className="mb-6">
          <div className="glass-panel landing-feature-card rounded-3xl border border-white/[0.07] overflow-hidden">
            <div className="grid lg:grid-cols-[420px,1fr] gap-0">
              {/* Mini price chart mockup */}
              <div className="hidden lg:flex items-center justify-center p-8 border-r border-white/[0.05]">
                <div className="w-full max-w-[320px] glass-panel rounded-2xl p-5 border border-white/[0.07]">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <p className="text-xs font-semibold">$KREATOR</p>
                      <p className="text-[10px] text-white/40 font-mono">AMM · Active</p>
                    </div>
                    <div>
                      <p className="text-sm font-bold text-neon-cyan">0.00248 SOL</p>
                      <p className="text-[10px] text-neon-green font-mono text-right">+18.4%</p>
                    </div>
                  </div>
                  {/* Bar chart */}
                  <div className="flex items-end gap-1 h-14 mb-3">
                    {[35, 42, 38, 55, 48, 62, 58, 70, 65, 78, 72, 85, 80, 92].map(
                      (h, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-sm"
                          style={{
                            height: `${h}%`,
                            background:
                              i > 10
                                ? "rgba(0,242,255,0.7)"
                                : "rgba(255,255,255,0.12)",
                          }}
                        />
                      )
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button className="rounded-lg bg-neon-cyan/15 border border-neon-cyan/25 py-2 text-xs font-bold text-neon-cyan">
                      BUY
                    </button>
                    <button className="rounded-lg bg-white/5 border border-white/10 py-2 text-xs font-bold text-white/50">
                      SELL
                    </button>
                  </div>
                </div>
              </div>
              <div className="p-8 lg:p-10 flex flex-col justify-center">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold text-neon-purple border border-neon-purple/20 bg-neon-purple/8 w-fit mb-5">
                  <span className="material-symbols-outlined text-sm">swap_horiz</span>
                  Step 2
                </div>
                <h3 className="text-2xl sm:text-3xl font-bold leading-tight">
                  Trade $CREATOR shares.
                  <br />
                  <span className="text-white/50">Any time.</span>
                </h3>
                <p className="text-white/55 mt-4 leading-relaxed max-w-md">
                  Buy at a fixed price during the IPO. Once it ends, the AMM
                  activates automatically — constant-product pricing, always
                  liquid, fully on-chain.
                </p>
                <ul className="mt-6 space-y-2">
                  {[
                    "Fixed price during IPO (no gas wars)",
                    "AMM activates automatically after IPO",
                    "1 billion shares per creator — transparent supply",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2 text-sm text-white/60">
                      <span className="text-neon-purple text-xs">✓</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </AnimateIn>

        {/* Feature 3 — Revenue Sharing */}
        <AnimateIn delay={160}>
          <div className="glass-panel landing-feature-card rounded-3xl border border-white/[0.07] overflow-hidden">
            <div className="grid lg:grid-cols-[1fr,420px] gap-0">
              <div className="p-8 lg:p-10 flex flex-col justify-center">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold text-yellow-400 border border-yellow-400/20 bg-yellow-400/8 w-fit mb-5">
                  <span className="material-symbols-outlined text-sm">payments</span>
                  Step 3
                </div>
                <h3 className="text-2xl sm:text-3xl font-bold leading-tight">
                  Creators share
                  <br />
                  <span className="text-white/50">their success.</span>
                </h3>
                <p className="text-white/55 mt-4 leading-relaxed max-w-md">
                  When creators win, their community wins. Distribute USDC to
                  holders as a thank-you — and unlock your own token vesting
                  faster. No obligation, pure incentive.
                </p>
                <ul className="mt-6 space-y-2">
                  {[
                    "Quarterly USDC distributions",
                    "Merkle-proof claim — gas efficient",
                    "Creator vesting unlocks with each round",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2 text-sm text-white/60">
                      <span className="text-yellow-400 text-xs">✓</span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              {/* Mini dividend mockup */}
              <div className="hidden lg:flex items-center justify-center p-8 border-l border-white/[0.05]">
                <div className="w-full max-w-[300px] glass-panel rounded-2xl p-5 border border-white/[0.07]">
                  <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-white/30 mb-3">
                    Q1 2025 · Rewards
                  </p>
                  <p
                    className="text-3xl font-black"
                    style={{
                      background: "linear-gradient(90deg, #fbbf24, #f59e0b)",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      backgroundClip: "text",
                    }}
                  >
                    $8,400
                  </p>
                  <p className="text-xs text-white/40 mt-1">
                    USDC · distributed to 234 holders
                  </p>
                  <div className="mt-4 space-y-2">
                    {[
                      { wallet: "7w9T…2xvL", amount: "$214.20", pct: "2.4%" },
                      { wallet: "Bb3R…9qKm", amount: "$142.80", pct: "1.6%" },
                      { wallet: "xPz4…1vAn", amount: "$98.00", pct: "1.1%" },
                    ].map((row) => (
                      <div
                        key={row.wallet}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-white/40 font-mono">{row.wallet}</span>
                        <span className="text-neon-cyan font-semibold">{row.amount}</span>
                        <span className="text-white/25">{row.pct}</span>
                      </div>
                    ))}
                  </div>
                  <button className="mt-4 w-full rounded-xl bg-yellow-400/10 border border-yellow-400/25 py-2.5 text-xs font-bold text-yellow-400 hover:bg-yellow-400/15 transition-colors">
                    Claim Your Share →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </AnimateIn>
      </section>

      {/* ── 6. HOW IT WORKS — DUAL TRACK ────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <AnimateIn className="text-center mb-12">
          <p className="text-[10px] uppercase tracking-[0.22em] text-white/35 font-mono">
            Get Started
          </p>
          <h2 className="text-3xl sm:text-4xl font-bold mt-3">
            Two ways in.
          </h2>
        </AnimateIn>

        <div className="grid md:grid-cols-2 gap-6">
          {/* Investor path */}
          <AnimateIn direction="left" delay={0}>
            <div className="glass-panel rounded-3xl p-7 border border-white/[0.07] h-full">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-9 h-9 rounded-xl bg-neon-cyan/10 border border-neon-cyan/25 flex items-center justify-center">
                  <span className="material-symbols-outlined text-neon-cyan text-base">
                    trending_up
                  </span>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-white/35 font-mono">
                    For Investors
                  </p>
                  <p className="text-base font-bold">Buy. Trade. Earn.</p>
                </div>
              </div>
              <ol className="space-y-4">
                {[
                  {
                    n: "01",
                    title: "Connect your Solana wallet",
                    desc: "Phantom, Solflare, or any Solana wallet. No sign-up required.",
                  },
                  {
                    n: "02",
                    title: "Browse creator IPOs",
                    desc: "See verified revenue, valuation, and how much of the float is available.",
                  },
                  {
                    n: "03",
                    title: "Buy shares at IPO price",
                    desc: "Fixed price, no gas wars. Get in before the AMM starts.",
                  },
                  {
                    n: "04",
                    title: "Trade on the AMM",
                    desc: "After the IPO ends, the market opens. Price discovery begins.",
                  },
                  {
                    n: "05",
                    title: "Claim USDC rewards",
                    desc: "When creators distribute, holders claim their share via Merkle proof.",
                  },
                ].map((step, i) => (
                  <li key={step.n} className="flex gap-3.5">
                    <span className="landing-step-num">{step.n}</span>
                    <div className="pt-1">
                      <p className="text-sm font-semibold text-white/85">
                        {step.title}
                      </p>
                      <p className="text-xs text-white/40 mt-0.5 leading-relaxed">
                        {step.desc}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-8">
                <Link href="/ipo" className="btn-neon-cyan text-sm px-6 py-2.5 w-full text-center block">
                  Browse IPOs
                </Link>
              </div>
            </div>
          </AnimateIn>

          {/* Creator path */}
          <AnimateIn direction="right" delay={100}>
            <div className="glass-panel rounded-3xl p-7 border border-white/[0.07] h-full">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-9 h-9 rounded-xl bg-neon-purple/10 border border-neon-purple/25 flex items-center justify-center">
                  <span className="material-symbols-outlined text-neon-purple text-base">
                    rocket_launch
                  </span>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-white/35 font-mono">
                    For Creators
                  </p>
                  <p className="text-base font-bold">List. Raise. Reward.</p>
                </div>
              </div>
              <ol className="space-y-4">
                {[
                  {
                    n: "01",
                    title: "Apply and verify revenue",
                    desc: "Share your income proof. Admin verifies and anchors your valuation.",
                    purple: true,
                  },
                  {
                    n: "02",
                    title: "Set your offering percentage",
                    desc: "Choose how much of your 1B shares to offer to the community (5–50%).",
                    purple: true,
                  },
                  {
                    n: "03",
                    title: "Launch your IPO",
                    desc: "Fixed-price sale. Runs for up to 14 days or until sold out.",
                    purple: true,
                  },
                  {
                    n: "04",
                    title: "Build your holder community",
                    desc: "Your holders are your most invested fans. Engage them directly.",
                    purple: true,
                  },
                  {
                    n: "05",
                    title: "Share success → unlock vesting",
                    desc: "Distribute USDC to holders and unlock your own retained tokens faster.",
                    purple: true,
                  },
                ].map((step) => (
                  <li key={step.n} className="flex gap-3.5">
                    <span className="landing-step-num purple">{step.n}</span>
                    <div className="pt-1">
                      <p className="text-sm font-semibold text-white/85">
                        {step.title}
                      </p>
                      <p className="text-xs text-white/40 mt-0.5 leading-relaxed">
                        {step.desc}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="mt-8">
                <Link
                  href="/creator-onboarding/step-1"
                  className="btn-secondary text-sm px-6 py-2.5 w-full text-center block"
                >
                  Apply as a Creator →
                </Link>
              </div>
            </div>
          </AnimateIn>
        </div>
      </section>

      {/* ── 7. TRUST / TECH ─────────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <AnimateIn>
          <div className="glass-panel rounded-3xl border border-white/[0.07] p-8">
            <div className="grid sm:grid-cols-3 gap-8 divide-x divide-white/[0.06]">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-neon-cyan/8 border border-neon-cyan/18 flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined text-neon-cyan text-base">
                    link
                  </span>
                </div>
                <div>
                  <p className="text-sm font-semibold">Built on Solana</p>
                  <p className="text-xs text-white/40 mt-1 leading-relaxed">
                    Every trade, every IPO, every dividend — on-chain and
                    verifiable by anyone, anytime.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-4 sm:pl-8">
                <div className="w-10 h-10 rounded-xl bg-neon-purple/8 border border-neon-purple/18 flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined text-neon-purple text-base">
                    code
                  </span>
                </div>
                <div>
                  <p className="text-sm font-semibold">Open Source Contracts</p>
                  <p className="text-xs text-white/40 mt-1 leading-relaxed">
                    The AMM program is open source. No hidden logic, no upgrade
                    authority — immutable code you can verify.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-4 sm:pl-8">
                <div className="w-10 h-10 rounded-xl bg-yellow-400/8 border border-yellow-400/18 flex items-center justify-center flex-shrink-0">
                  <span className="material-symbols-outlined text-yellow-400 text-base">
                    shield
                  </span>
                </div>
                <div>
                  <p className="text-sm font-semibold">Self-Custody Always</p>
                  <p className="text-xs text-white/40 mt-1 leading-relaxed">
                    We never hold your funds. Your wallet, your keys, your
                    shares — always in your control.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </AnimateIn>
      </section>

      {/* ── 8. DUAL CTA ─────────────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="grid sm:grid-cols-2 gap-5">
          <AnimateIn direction="left" delay={0}>
            <div
              className="glass-panel rounded-3xl p-8 border border-neon-cyan/15 relative overflow-hidden h-full flex flex-col"
              style={{
                boxShadow: "0 0 60px rgba(0,242,255,0.04)",
              }}
            >
              <div className="absolute top-0 right-0 w-48 h-48 rounded-full bg-neon-cyan/6 blur-3xl pointer-events-none" />
              <div className="flex-1">
                <p className="text-[10px] uppercase tracking-[0.2em] text-neon-cyan/60 font-mono mb-3">
                  For Investors
                </p>
                <h3 className="text-2xl font-bold leading-tight">
                  Be early.
                  <br />
                  Own the upside.
                </h3>
                <p className="text-white/50 text-sm mt-3 leading-relaxed">
                  Browse live creator IPOs. Trade shares on the AMM. Claim USDC
                  rewards every quarter.
                </p>
              </div>
              <Link
                href="/ipo"
                className="btn-neon-cyan text-sm px-6 py-3 text-center block mt-7"
              >
                Browse IPOs →
              </Link>
            </div>
          </AnimateIn>

          <AnimateIn direction="right" delay={100}>
            <div
              className="glass-panel rounded-3xl p-8 border border-neon-purple/15 relative overflow-hidden h-full flex flex-col"
              style={{
                boxShadow: "0 0 60px rgba(139,92,246,0.04)",
              }}
            >
              <div className="absolute top-0 left-0 w-48 h-48 rounded-full bg-neon-purple/6 blur-3xl pointer-events-none" />
              <div className="flex-1">
                <p className="text-[10px] uppercase tracking-[0.2em] text-neon-purple/60 font-mono mb-3">
                  For Creators
                </p>
                <h3 className="text-2xl font-bold leading-tight">
                  Raise from
                  <br />
                  your community.
                </h3>
                <p className="text-white/50 text-sm mt-3 leading-relaxed">
                  List your creator token. Launch an IPO. Let your most loyal
                  fans share your success.
                </p>
              </div>
              <Link
                href="/creator-onboarding/step-1"
                className="btn-secondary text-sm px-6 py-3 text-center block mt-7"
              >
                Apply as a Creator →
              </Link>
            </div>
          </AnimateIn>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/[0.06] mt-4">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-white/20 text-xs">
            © {new Date().getFullYear()} Klout-Market — Solana Devnet Beta. Alle Token sind wertlos.
          </p>
          <div className="flex items-center gap-6">
            <a
              href="https://x.com/KLOUT_Market"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/25 hover:text-white/70 transition-colors"
              aria-label="X (Twitter)"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.744l7.73-8.835L1.254 2.25H8.08l4.261 5.636 5.903-5.636Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z" />
              </svg>
            </a>
            <nav className="flex items-center gap-6 text-xs text-white/25">
              <a href="/terms" className="hover:text-white/50 transition-colors">AGB</a>
              <a href="/privacy" className="hover:text-white/50 transition-colors">Datenschutz</a>
              <a href="/impressum" className="hover:text-white/50 transition-colors">Impressum</a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
