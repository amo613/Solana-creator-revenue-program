"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";

export default function OnboardingStep2() {
  const router = useRouter();
  const [revenue, setRevenue] = useState("");
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [onboarding, setOnboarding] = useState<any>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    setOnboarding(JSON.parse(stored));
  }, [router]);

  function handleNext() {
    const data = {
      ...onboarding,
      monthlyRevenueCents: Math.round(parseFloat(revenue || "0") * 100),
    };
    sessionStorage.setItem("onboarding", JSON.stringify(data));
    router.push("/creator-onboarding/step-3");
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Progress */}
      <div className="flex items-center gap-2 mb-8">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center gap-2 flex-1">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                s <= 2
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

      <h1 className="text-2xl font-bold mb-2">Revenue & Proof</h1>
      <p className="text-white/50 mb-8">
        Step 2 of 4 — Declare your monthly revenue and upload proof
      </p>

      <div className="card space-y-6">
        <div>
          <label className="text-sm text-white/50 mb-1 block">
            Monthly Revenue (USD)
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white/30">
              $
            </span>
            <input
              type="number"
              value={revenue}
              onChange={(e) => setRevenue(e.target.value)}
              placeholder="10,000"
              className="input pl-8"
              min="0"
            />
          </div>
          <p className="text-xs text-white/30 mt-1">
            Average monthly revenue across all platforms. Will be verified by
            admin.
          </p>
        </div>

        <div>
          <label className="text-sm text-white/50 mb-1 block">
            Revenue Proof (PDF)
          </label>
          <div className="border-2 border-dashed border-white/10 rounded-lg p-6 text-center hover:border-white/20 transition-colors">
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => setProofFile(e.target.files?.[0] || null)}
              className="hidden"
              id="proof-upload"
            />
            <label htmlFor="proof-upload" className="cursor-pointer">
              {proofFile ? (
                <div className="text-primary-400">{proofFile.name}</div>
              ) : (
                <>
                  <div className="text-white/40 mb-2">
                    Click to upload or drag and drop
                  </div>
                  <div className="text-white/20 text-sm">
                    PDF, PNG, JPG up to 10MB
                  </div>
                </>
              )}
            </label>
          </div>
          <p className="text-xs text-white/30 mt-1">
            AdSense reports, Twitch payout history, brand deal invoices, etc.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => router.push("/creator-onboarding/step-1")}
            className="btn-secondary flex-1"
          >
            Back
          </button>
          <button onClick={handleNext} className="btn-primary flex-1">
            Continue to Step 3
          </button>
        </div>
      </div>
    </div>
  );
}
