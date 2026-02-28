"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function Step2Content() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const stored = sessionStorage.getItem("onboarding");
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
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/creators/${onboarding.creatorId}/connect-youtube`;
  }

  function handleNext() {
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

      <h1 className="text-2xl font-bold mb-2">Connect Socials</h1>
      <p className="text-white/50 mb-8">
        Step 2 of 4 — Connect your YouTube to automatically import your stats and revenue.
      </p>

      <div className="card space-y-6">
        <div className="text-center py-6">
          {connected ? (
            <div className="space-y-4">
              <div className="w-16 h-16 bg-green-500/20 text-green-500 rounded-full flex items-center justify-center mx-auto text-2xl">
                ✓
              </div>
              <h2 className="text-xl font-bold">YouTube Connected!</h2>
              <p className="text-white/50">Your analytics have been successfully synced.</p>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-white/50 mb-4">
                We use the official YouTube API to fetch your subscriber count, view time, and ad revenue. This data is used to calculate your valuation.
              </p>
              <button
                onClick={handleConnectYouTube}
                className="bg-red-600 hover:bg-red-700 text-white font-bold py-3 px-6 rounded-lg w-full transition flex items-center justify-center gap-2"
              >
                Connect YouTube Account
              </button>
            </div>
          )}
        </div>

        <div className="flex gap-3">
          <button
            onClick={() => router.push("/creator-onboarding/step-1")}
            className="btn-secondary flex-1"
          >
            Back
          </button>
          <button onClick={handleNext} disabled={!connected} className="btn-primary flex-1">
            Continue to Step 3
          </button>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingStep2() {
  return (
    <Suspense fallback={<div className="max-w-xl mx-auto px-4 py-10 text-white/50">Loading...</div>}>
      <Step2Content />
    </Suspense>
  );
}
