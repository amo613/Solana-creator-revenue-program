import Link from "next/link";
import type { CreatorSummary } from "@/lib/api";
import { formatSOL } from "@/lib/format";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

async function getLiveIpos(): Promise<CreatorSummary[]> {
  if (!API_BASE) return [];
  try {
    const res = await fetch(`${API_BASE}/api/creators?status=IPO_ACTIVE&limit=4&page=1&sort=newest`, {
      next: { revalidate: 30 },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.creators ?? [];
  } catch {
    return [];
  }
}

function CreatorAvatar({ handle, avatarUrl }: { handle: string; avatarUrl?: string | null }) {
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={handle}
        className="w-12 h-12 rounded-full object-cover border border-white/10"
      />
    );
  }

  return (
    <div
      className="w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold text-white/70"
      style={{
        background: "linear-gradient(135deg, rgba(0,242,255,0.22), rgba(139,92,246,0.18))",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "0 0 20px rgba(0,242,255,0.12)",
      }}
    >
      {handle.slice(0, 1).toUpperCase()}
    </div>
  );
}

export default async function Home() {
  const liveIpos = await getLiveIpos();

  return (
    <div className="relative">
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 tradingview-grid opacity-40" />
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[720px] h-[720px] rounded-full bg-neon-cyan/10 blur-[140px]" />
        <div className="absolute -top-20 right-0 w-[520px] h-[520px] rounded-full bg-neon-purple/20 blur-[160px]" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 relative">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold text-neon-cyan border border-neon-cyan/30 bg-neon-cyan/10 mb-6">
                <span className="material-symbols-outlined text-sm">bolt</span>
                Live creator markets on Solana
              </div>
              <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-tight">
                Invest in creators.
                <span className="block bg-gradient-to-r from-neon-cyan via-accent-500 to-neon-purple bg-clip-text text-transparent">
                  Own the upside.
                </span>
              </h1>
              <p className="text-lg sm:text-xl text-white/60 mt-6 max-w-xl">
                A real market for creator equity: IPOs, verified revenue, USDC dividends, and on-chain ownership.
              </p>

              <div className="flex flex-col sm:flex-row gap-4 mt-8">
                <Link href="/ipo" className="btn-neon-cyan text-base px-6 py-3">
                  Browse IPOs
                </Link>
                <Link href="/creator-onboarding/step-1" className="btn-secondary text-base px-6 py-3">
                  List Yourself
                </Link>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 mt-10">
                <div className="glass-panel rounded-2xl p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-white/40 font-mono">For Investors</p>
                  <p className="text-sm text-white/70 mt-2">
                    Buy into IPOs, trade on DEX, earn dividends every quarter.
                  </p>
                </div>
                <div className="glass-panel rounded-2xl p-4">
                  <p className="text-xs uppercase tracking-[0.2em] text-white/40 font-mono">For Creators</p>
                  <p className="text-sm text-white/70 mt-2">
                    Unlock capital, reward your community, and prove traction on-chain.
                  </p>
                </div>
              </div>
            </div>

            <div className="relative">
              <div className="glass-panel rounded-3xl p-6 border border-white/10 shadow-neon-card">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-[0.25em] text-white/40 font-mono">IPO Preview</p>
                    <h3 className="text-2xl font-bold mt-2">NovaStreams</h3>
                    <p className="text-sm text-white/50">Verified revenue • 2.4M subscribers</p>
                  </div>
                  <div className="px-3 py-1 rounded-full text-xs font-semibold text-neon-green bg-neon-green/10 border border-neon-green/30">
                    LIVE
                  </div>
                </div>
                <div className="mt-6 grid grid-cols-2 gap-4">
                  {[
                    { label: "IPO Price", value: "0.12 SOL" },
                    { label: "Community Float", value: "18%" },
                    { label: "Dividend Cycle", value: "Quarterly" },
                    { label: "Market Type", value: "On-chain" },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl bg-white/5 p-3 border border-white/10">
                      <p className="text-xs text-white/40 font-mono uppercase tracking-[0.18em]">
                        {item.label}
                      </p>
                      <p className="text-lg font-semibold mt-2">{item.value}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-6 flex items-center justify-between text-sm text-white/50">
                  <span>On-chain ownership proofs</span>
                  <span className="text-neon-cyan">View details →</span>
                </div>
              </div>
              <div className="absolute -bottom-6 -left-6 w-32 h-32 bg-neon-cyan/20 blur-3xl rounded-full" />
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="flex items-center justify-between flex-wrap gap-4 mb-6">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">Live IPOs</p>
            <h2 className="text-2xl sm:text-3xl font-bold mt-2">Active creator offerings</h2>
          </div>
          <Link href="/ipo" className="text-sm text-neon-cyan hover:text-neon-cyan/80">
            View all IPOs
          </Link>
        </div>

        {liveIpos.length > 0 ? (
          <div className="flex gap-4 overflow-x-auto pb-2">
            {liveIpos.map((creator) => (
              <Link
                key={creator.id}
                href={`/ipo/${creator.handle}`}
                className="min-w-[260px] glass-panel rounded-2xl p-4 border border-white/10 hover:border-neon-cyan/30 transition-all"
              >
                <div className="flex items-center gap-3">
                  <CreatorAvatar handle={creator.handle} avatarUrl={creator.avatarUrl} />
                  <div>
                    <p className="text-sm font-semibold">{creator.displayName}</p>
                    <p className="text-xs text-white/50">@{creator.handle}</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2">
                    <p className="text-[10px] text-white/40 font-mono uppercase tracking-[0.2em]">IPO Price</p>
                    <p className="text-sm font-semibold mt-1">
                      {creator.ipoPricePerShareLamports ? `${formatSOL(creator.ipoPricePerShareLamports)} SOL` : "—"}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white/5 border border-white/10 p-2">
                    <p className="text-[10px] text-white/40 font-mono uppercase tracking-[0.2em]">Float</p>
                    <p className="text-sm font-semibold mt-1">
                      {creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}
                    </p>
                  </div>
                </div>
                <div className="mt-4 inline-flex items-center gap-2 text-xs text-neon-green">
                  <span className="w-2 h-2 rounded-full bg-neon-green animate-pulse" />
                  IPO ACTIVE
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="glass-panel rounded-2xl p-6 border border-white/10">
            <p className="text-white/60">
              No live IPOs at the moment. Check back soon or explore listed creators.
            </p>
          </div>
        )}
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="text-center mb-10">
          <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">Feature Stack</p>
          <h2 className="text-3xl font-bold mt-3">A market built for creator equity</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-6 gap-6">
          <div className="glass-panel rounded-3xl p-6 md:col-span-4 border border-white/10">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-neon-cyan">verified</span>
              <h3 className="text-xl font-semibold">Verified revenue proofs</h3>
            </div>
            <p className="text-white/60 mt-4">
              Creator earnings are verified on-chain, so valuation is anchored to real performance.
            </p>
          </div>
          <div className="glass-panel rounded-3xl p-6 md:col-span-2 border border-white/10">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-neon-purple">payments</span>
              <h3 className="text-lg font-semibold">USDC dividends</h3>
            </div>
            <p className="text-white/60 mt-4">Quarterly payouts to shareholders, automated by smart contracts.</p>
          </div>
          <div className="glass-panel rounded-3xl p-6 md:col-span-2 border border-white/10">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-neon-green">military_tech</span>
              <h3 className="text-lg font-semibold">Milestone releases</h3>
            </div>
            <p className="text-white/60 mt-4">Unlock capital as creators ship, grow, and hit revenue milestones.</p>
          </div>
          <div className="glass-panel rounded-3xl p-6 md:col-span-2 border border-white/10">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-neon-cyan">swap_horiz</span>
              <h3 className="text-lg font-semibold">LP split + DEX</h3>
            </div>
            <p className="text-white/60 mt-4">Liquidity bootstraps after IPO for continuous discovery.</p>
          </div>
          <div className="glass-panel rounded-3xl p-6 md:col-span-2 border border-white/10">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-neon-purple">link</span>
              <h3 className="text-lg font-semibold">On-chain ownership</h3>
            </div>
            <p className="text-white/60 mt-4">Your stake is transparent, portable, and composable.</p>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid lg:grid-cols-[1.2fr,0.8fr] gap-10 items-start">
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">How It Works</p>
            <h2 className="text-3xl font-bold mt-3">From onboarding to dividends</h2>
            <ol className="mt-8 space-y-4">
              {[
                "Creator onboarding + revenue verification",
                "IPO launch with fixed price and community float",
                "Secondary trading on the DEX",
                "Quarterly USDC dividends",
                "Milestone-based vesting and LP releases",
              ].map((step, idx) => (
                <li key={step} className="glass-panel rounded-2xl p-4 border border-white/10 flex gap-4">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center font-bold text-neon-cyan bg-neon-cyan/10 border border-neon-cyan/30">
                    {String(idx + 1).padStart(2, "0")}
                  </div>
                  <div>
                    <p className="text-sm text-white/80">{step}</p>
                    <p className="text-xs text-white/40 font-mono mt-2">Secure, on-chain, and transparent.</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="glass-panel rounded-3xl p-6 border border-white/10">
            <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">Trust Layer</p>
            <h3 className="text-2xl font-semibold mt-3">Designed for safety + proof</h3>
            <div className="mt-6 space-y-4 text-sm text-white/60">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-neon-green">shield</span>
                <p>Revenue verification and milestone gates protect capital deployment.</p>
              </div>
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-neon-cyan">paid</span>
                <p>USDC dividends and LP flows are on-chain and auditable.</p>
              </div>
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-neon-purple">lock</span>
                <p>Vesting + split mechanics align creator and investor incentives.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="text-center mb-10">
          <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">FAQ</p>
          <h2 className="text-3xl font-bold mt-3">Quick answers</h2>
        </div>
        <div className="grid md:grid-cols-2 gap-6">
          {[
            {
              q: "What do I actually own?",
              a: "Tokenized creator equity with on-chain ownership and dividend rights.",
            },
            {
              q: "How are dividends paid?",
              a: "Creators distribute USDC quarterly to token holders based on verified revenue.",
            },
            {
              q: "Can I trade after the IPO?",
              a: "Yes, liquidity is provided via LP splits so the token trades on DEX.",
            },
            {
              q: "How do creators get listed?",
              a: "Creators onboard, verify revenue, set float, and launch the IPO with our tooling.",
            },
          ].map((item) => (
            <div key={item.q} className="glass-panel rounded-2xl p-5 border border-white/10">
              <p className="text-sm font-semibold">{item.q}</p>
              <p className="text-sm text-white/60 mt-2">{item.a}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-r from-neon-cyan/10 via-transparent to-neon-purple/10" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="glass-panel rounded-3xl p-8 md:p-12 border border-white/10 text-center">
            <p className="text-xs uppercase tracking-[0.22em] text-white/40 font-mono">Ready</p>
            <h2 className="text-3xl sm:text-4xl font-bold mt-3">Launch or invest in the next creator IPO</h2>
            <p className="text-white/60 mt-4 max-w-2xl mx-auto">
              Join the marketplace where creators raise capital and communities share upside.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center mt-8">
              <Link href="/ipo" className="btn-neon-cyan text-base px-6 py-3">
                Browse IPOs
              </Link>
              <Link href="/creator-onboarding/step-1" className="btn-secondary text-base px-6 py-3">
                List Yourself
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
