"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatNumber } from "@/lib/format";
import * as api from "@/lib/api";

export default function OnboardingStep4() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const stored = sessionStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    setOnboarding(JSON.parse(stored));
  }, [router]);

  async function handleSubmit() {
    if (!onboarding) return;
    setSubmitting(true);
    setError("");

    try {
      // In the new flow, the creator is already in the DB via init. 
      // We just need to update their offeredPct
      await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001"}/api/creators/${onboarding.creatorId}/set-offered-pct`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`, // using token if we store it there
        },
        body: JSON.stringify({ offeredPct: onboarding.offeredPct }),
      });

      sessionStorage.removeItem("onboarding");
      setSuccess(true);
    } catch (err: any) {
      console.error("Creator registration failed:", err?.message ?? err);
      setError("Registration failed. Please try again or contact support.");
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <div className="w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center mx-auto mb-4">
            <svg
              className="w-8 h-8 text-green-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
          </div>
          <h2 className="text-2xl font-bold mb-2">Registration Submitted!</h2>
          <p className="text-white/50 mb-6">
            Your creator profile has been submitted for verification. Our admin
            team will review your revenue proof and set your IPO price.
          </p>
          <button
            onClick={() => router.push("/creators")}
            className="btn-primary"
          >
            View Creators
          </button>
        </div>
      </div>
    );
  }

  if (!onboarding) return null;

  const totalSupply = 1_000_000_000;
  const offeredShares = Math.floor(
    totalSupply * (onboarding.offeredPct / 100)
  );

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Progress */}
      <div className="flex items-center gap-2 mb-8">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center gap-2 flex-1">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold bg-primary-600 text-white`}
            >
              {s}
            </div>
            {s < 4 && <div className="flex-1 h-px bg-primary-500/30" />}
          </div>
        ))}
      </div>

      <h1 className="text-2xl font-bold mb-2">Review & Submit</h1>
      <p className="text-white/50 mb-8">
        Step 4 of 4 — Confirm your details and submit for review
      </p>

      <div className="card space-y-4">
        <div className="space-y-3">
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Handle</span>
            <span className="font-semibold">@{onboarding.handle}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Display Name</span>
            <span className="font-semibold">{onboarding.displayName}</span>
          </div>
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Wallet</span>
            <span className="font-mono text-sm text-white/70">
              {publicKey?.toBase58().slice(0, 8)}...
              {publicKey?.toBase58().slice(-6)}
            </span>
          </div>
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Monthly Revenue</span>
            <span className="font-semibold">
              ${((onboarding.monthlyRevenueCents || 0) / 100).toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Offered</span>
            <span className="font-semibold">{onboarding.offeredPct}%</span>
          </div>
          <div className="flex justify-between py-2 border-b border-white/5">
            <span className="text-white/50">Shares for Investors</span>
            <span className="font-semibold">
              {formatNumber(offeredShares)}
            </span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-white/50">Total Supply</span>
            <span className="font-semibold">1,000,000,000</span>
          </div>
        </div>

        <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-3 text-sm text-blue-400">
          After submission, our team will verify your revenue and set your IPO
          price based on the valuation algorithm. You&apos;ll be notified when
          your IPO is ready to launch.
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <button
            onClick={() => router.push("/creator-onboarding/step-3")}
            className="btn-secondary flex-1"
          >
            Back
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="btn-primary flex-1"
          >
            {submitting ? "Submitting..." : "Submit for Review"}
          </button>
        </div>
      </div>
    </div>
  );
}
