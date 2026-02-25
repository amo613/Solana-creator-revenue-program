"use client";

import Link from "next/link";

export default function Home() {
  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-primary-600/10 to-transparent pointer-events-none" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 sm:py-32 text-center relative">
          <h1 className="text-4xl sm:text-6xl font-bold mb-6 leading-tight">
            Invest in the Creators{" "}
            <span className="bg-gradient-to-r from-primary-400 to-accent-500 bg-clip-text text-transparent">
              You Believe In
            </span>
          </h1>
          <p className="text-lg sm:text-xl text-white/60 mb-10 max-w-2xl mx-auto">
            Buy shares of content creators. Trade on a real market. Earn
            quarterly dividends. All on Solana.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link href="/ipo" className="btn-primary text-lg px-8 py-3">
              Browse Active IPOs
            </Link>
            <Link href="/creators" className="btn-secondary text-lg px-8 py-3">
              Explore Creators
            </Link>
          </div>
        </div>
      </section>

      {/* How it Works */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <h2 className="text-3xl font-bold text-center mb-14">How It Works</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {[
            {
              step: "01",
              title: "Creators List Themselves",
              desc: "Content creators connect their social accounts, verify revenue, and launch an IPO with a fixed share price.",
            },
            {
              step: "02",
              title: "Investors Buy Shares",
              desc: "Buy shares during the IPO at a fixed price, or trade freely on the Raydium DEX after the IPO ends.",
            },
            {
              step: "03",
              title: "Earn Dividends",
              desc: "Every quarter, creators distribute USDC dividends to shareholders based on their verified earnings.",
            },
          ].map((item) => (
            <div key={item.step} className="card text-center">
              <div className="text-5xl font-bold text-primary-500/30 mb-4">
                {item.step}
              </div>
              <h3 className="text-xl font-semibold mb-3">{item.title}</h3>
              <p className="text-white/50">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Stats */}
      <section className="border-y border-white/10 bg-white/[0.02]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
            {[
              { value: "1B", label: "Shares per Creator" },
              { value: "1%", label: "Transfer Fee" },
              { value: "90d", label: "Claim Window" },
              { value: "USDC", label: "Dividend Currency" },
            ].map((stat) => (
              <div key={stat.label}>
                <div className="text-3xl font-bold text-primary-400">
                  {stat.value}
                </div>
                <div className="text-sm text-white/50 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <h2 className="text-3xl font-bold mb-4">Are You a Creator?</h2>
        <p className="text-white/50 mb-8 max-w-xl mx-auto">
          List yourself on the Creator Economy. Let your community invest in
          your growth and share in your success.
        </p>
        <Link
          href="/creator-onboarding/step-1"
          className="btn-primary text-lg px-8 py-3"
        >
          Start Your IPO
        </Link>
      </section>
    </div>
  );
}
