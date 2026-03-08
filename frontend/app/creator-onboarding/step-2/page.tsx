"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";

function Step2Content() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    const data = JSON.parse(stored);
    setOnboarding(data);

    if (searchParams?.get("status") === "success") {
      setConnected(true);
    }
  }, [router, searchParams]);

  function handleConnectYouTube() {
    if (!onboarding?.creatorId) return;
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-youtube`;
  }

  function handleNext() {
    router.push("/creator-onboarding/step-3");
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={2} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Connect Socials</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 2 of 4 — Link your YouTube to auto-import your stats</p>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
        {/* Panel header */}
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
          <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
          <span className="font-bold text-base text-white tracking-tight">Social Verification</span>
        </div>

        <div className="p-6 space-y-6">
          {connected ? (
            /* Connected state */
            <div className="text-center py-6">
              <div
                className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
                style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", boxShadow: "0 0 24px rgba(0,255,136,0.15)" }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                  <path d="M5 13l4 4L19 7" stroke="#00ff88" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <h2 className="text-xl font-black text-white mb-2">YouTube Connected!</h2>
              <p className="text-white/40 text-sm">Your analytics have been successfully synced.</p>

              {/* Stats preview */}
              <div className="grid grid-cols-3 gap-3 mt-6">
                {["Subscribers", "Avg Views", "Engagement"].map((label) => (
                  <div key={label} className="rounded-xl px-3 py-3 text-center"
                    style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.1)" }}>
                    <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(0,255,136,0.5)" }}>{label}</div>
                    <div className="text-sm font-mono font-semibold text-white">Synced</div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            /* Connect state */
            <div className="space-y-5">
              {/* What we use it for */}
              <div className="rounded-xl p-4 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/25 mb-3">What we import</div>
                {[
                  { icon: "group", label: "Subscriber count", desc: "Used for audience valuation" },
                  { icon: "play_circle", label: "Average monthly views", desc: "Determines influence score" },
                  { icon: "trending_up", label: "Revenue data", desc: "Basis for your IPO valuation" },
                ].map(({ icon, label, desc }) => (
                  <div key={label} className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5"
                      style={{ background: "rgba(0,242,255,0.08)", border: "1px solid rgba(0,242,255,0.15)" }}>
                      <span className="material-symbols-outlined text-sm" style={{ fontFamily: "Material Symbols Outlined", color: "#00f2ff", fontSize: "14px" }}>{icon}</span>
                    </div>
                    <div>
                      <div className="text-sm text-white/70 font-medium">{label}</div>
                      <div className="text-[11px] text-white/30">{desc}</div>
                    </div>
                  </div>
                ))}
              </div>

              {/* YouTube connect button */}
              <button
                onClick={handleConnectYouTube}
                className="w-full py-4 rounded-xl font-black text-white text-sm tracking-wide transition-all flex items-center justify-center gap-3"
                style={{
                  background: "linear-gradient(135deg, rgba(255,0,0,0.8), rgba(200,0,0,0.9))",
                  border: "1px solid rgba(255,80,80,0.3)",
                  boxShadow: "0 0 20px rgba(255,0,0,0.2)",
                }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = "0 0 30px rgba(255,0,0,0.35)"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = "0 0 20px rgba(255,0,0,0.2)"; }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
                  <path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/>
                </svg>
                Connect YouTube Account
              </button>

              <p className="text-[10px] text-white/20 text-center">
                Read-only access via official YouTube Data API v3 · We never post on your behalf
              </p>
            </div>
          )}

          {/* Navigation */}
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => router.push("/creator-onboarding/step-1")}
              className="flex-1 py-3 rounded-xl font-bold text-sm text-white/50 transition-all"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.15)"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.08)"; }}
            >
              ← Back
            </button>
            <button
              onClick={handleNext}
              disabled={!connected}
              className="flex-1 py-3 rounded-xl font-black text-sm tracking-wide transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              style={{
                background: connected ? "linear-gradient(135deg, #8B5CF6, #00f2ff)" : "rgba(255,255,255,0.05)",
                color: connected ? "#000" : "rgba(255,255,255,0.3)",
                boxShadow: connected ? "0 0 20px rgba(139,92,246,0.35)" : "none",
              }}
            >
              Continue to Step 3 →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingStep2() {
  return (
    <Suspense fallback={
      <div className="max-w-xl mx-auto px-4 py-10">
        <div className="glass-panel rounded-2xl p-8 animate-pulse border border-white/5">
          <div className="h-4 bg-white/10 rounded w-1/3 mb-4" />
          <div className="h-32 bg-white/5 rounded-xl" />
        </div>
      </div>
    }>
      <Step2Content />
    </Suspense>
  );
}
