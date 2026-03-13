"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatNumber } from "@/lib/format";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";

export default function OnboardingStep3() {
  const router = useRouter();
  const [offeredPct, setOfferedPct] = useState(20);
  const [onboarding, setOnboarding] = useState<any>(null);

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
  }, [router]);

  const totalSupply = 1_000_000_000;
  const offeredShares = Math.floor(totalSupply * (offeredPct / 100));
  const retainedShares = totalSupply - offeredShares;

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

      <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
        {/* Panel header */}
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

            {/* Custom slider */}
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
              {/* Bar */}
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
                <div
                  className="flex items-center justify-center text-[10px] font-bold text-white/30 flex-1 transition-all duration-300"
                >
                  {100 - offeredPct}%
                </div>
              </div>

              {/* Legend */}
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
  );
}
