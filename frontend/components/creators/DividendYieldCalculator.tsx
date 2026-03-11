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

  const lastFundedRound = useMemo(
    () =>
      dividendRounds
        .filter((r) => r.status === "FUNDED" && r.totalPayoutUsdc)
        .sort((a, b) => new Date(b.fundedAt ?? 0).getTime() - new Date(a.fundedAt ?? 0).getTime())[0] ?? null,
    [dividendRounds]
  );

  const offered = Number(offeredShares ?? TOTAL_SUPPLY);
  const sharesNum = Math.max(0, Math.floor(Number(sharesInput) || 0));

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
    <div
      className="rounded-2xl overflow-hidden"
      style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.15)" }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
        <span
          style={{
            width: 8, height: 8, borderRadius: "50%",
            background: "#fbbf24", boxShadow: "0 0 8px #fbbf24",
            display: "inline-block", flexShrink: 0,
          }}
        />
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">
          Dividend Yield Calculator
        </span>
        {lastFundedRound && (
          <span className="ml-auto text-[10px] text-white/20 font-mono">
            Q{lastFundedRound.quarter} {lastFundedRound.year}
          </span>
        )}
      </div>

      <div className="p-5 space-y-5">
        {/* Sub-label */}
        <p className="text-white/30 text-xs">
          {lastFundedRound
            ? `Based on Q${lastFundedRound.quarter} ${lastFundedRound.year} — ${fmtUsdc(lastPayoutUsdc!)} total payout`
            : "No funded dividend round yet"}
        </p>

        {/* Input */}
        <div>
          <label className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2 block">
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
              className="w-full rounded-xl px-4 py-3 text-white text-sm placeholder:text-white/20 outline-none transition-all"
              style={{
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
              }}
              onFocus={(e) => {
                e.currentTarget.style.borderColor = "rgba(251,191,36,0.4)";
                e.currentTarget.style.boxShadow = "0 0 0 2px rgba(251,191,36,0.08)";
              }}
              onBlur={(e) => {
                e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
                e.currentTarget.style.boxShadow = "none";
              }}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-white/25 tracking-widest">
              SHARES
            </span>
          </div>
          {portfolioValueUsd !== null && (
            <p className="text-white/25 text-[10px] mt-1.5 ml-1">
              Portfolio value ≈ {fmtUsdc(portfolioValueUsd)} at current price
            </p>
          )}
        </div>

        {/* Result chips */}
        <div className="grid grid-cols-3 gap-2.5">
          {[
            {
              label: "Per Quarter",
              value: quarterlyUsdc !== null ? fmtUsdc(quarterlyUsdc) : "—",
              sub: "USDC",
              active: quarterlyUsdc !== null,
              activeColor: "#8B5CF6",
              activeBorder: "rgba(139,92,246,0.25)",
              activeBg: "rgba(139,92,246,0.08)",
            },
            {
              label: "Per Year",
              value: annualUsdc !== null ? fmtUsdc(annualUsdc) : "—",
              sub: "USDC est.",
              active: annualUsdc !== null,
              activeColor: "#00f2ff",
              activeBorder: "rgba(0,242,255,0.25)",
              activeBg: "rgba(0,242,255,0.06)",
            },
            {
              label: "Annual Yield",
              value: annualYieldPct !== null ? `${annualYieldPct.toFixed(1)}%` : "—",
              sub: "APY",
              active: annualYieldPct !== null,
              activeColor: "#00ff88",
              activeBorder: "rgba(0,255,136,0.25)",
              activeBg: "rgba(0,255,136,0.06)",
            },
          ].map(({ label, value, sub, active, activeColor, activeBorder, activeBg }) => (
            <div
              key={label}
              className="rounded-xl p-3.5 transition-all"
              style={{
                background: active ? activeBg : "rgba(255,255,255,0.02)",
                border: `1px solid ${active ? activeBorder : "rgba(255,255,255,0.06)"}`,
              }}
            >
              <p className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">{label}</p>
              <p
                className="font-black text-lg leading-none tabular-nums font-mono"
                style={{ color: active ? activeColor : "rgba(255,255,255,0.15)" }}
              >
                {value}
              </p>
              <p className="text-white/25 text-[10px] mt-1">{sub}</p>
            </div>
          ))}
        </div>

        {!lastFundedRound && (
          <p className="text-white/20 text-xs text-center">
            Results will appear once this creator funds their first dividend round.
          </p>
        )}
        {lastFundedRound && sharesNum === 0 && (
          <p className="text-white/20 text-xs text-center">
            Enter a share amount above to see your estimated yield.
          </p>
        )}
      </div>
    </div>
  );
}
