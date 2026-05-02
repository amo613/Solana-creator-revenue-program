"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatNumber } from "@/lib/format";
import * as api from "@/lib/api";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";
import { useCreatorContext } from "@/contexts/CreatorContext";

export default function OnboardingStep4() {
  const router = useRouter();
  const { publicKey } = useWallet();
  const { refetch: refetchCreator } = useCreatorContext();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [valuation, setValuation] = useState<any>(null);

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

    // Fetch valuation if we have a creatorId
    if (parsed.creatorId) {
      api.getValuation(parsed.creatorId)
        .then((data: any) => setValuation(data?.valuation ?? null))
        .catch(() => {/* valuation is optional, ignore errors */});
    }
  }, [router]);

  async function handleSubmit() {
    if (!onboarding) return;
    if (!onboarding.creatorId) {
      setError("Session expired. Please restart onboarding.");
      return;
    }
    if (!onboarding.offeredPct) {
      setError("Float percentage is missing. Please go back to step 3.");
      return;
    }
    setSubmitting(true);
    setError("");

    try {
      await api.setOfferedPct(onboarding.creatorId, onboarding.offeredPct);
      localStorage.removeItem("onboarding");
      await refetchCreator();
      setSuccess(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Creator registration failed:", msg);
      setError("Registration failed. Please try again or contact support.");
    } finally {
      setSubmitting(false);
    }
  }

  /* ── Success screen ── */
  if (success) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="glass-panel rounded-2xl overflow-hidden text-center" style={{ border: "1px solid rgba(0,255,136,0.2)" }}>
          {/* Green top accent */}
          <div className="h-[2px] w-full" style={{ background: "linear-gradient(90deg, #00ff88, #00c853, transparent)" }} />

          <div className="p-10">
            {/* Glow circle */}
            <div className="relative mx-auto mb-6 w-20 h-20">
              <div className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ background: "rgba(0,255,136,0.3)" }} />
              <div
                className="w-20 h-20 rounded-full flex items-center justify-center"
                style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.35)", boxShadow: "0 0 32px rgba(0,255,136,0.2)" }}
              >
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
                  <path d="M5 13l4 4L19 7" stroke="#00ff88" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>

            <h2 className="text-2xl font-black mb-2" style={{ color: "#00ff88", textShadow: "0 0 20px rgba(0,255,136,0.3)" }}>
              Registration Submitted!
            </h2>
            <p className="text-white/40 text-sm mb-8 max-w-sm mx-auto leading-relaxed">
              Your creator profile is under review. Our admin team will verify your revenue proof and set your IPO price — usually within 24–48 hours.
            </p>

            {/* What happens next */}
            <div className="rounded-xl p-4 mb-6 text-left space-y-3" style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.1)" }}>
              <div className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgba(0,255,136,0.5)" }}>What happens next</div>
              {[
                "Admin team verifies your revenue proof",
                "Valuation algorithm calculates your IPO price",
                "Your IPO goes live for investors",
                "Token launches on Raydium after IPO ends",
              ].map((step, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <div className="w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 text-[9px] font-black"
                    style={{ background: "rgba(0,255,136,0.12)", border: "1px solid rgba(0,255,136,0.25)", color: "#00ff88" }}>
                    {i + 1}
                  </div>
                  <span className="text-xs text-white/40">{step}</span>
                </div>
              ))}
            </div>

            <button
              onClick={() => router.push("/creators")}
              className="w-full py-3.5 rounded-xl font-black text-black text-sm tracking-wide"
              style={{ background: "linear-gradient(135deg, #00ff88, #00c853)", boxShadow: "0 0 24px rgba(0,255,136,0.4)" }}
            >
              View All Creators →
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!onboarding) return null;

  const totalSupply = 1_000_000_000;
  const offeredPct: number = onboarding.offeredPct ?? 20;
  const ammPoolReservePct = 5;
  const offeredShares = Math.floor(totalSupply * (offeredPct / 100));
  const ammPoolReserve = Math.floor(totalSupply * (ammPoolReservePct / 100)); // always 50M
  const vestingShares = totalSupply - offeredShares - ammPoolReserve;

  const reviewRows = [
    { label: "Handle", value: `@${onboarding.handle}`, mono: true },
    { label: "Display Name", value: onboarding.displayName },
    { label: "Wallet", value: publicKey ? `${publicKey.toBase58().slice(0, 8)}…${publicKey.toBase58().slice(-6)}` : "—", mono: true },
    { label: "Monthly Revenue", value: `$${((onboarding.monthlyRevenueCents || 0) / 100).toLocaleString()}` },
    { label: "Float Offered", value: `${offeredPct}%`, accent: "#00f2ff" },
    { label: "Investor Shares", value: formatNumber(offeredShares), accent: "#00f2ff" },
    { label: "AMM Pool Reserve", value: formatNumber(ammPoolReserve), accent: "#8B5CF6" },
    { label: "Vesting Account (Locked)", value: formatNumber(vestingShares) },
    { label: "Total Supply", value: "1,000,000,000" },
  ];

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={4} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Review & Submit</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 4 of 4 — Confirm your details and submit for review</p>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
        {/* Panel header */}
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
          <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
          <span className="font-bold text-base text-white tracking-tight">Summary</span>
        </div>

        <div className="p-6 space-y-5">
          {/* Review rows */}
          <div className="rounded-xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
            {reviewRows.map(({ label, value, mono, accent }, i) => (
              <div
                key={label}
                className="flex items-center justify-between px-4 py-3 text-sm"
                style={{ borderBottom: i < reviewRows.length - 1 ? "1px solid rgba(255,255,255,0.04)" : "none", background: i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent" }}
              >
                <span className="text-white/35 text-xs">{label}</span>
                <span
                  className={`font-semibold ${mono ? "font-mono" : ""}`}
                  style={{ color: accent ?? "rgba(255,255,255,0.8)" }}
                >
                  {value}
                </span>
              </div>
            ))}
          </div>

          {/* Distribution mini-bar */}
          <div className="rounded-xl px-4 py-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
            <div className="text-[9px] font-bold uppercase tracking-widest text-white/20 mb-2">Distribution</div>
            <div className="flex rounded-md overflow-hidden h-3 gap-[1px]">
              <div
                style={{
                  width: `${offeredPct}%`,
                  background: "linear-gradient(90deg, #8B5CF6, #00f2ff)",
                }}
              />
              <div
                style={{
                  width: `${ammPoolReservePct}%`,
                  background: "#8B5CF6",
                  opacity: 0.6,
                }}
              />
              <div className="flex-1" style={{ background: "rgba(255,255,255,0.08)" }} />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-white/25 mt-1.5">
              <span style={{ color: "#00f2ff" }}>{offeredPct}% investors</span>
              <span style={{ color: "#8B5CF6" }}>{ammPoolReservePct}% AMM pool</span>
              <span>{100 - offeredPct - ammPoolReservePct}% vesting</span>
            </div>
          </div>

          {/* Estimated Valuation Card */}
          {valuation && (
            <div
              className="rounded-xl overflow-hidden"
              style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.2)" }}
            >
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-white/[0.05]">
                <span
                  style={{ width: 6, height: 6, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 6px #8B5CF6", display: "inline-block", flexShrink: 0 }}
                />
                <span className="text-[10px] font-bold uppercase tracking-widest text-white/35">Estimated Valuation</span>
              </div>
              <div className="grid grid-cols-3 divide-x divide-white/[0.05] px-0">
                <div className="px-4 py-3">
                  <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-1">Creator Value</div>
                  <div className="text-base font-black tabular-nums" style={{ color: "#8B5CF6" }}>
                    ${valuation.totalValuationUsd != null
                      ? Math.round(valuation.totalValuationUsd).toLocaleString()
                      : "—"}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-1">IPO Raise ({offeredPct}%)</div>
                  <div className="text-base font-black tabular-nums" style={{ color: "#00f2ff" }}>
                    ${valuation.totalValuationUsd != null
                      ? Math.round(valuation.totalValuationUsd * (offeredPct / 100)).toLocaleString()
                      : "—"}
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-1">Price / Share</div>
                  <div className="text-base font-black tabular-nums" style={{ color: "#00ff88" }}>
                    ${valuation.pricePerShareUsd != null
                      ? valuation.pricePerShareUsd < 0.01
                        ? valuation.pricePerShareUsd.toFixed(5)
                        : valuation.pricePerShareUsd.toFixed(3)
                      : "—"}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Info notice */}
          <div className="rounded-xl px-4 py-3 flex gap-3 items-start"
            style={{ background: "rgba(0,242,255,0.05)", border: "1px solid rgba(0,242,255,0.12)" }}>
            <span className="material-symbols-outlined text-sm flex-shrink-0 mt-0.5" style={{ fontFamily: "Material Symbols Outlined", color: "#00f2ff", fontSize: "16px" }}>info</span>
            <p className="text-xs" style={{ color: "rgba(0,242,255,0.6)" }}>
              After submission, our team will verify your revenue and set your IPO price based on the valuation algorithm. You&apos;ll be notified when your IPO is ready to launch.
            </p>
          </div>

          {error && (
            <div className="rounded-xl px-4 py-3 text-sm text-red-400" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}>
              {error}
            </div>
          )}

          {/* Navigation */}
          <div className="flex gap-3">
            <button
              onClick={() => router.push("/creator-onboarding/step-3")}
              className="flex-1 py-3 rounded-xl font-bold text-sm text-white/50 transition-all"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.15)"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.08)"; }}
            >
              ← Back
            </button>
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="flex-1 py-3 rounded-xl font-black text-black text-sm tracking-wide transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                background: "linear-gradient(135deg, #8B5CF6, #00f2ff)",
                boxShadow: !submitting ? "0 0 24px rgba(139,92,246,0.4)" : "none",
              }}
            >
              {submitting ? "Submitting…" : "Submit for Review →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
