"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatNumber } from "@/lib/format";

export default function OnboardingStep3() {
  const router = useRouter();
  const [offeredPct, setOfferedPct] = useState(20);
  const [onboarding, setOnboarding] = useState<any>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    setOnboarding(JSON.parse(stored));
  }, [router]);

  const totalSupply = 1_000_000_000;
  const offeredShares = Math.floor(totalSupply * (offeredPct / 100));
  const retainedShares = totalSupply - offeredShares;

  function handleNext() {
    const data = { ...onboarding, offeredPct };
    sessionStorage.setItem("onboarding", JSON.stringify(data));
    router.push("/creator-onboarding/step-4");
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Progress */}
      <div className="flex items-center gap-2 mb-8">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center gap-2 flex-1">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                s <= 3
                  ? "bg-primary-600 text-white"
                  : "bg-white/10 text-white/40"
              }`}
            >
              {s}
            </div>
            {s < 4 && <div className="flex-1 h-px bg-white/10" />}
          </div>
        ))}
      </div>

      <h1 className="text-2xl font-bold mb-2">Configure Your IPO</h1>
      <p className="text-white/50 mb-8">
        Step 3 of 4 — Choose how many shares to offer investors
      </p>

      <div className="card space-y-6">
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm text-white/50">Offered Percentage</label>
            <span className="text-2xl font-bold text-primary-400">
              {offeredPct}%
            </span>
          </div>
          <input
            type="range"
            min="5"
            max="50"
            value={offeredPct}
            onChange={(e) => setOfferedPct(parseInt(e.target.value))}
            className="w-full accent-primary-500"
          />
          <div className="flex justify-between text-xs text-white/30 mt-1">
            <span>5% min</span>
            <span>50% max</span>
          </div>
        </div>

        {/* Visual breakdown */}
        <div className="bg-white/5 rounded-xl p-5">
          <div className="text-sm text-white/50 mb-3">Token Distribution</div>
          <div className="flex rounded-lg overflow-hidden h-8 mb-4">
            <div
              className="bg-primary-600 flex items-center justify-center text-xs font-medium"
              style={{ width: `${offeredPct}%` }}
            >
              {offeredPct > 10 ? `${offeredPct}%` : ""}
            </div>
            <div className="bg-white/10 flex items-center justify-center text-xs font-medium text-white/50 flex-1">
              {100 - offeredPct}%
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-primary-600" />
              <div>
                <div className="text-white/50">For Investors (IPO)</div>
                <div className="font-semibold">
                  {formatNumber(offeredShares)} shares
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded bg-white/10" />
              <div>
                <div className="text-white/50">Creator Treasury</div>
                <div className="font-semibold">
                  {formatNumber(retainedShares)} shares
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-3 text-sm text-yellow-400">
          Total supply is always 1,000,000,000 shares. Your retained shares are
          locked and non-tradeable.
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => router.push("/creator-onboarding/step-2")}
            className="btn-secondary flex-1"
          >
            Back
          </button>
          <button onClick={handleNext} className="btn-primary flex-1">
            Continue to Review
          </button>
        </div>
      </div>
    </div>
  );
}
