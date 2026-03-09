"use client";

import { useState, useMemo } from "react";
import { DividendRoundData } from "@/lib/hooks";

interface Props {
  offeredShares: string | null | undefined;
  dividendRounds: DividendRoundData[];
  pricePerTokenLamports: string | null | undefined;
  solUsdPrice: number | null;
}

const TOTAL_SUPPLY = 1_000_000_000;

export default function DividendYieldCalculator({
  offeredShares,
  dividendRounds,
  pricePerTokenLamports,
  solUsdPrice,
}: Props) {
  const [sharesInput, setSharesInput] = useState("");

  // Last funded round with a payout
  const lastFundedRound = useMemo(
    () =>
      dividendRounds
        .filter((r) => r.status === "FUNDED" && r.totalPayoutUsdc)
        .sort((a, b) => new Date(b.fundedAt ?? 0).getTime() - new Date(a.fundedAt ?? 0).getTime())[0] ?? null,
    [dividendRounds]
  );

  const offered = Number(offeredShares ?? TOTAL_SUPPLY);
  const sharesNum = Math.max(0, Math.floor(Number(sharesInput) || 0));

  // USDC has 6 decimal places in on-chain representation
  const lastPayoutUsdc = lastFundedRound
    ? Number(lastFundedRound.totalPayoutUsdc) / 1e6
    : null;

  const quarterlyUsdc =
    lastPayoutUsdc !== null && offered > 0 && sharesNum > 0
      ? (sharesNum / offered) * lastPayoutUsdc
      : null;
  const annualUsdc = quarterlyUsdc !== null ? quarterlyUsdc * 4 : null;

  const pricePerShareSol =
    pricePerTokenLamports ? Number(pricePerTokenLamports) / 1e9 : null;
  const portfolioValueUsd =
    pricePerShareSol !== null && solUsdPrice !== null && sharesNum > 0
      ? sharesNum * pricePerShareSol * solUsdPrice
      : null;
  const annualYieldPct =
    annualUsdc !== null && portfolioValueUsd !== null && portfolioValueUsd > 0
      ? (annualUsdc / portfolioValueUsd) * 100
      : null;

  const fmtUsdc = (v: number) =>
    v < 0.01 ? "<$0.01" : `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="glass-panel rounded-2xl p-6 relative overflow-hidden">
      {/* Background glow accent */}
      <div className="absolute inset-0 bg-gradient-to-br from-neon-purple/5 via-transparent to-accent-cyan/5 pointer-events-none" />

      <div className="relative z-10">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-neon-purple to-accent-cyan flex items-center justify-center shrink-0">
            <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 11h.01M12 11h.01M15 11h.01M4 19h16a2 2 0 002-2V7a2 2 0 00-2-2H4a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <h3 className="text-white font-bold text-lg leading-tight">Dividend Yield Calculator</h3>
            <p className="text-white/40 text-xs mt-0.5">
              {lastFundedRound
                ? `Based on Q${lastFundedRound.quarter} ${lastFundedRound.year} — ${fmtUsdc(lastPayoutUsdc!)} total payout`
                : "No funded dividend round yet"}
            </p>
          </div>
        </div>

        {/* Input */}
        <div className="mb-5">
          <label className="text-white/60 text-xs font-semibold uppercase tracking-wider mb-2 block">
            Shares to calculate
          </label>
          <div className="relative">
            <input
              type="number"
              min="0"
              step="1"
              placeholder="e.g. 1,000,000"
              value={sharesInput}
              onChange={(e) => setSharesInput(e.target.value)}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/20 text-sm focus:outline-none focus:border-neon-purple/60 focus:ring-1 focus:ring-neon-purple/30 transition-all"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 text-xs font-mono">
              SHARES
            </span>
          </div>
          {portfolioValueUsd !== null && (
            <p className="text-white/30 text-xs mt-1.5 ml-1">
              Portfolio value ≈ {fmtUsdc(portfolioValueUsd)} at current price
            </p>
          )}
        </div>

        {/* Results */}
        <div className="grid grid-cols-3 gap-3">
          <div className={`rounded-xl p-3.5 border transition-all ${quarterlyUsdc !== null ? "bg-neon-purple/10 border-neon-purple/20" : "bg-white/3 border-white/5"}`}>
            <p className="text-white/40 text-[10px] font-semibold uppercase tracking-wider mb-1">Per Quarter</p>
            <p className={`font-bold text-lg leading-tight ${quarterlyUsdc !== null ? "text-accent-cyan" : "text-white/20"}`}>
              {quarterlyUsdc !== null ? fmtUsdc(quarterlyUsdc) : "—"}
            </p>
            <p className="text-white/30 text-[10px] mt-0.5">USDC</p>
          </div>

          <div className={`rounded-xl p-3.5 border transition-all ${annualUsdc !== null ? "bg-neon-blue/10 border-neon-blue/20" : "bg-white/3 border-white/5"}`}>
            <p className="text-white/40 text-[10px] font-semibold uppercase tracking-wider mb-1">Per Year</p>
            <p className={`font-bold text-lg leading-tight ${annualUsdc !== null ? "text-neon-blue" : "text-white/20"}`}>
              {annualUsdc !== null ? fmtUsdc(annualUsdc) : "—"}
            </p>
            <p className="text-white/30 text-[10px] mt-0.5">USDC est.</p>
          </div>

          <div className={`rounded-xl p-3.5 border transition-all ${annualYieldPct !== null ? "bg-green-500/10 border-green-500/20" : "bg-white/3 border-white/5"}`}>
            <p className="text-white/40 text-[10px] font-semibold uppercase tracking-wider mb-1">Annual Yield</p>
            <p className={`font-bold text-lg leading-tight ${annualYieldPct !== null ? "text-green-400" : "text-white/20"}`}>
              {annualYieldPct !== null ? `${annualYieldPct.toFixed(1)}%` : "—"}
            </p>
            <p className="text-white/30 text-[10px] mt-0.5">APY</p>
          </div>
        </div>

        {!lastFundedRound && (
          <p className="text-white/25 text-xs text-center mt-4">
            Results will appear once this creator funds their first dividend round.
          </p>
        )}
        {lastFundedRound && sharesNum === 0 && (
          <p className="text-white/25 text-xs text-center mt-4">
            Enter a share amount above to see your estimated yield.
          </p>
        )}
      </div>
    </div>
  );
}
