"use client";

import dynamic from "next/dynamic";

const WalletMultiButton = dynamic(
  () =>
    import("@solana/wallet-adapter-react-ui").then(
      (mod) => mod.WalletMultiButton
    ),
  { ssr: false }
);

export default function Home() {
  return (
    <main className="min-h-screen">
      <nav className="flex items-center justify-between px-8 py-4 border-b border-white/10">
        <h1 className="text-2xl font-bold bg-gradient-to-r from-primary-400 to-accent-400 bg-clip-text text-transparent">
          Creator Economy
        </h1>
        <div className="flex items-center gap-6">
          <a href="/creators" className="text-white/70 hover:text-white transition">
            Creators
          </a>
          <a href="/ipo" className="text-white/70 hover:text-white transition">
            IPOs
          </a>
          <a href="/portfolio" className="text-white/70 hover:text-white transition">
            Portfolio
          </a>
          <WalletMultiButton />
        </div>
      </nav>

      <section className="flex flex-col items-center justify-center px-8 py-32 text-center">
        <h2 className="text-5xl font-bold mb-6 max-w-3xl leading-tight">
          Invest in the Creators{" "}
          <span className="bg-gradient-to-r from-primary-400 to-accent-500 bg-clip-text text-transparent">
            You Believe In
          </span>
        </h2>
        <p className="text-xl text-white/60 mb-12 max-w-2xl">
          Buy shares of your favorite content creators. Trade on a real market.
          Earn quarterly dividends. Powered by Solana.
        </p>
        <div className="flex gap-4">
          <a
            href="/ipo"
            className="px-8 py-3 bg-primary-600 hover:bg-primary-700 rounded-lg font-semibold transition"
          >
            Browse Active IPOs
          </a>
          <a
            href="/creators"
            className="px-8 py-3 border border-white/20 hover:border-white/40 rounded-lg font-semibold transition"
          >
            Explore Creators
          </a>
        </div>
      </section>
    </main>
  );
}
