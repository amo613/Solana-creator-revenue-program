"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatNumber } from "@/lib/format";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";
import * as api from "@/lib/api";

interface ValuationData {
  totalValuationUsd: number;
  pricePerShareUsd: number;
  ipoPricePerShareLamports: number;
  confidenceScore: number;
  breakdown: {
    revenueValuation: number;
    audienceValuation: number;
    brandValuation: number;
    appliedMultiple: number;
  };
}

function formatUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

export default function OnboardingStep3() {
  const router = useRouter();
  const [offeredPct, setOfferedPct] = useState(20);
  const [onboarding, setOnboarding] = useState<any>(null);
  const [valuation, setValuation] = useState<ValuationData | null>(null);
  const [valuationLoading, setValuationLoading] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    let parsed: any;
    try {
      parsed = JSON.parse(stored);
    } catch {
      router.push("/creator-onboarding/step-1");
      return;
    }
    setOnboarding(parsed);

    // Load valuation once
    if (parsed.creatorId) {
      setValuationLoading(true);
      api.getValuation(parsed.creatorId)
        .then((data) => setValuation(data))
        .catch(() => {}) // silently fail — valuation is a preview, not blocking
        .finally(() => setValuationLoading(false));
    }
  }, [router]);

  const totalSupply = 1_000_000_000;
  const offeredShares = Math.floor(totalSupply * (offeredPct / 100));
  const retainedShares = totalSupply - offeredShares;

  // Derived live values from base valuation + current slider
  const ipoMarketCapUsd = valuation
    ? valuation.totalValuationUsd * (offeredPct / 100)
    : null;
  const pricePerShareUsd = valuation
    ? (valuation.totalValuationUsd * (offeredPct / 100)) / offeredShares
    : null;

  function handleNext() {
    if (!onboarding) return;
    const data = { ...onboarding, offeredPct };
    localStorage.setItem("onboarding", JSON.stringify(data));
    router.push("/creator-onboarding/step-4");
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={3} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Configure Your IPO</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 3 of 4 — Choose how many shares to offer investors</p>
      </div>

      <div className="space-y-4">
        {/* ── Valuation Preview Card ─────────────────────────────────────────── */}
        <div
          className="rounded-2xl overflow-hidden"
          style={{
            background: "rgba(6,6,16,0.95)",
            border: "1px solid rgba(139,92,246,0.25)",
            boxShadow: "0 0 40px rgba(139,92,246,0.06), inset 0 0 40px rgba(0,242,255,0.02)",
          }}
        >
          {/* Top accent line */}
          <div className="h-[2px] w-full" style={{ background: "linear-gradient(90deg, #8B5CF6, #00f2ff, transparent)" }} />

          <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }} />
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">
                Estimated Valuation
              </span>
            </div>
            {valuation && (
              <div className="flex items-center gap-1.5">
                <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">Confidence</span>
                <div className="flex gap-0.5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div
                      key={i}
                      className="w-2 h-2 rounded-sm"
                      style={{
                        background: i < Math.round(valuation.confidenceScore / 10)
                          ? i < 6 ? "#00f2ff" : "#8B5CF6"
                          : "rgba(255,255,255,0.08)",
                        boxShadow: i < Math.round(valuation.confidenceScore / 10) && i >= 7
                          ? "0 0 4px rgba(139,92,246,0.6)"
                          : "none",
                      }}
                    />
                  ))}
                </div>
                <span className="text-[10px] font-black font-mono" style={{ color: "#00f2ff" }}>
                  {valuation.confidenceScore}%
                </span>
              </div>
            )}
          </div>

          <div className="p-5">
            {valuationLoading ? (
              <div className="flex items-center justify-center py-8 gap-3">
                <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" strokeWidth="2.5">
                  <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
                <span className="text-[12px] text-white/30">Calculating your valuation…</span>
              </div>
            ) : valuation ? (
              <>
                {/* 3 key metrics */}
                <div className="grid grid-cols-3 gap-3 mb-5">
                  {/* Total Valuation — fixed */}
                  <div
                    className="rounded-xl p-3 text-center"
                    style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.18)" }}
                  >
                    <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgba(139,92,246,0.6)" }}>
                      Total Value
                    </div>
                    <div className="text-lg font-black font-mono tabular-nums" style={{ color: "#8B5CF6", textShadow: "0 0 16px rgba(139,92,246,0.5)" }}>
                      {formatUsd(valuation.totalValuationUsd)}
                    </div>
                    <div className="text-[9px] text-white/20 mt-0.5">of your brand</div>
                  </div>

                  {/* IPO Market Cap — changes with slider */}
                  <div
                    className="rounded-xl p-3 text-center"
                    style={{ background: "rgba(0,242,255,0.05)", border: "1px solid rgba(0,242,255,0.18)" }}
                  >
                    <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgba(0,242,255,0.6)" }}>
                      IPO Raise
                    </div>
                    <div className="text-lg font-black font-mono tabular-nums transition-all duration-150" style={{ color: "#00f2ff", textShadow: "0 0 16px rgba(0,242,255,0.5)" }}>
                      {formatUsd(ipoMarketCapUsd!)}
                    </div>
                    <div className="text-[9px] text-white/20 mt-0.5">at {offeredPct}% float</div>
                  </div>

                  {/* Price per share — changes with slider */}
                  <div
                    className="rounded-xl p-3 text-center"
                    style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.15)" }}
                  >
                    <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgba(0,255,136,0.5)" }}>
                      Per Share
                    </div>
                    <div className="text-lg font-black font-mono tabular-nums transition-all duration-150" style={{ color: "#00ff88", textShadow: "0 0 16px rgba(0,255,136,0.4)" }}>
                      ${pricePerShareUsd! < 0.01
                        ? pricePerShareUsd!.toFixed(5)
                        : pricePerShareUsd!.toFixed(4)}
                    </div>
                    <div className="text-[9px] text-white/20 mt-0.5">USD est.</div>
                  </div>
                </div>

                {/* Breakdown bar */}
                <div className="rounded-xl p-3 mb-4" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
                  <div className="text-[9px] font-bold uppercase tracking-widest text-white/20 mb-2">Valuation Breakdown</div>
                  <div className="flex rounded-md overflow-hidden h-2 mb-2">
                    {[
                      { val: valuation.breakdown.revenueValuation, color: "#8B5CF6" },
                      { val: valuation.breakdown.audienceValuation, color: "#00f2ff" },
                      { val: valuation.breakdown.brandValuation, color: "#00ff88" },
                    ].map(({ val, color }, i) => {
                      const total = valuation.breakdown.revenueValuation + valuation.breakdown.audienceValuation + valuation.breakdown.brandValuation;
                      const pct = total > 0 ? (val / total) * 100 : 33.3;
                      return <div key={i} style={{ width: `${pct}%`, background: color }} />;
                    })}
                  </div>
                  <div className="flex gap-3 flex-wrap">
                    {[
                      { label: "Revenue", val: valuation.breakdown.revenueValuation, color: "#8B5CF6" },
                      { label: "Audience", val: valuation.breakdown.audienceValuation, color: "#00f2ff" },
                      { label: "Brand", val: valuation.breakdown.brandValuation, color: "#00ff88" },
                    ].map(({ label, val, color }) => (
                      <div key={label} className="flex items-center gap-1.5">
                        <div className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />
                        <span className="text-[10px] text-white/35">{label}</span>
                        <span className="text-[10px] font-mono font-bold" style={{ color }}>{formatUsd(val)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Disclaimer */}
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-lg" style={{ background: "rgba(251,191,36,0.05)", border: "1px solid rgba(251,191,36,0.12)" }}>
                  <span className="material-symbols-outlined flex-shrink-0 mt-0.5" style={{ fontSize: "13px", color: "#fbbf24", fontFamily: "Material Symbols Outlined" }}>info</span>
                  <p className="text-[10px]" style={{ color: "rgba(251,191,36,0.6)" }}>
                    Estimate based on connected social metrics. Admin confirms final IPO price after revenue verification.
                  </p>
                </div>
              </>
            ) : (
              // No social connected yet — show placeholder
              <div className="text-center py-6">
                <div className="w-10 h-10 rounded-full mx-auto mb-3 flex items-center justify-center" style={{ background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
                  <span className="material-symbols-outlined text-base" style={{ fontSize: "18px", color: "#8B5CF6", fontFamily: "Material Symbols Outlined" }}>bar_chart</span>
                </div>
                <p className="text-[12px] text-white/30">Connect a social account in Step 2 to see your estimated valuation</p>
              </div>
            )}
          </div>
        </div>

        {/* ── Slider Panel ──────────────────────────────────────────────────── */}
        <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
            <span className="font-bold text-base text-white tracking-tight">Share Distribution</span>
          </div>

          <div className="p-6 space-y-6">
            {/* Slider section */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <label className="text-[10px] font-bold uppercase tracking-widest text-white/30">Offered to Investors</label>
                <div className="text-right">
                  <span className="text-3xl font-black font-mono" style={{ color: "#00f2ff", textShadow: "0 0 20px rgba(0,242,255,0.4)" }}>
                    {offeredPct}%
                  </span>
                </div>
              </div>

              <div className="relative">
                <input
                  type="range"
                  min="5"
                  max="50"
                  value={offeredPct}
                  onChange={(e) => setOfferedPct(parseInt(e.target.value))}
                  className="w-full h-2 rounded-full appearance-none cursor-pointer"
                  style={{
                    background: `linear-gradient(90deg, #8B5CF6 0%, #00f2ff ${((offeredPct - 5) / 45) * 100}%, rgba(255,255,255,0.1) ${((offeredPct - 5) / 45) * 100}%, rgba(255,255,255,0.1) 100%)`,
                    WebkitAppearance: "none",
                  }}
                />
                <style>{`
                  input[type=range]::-webkit-slider-thumb {
                    -webkit-appearance: none;
                    width: 20px;
                    height: 20px;
                    border-radius: 50%;
                    background: linear-gradient(135deg, #8B5CF6, #00f2ff);
                    border: 2px solid rgba(255,255,255,0.8);
                    box-shadow: 0 0 12px rgba(0,242,255,0.5);
                    cursor: pointer;
                  }
                `}</style>
                <div className="flex justify-between text-[10px] font-mono text-white/20 mt-2">
                  <span>5% min</span>
                  <span>50% max</span>
                </div>
              </div>
            </div>

            {/* Visual distribution bar */}
            <div className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="px-4 py-2.5 border-b border-white/[0.05]" style={{ background: "rgba(0,0,0,0.2)" }}>
                <span className="text-[9px] font-bold uppercase tracking-widest text-white/20">Token Distribution — 1,000,000,000 Total</span>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex rounded-lg overflow-hidden h-6" style={{ background: "rgba(255,255,255,0.04)" }}>
                  <div
                    className="flex items-center justify-center text-[10px] font-black text-black transition-all duration-300"
                    style={{
                      width: `${offeredPct}%`,
                      background: "linear-gradient(90deg, #8B5CF6, #00f2ff)",
                      boxShadow: "2px 0 10px rgba(0,242,255,0.3)",
                    }}
                  >
                    {offeredPct > 8 ? `${offeredPct}%` : ""}
                  </div>
                  <div className="flex items-center justify-center text-[10px] font-bold text-white/30 flex-1 transition-all duration-300">
                    {100 - offeredPct}%
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-start gap-2.5 rounded-lg px-3 py-2.5" style={{ background: "rgba(0,242,255,0.04)", border: "1px solid rgba(0,242,255,0.1)" }}>
                    <div className="w-2.5 h-2.5 rounded-sm mt-0.5 flex-shrink-0" style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }} />
                    <div>
                      <div className="text-[10px] text-white/35 mb-0.5">For Investors (IPO)</div>
                      <div className="text-sm font-black font-mono" style={{ color: "#00f2ff" }}>
                        {formatNumber(offeredShares)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5 rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="w-2.5 h-2.5 rounded-sm mt-0.5 flex-shrink-0" style={{ background: "rgba(255,255,255,0.15)" }} />
                    <div>
                      <div className="text-[10px] text-white/35 mb-0.5">Creator Treasury</div>
                      <div className="text-sm font-black font-mono text-white/60">
                        {formatNumber(retainedShares)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Info notice */}
            <div className="rounded-xl px-4 py-3 flex gap-3 items-start"
              style={{ background: "rgba(251,191,36,0.06)", border: "1px solid rgba(251,191,36,0.15)" }}>
              <span className="material-symbols-outlined text-sm flex-shrink-0 mt-0.5" style={{ fontFamily: "Material Symbols Outlined", color: "#fbbf24", fontSize: "16px" }}>info</span>
              <p className="text-xs text-yellow-400/70">
                Total supply is always <strong className="text-yellow-400">1,000,000,000</strong> shares. Your retained shares are locked via vesting and non-tradeable.
              </p>
            </div>

            {/* Navigation */}
            <div className="flex gap-3">
              <button
                onClick={() => router.push("/creator-onboarding/step-2")}
                className="flex-1 py-3 rounded-xl font-bold text-sm text-white/50 transition-all"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.15)"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.08)"; }}
              >
                ← Back
              </button>
              <button
                onClick={handleNext}
                className="flex-1 py-3 rounded-xl font-black text-black text-sm tracking-wide transition-all"
                style={{
                  background: "linear-gradient(135deg, #8B5CF6, #00f2ff)",
                  boxShadow: "0 0 20px rgba(139,92,246,0.35)",
                }}
              >
                Continue to Review →
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
