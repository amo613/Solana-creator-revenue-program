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
    if (!stored) { router.push("/creator-onboarding/step-1"); return; }
    let parsed: any;
    try { parsed = JSON.parse(stored); } catch { router.push("/creator-onboarding/step-1"); return; }
    setOnboarding(parsed);

    if (parsed.creatorId) {
      api.getValuation(parsed.creatorId)
        .then((data: any) => setValuation(data?.valuation ?? null))
        .catch(() => {});
    }
  }, [router]);

  async function handleSubmit() {
    if (!onboarding) return;
    if (!onboarding.creatorId) { setError("Session expired. Please restart onboarding."); return; }
    if (!onboarding.offeredPct) { setError("Float percentage is missing. Please go back to step 3."); return; }
    setSubmitting(true);
    setError("");
    try {
      await api.setOfferedPct(onboarding.creatorId, onboarding.offeredPct);
      localStorage.removeItem("onboarding");
      await refetchCreator();
      setSuccess(true);
    } catch (err: unknown) {
      setError("Registration failed. Please try again or contact support.");
    } finally {
      setSubmitting(false);
    }
  }

  /* ── Success screen ── */
  if (success) {
    return (
      <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
        <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
          <div className="panel rounded-2xl" style={{ overflow: "hidden", borderColor: "rgba(61,220,151,0.2)" }}>
            <div style={{ height: 2, background: "linear-gradient(90deg, var(--up), rgba(61,220,151,0.3), transparent)" }} />
            <div style={{ padding: "48px 32px", textAlign: "center" }}>
              {/* Glow circle */}
              <div style={{ position: "relative", margin: "0 auto 24px", width: 80, height: 80 }}>
                <div className="animate-ping" style={{ position: "absolute", inset: 0, borderRadius: "50%", background: "rgba(61,220,151,0.15)" }} />
                <div style={{ width: 80, height: 80, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(61,220,151,0.08)", border: "1px solid rgba(61,220,151,0.3)", boxShadow: "0 0 32px rgba(61,220,151,0.15)" }}>
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
                    <path d="M5 13l4 4L19 7" stroke="var(--up)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>

              <h2 style={{ fontSize: 24, fontWeight: 800, color: "var(--up)", margin: "0 0 8px" }}>Registration Submitted!</h2>
              <p style={{ fontSize: 14, color: "var(--ink-2)", marginBottom: 32, maxWidth: 380, marginLeft: "auto", marginRight: "auto", lineHeight: 1.6 }}>
                Your creator profile is under review. Our admin team will verify your revenue proof and set your IPO price — usually within 24–48 hours.
              </p>

              {/* What happens next */}
              <div style={{ background: "rgba(61,220,151,0.04)", border: "1px solid rgba(61,220,151,0.1)", borderRadius: 12, padding: "16px", marginBottom: 24, textAlign: "left" }}>
                <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "rgba(61,220,151,0.5)", fontFamily: "var(--font-mono)", marginBottom: 12 }}>What happens next</div>
                {[
                  "Admin team verifies your revenue proof",
                  "Valuation algorithm calculates your IPO price",
                  "Your IPO goes live for investors",
                  "Token launches on Raydium after IPO ends",
                ].map((step, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: i < 3 ? 10 : 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginTop: 1, background: "rgba(61,220,151,0.1)", border: "1px solid rgba(61,220,151,0.25)", fontSize: 9, fontWeight: 800, color: "var(--up)", fontFamily: "var(--font-mono)" }}>
                      {i + 1}
                    </div>
                    <span style={{ fontSize: 13, color: "var(--ink-2)" }}>{step}</span>
                  </div>
                ))}
              </div>

              <button
                onClick={() => router.push("/creators")}
                style={{ width: "100%", padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14, border: "none", cursor: "pointer", background: "var(--up)", color: "#07080a" }}
              >
                View All Creators →
              </button>
            </div>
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
  const ammPoolReserve = Math.floor(totalSupply * (ammPoolReservePct / 100));
  const vestingShares = totalSupply - offeredShares - ammPoolReserve;

  const reviewRows = [
    { label: "Handle", value: `@${onboarding.handle}`, mono: true },
    { label: "Display Name", value: onboarding.displayName },
    { label: "Wallet", value: publicKey ? `${publicKey.toBase58().slice(0, 8)}…${publicKey.toBase58().slice(-6)}` : "—", mono: true },
    { label: "Monthly Revenue", value: `$${((onboarding.monthlyRevenueCents || 0) / 100).toLocaleString()}` },
    { label: "Float Offered", value: `${offeredPct}%`, accent: "var(--lime)" },
    { label: "Investor Shares", value: formatNumber(offeredShares), accent: "var(--lime)" },
    { label: "AMM Pool Reserve", value: formatNumber(ammPoolReserve), accent: "#8B5CF6" },
    { label: "Vesting Account (Locked)", value: formatNumber(vestingShares) },
    { label: "Total Supply", value: "1,000,000,000" },
  ];

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
        <OnboardingProgressBar currentStep={4} />

        {/* Step header */}
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Creator Onboarding — Step 4 of 4
          </div>
          <h1 style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Review &{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>submit.</em>
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10, marginBottom: 0 }}>Confirm your details and submit for review</p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>Summary</span>
            </div>

            <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 20 }}>
              {/* Review rows */}
              <div style={{ border: "1px solid var(--line-1)", borderRadius: 10, overflow: "hidden" }}>
                {reviewRows.map(({ label, value, mono, accent }, i) => (
                  <div
                    key={label}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between",
                      padding: "12px 16px", fontSize: 13,
                      borderBottom: i < reviewRows.length - 1 ? "1px solid var(--line-1)" : "none",
                      background: i % 2 === 0 ? "var(--bg-2)" : "transparent",
                    }}
                  >
                    <span style={{ fontSize: 12, color: "var(--ink-3)" }}>{label}</span>
                    <span style={{ fontWeight: 600, fontFamily: mono ? "var(--font-mono)" : "var(--font-sans)", color: accent ?? "var(--ink-1)" }}>
                      {value}
                    </span>
                  </div>
                ))}
              </div>

              {/* Distribution mini-bar */}
              <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, padding: "12px 16px" }}>
                <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8 }}>Distribution</div>
                <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 12, gap: 1 }}>
                  <div style={{ width: `${offeredPct}%`, background: "var(--lime)" }} />
                  <div style={{ width: `${ammPoolReservePct}%`, background: "#8B5CF6", opacity: 0.7 }} />
                  <div style={{ flex: 1, background: "var(--bg-3)" }} />
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontFamily: "var(--font-mono)", marginTop: 6 }}>
                  <span style={{ color: "var(--lime)" }}>{offeredPct}% investors</span>
                  <span style={{ color: "#8B5CF6" }}>{ammPoolReservePct}% AMM pool</span>
                  <span style={{ color: "var(--ink-3)" }}>{100 - offeredPct - ammPoolReservePct}% vesting</span>
                </div>
              </div>

              {/* Valuation card */}
              {valuation && (
                <div style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.2)", borderRadius: 10, overflow: "hidden" }}>
                  <div style={{ padding: "10px 16px", borderBottom: "1px solid rgba(139,92,246,0.1)", display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 6px #8B5CF6" }} />
                    <span style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Estimated Valuation</span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", borderTop: "none" }}>
                    {[
                      { label: "Creator Value", value: `$${valuation.totalValuationUsd != null ? Math.round(valuation.totalValuationUsd).toLocaleString() : "—"}`, color: "#8B5CF6" },
                      { label: `IPO Raise (${offeredPct}%)`, value: `$${valuation.totalValuationUsd != null ? Math.round(valuation.totalValuationUsd * (offeredPct / 100)).toLocaleString() : "—"}`, color: "var(--lime)" },
                      { label: "Price / Share", value: `$${valuation.pricePerShareUsd != null ? (valuation.pricePerShareUsd < 0.01 ? valuation.pricePerShareUsd.toFixed(5) : valuation.pricePerShareUsd.toFixed(3)) : "—"}`, color: "var(--up)" },
                    ].map(({ label, value, color }, i) => (
                      <div key={label} style={{ padding: "12px 14px", borderLeft: i > 0 ? "1px solid rgba(139,92,246,0.1)" : "none" }}>
                        <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 4 }}>{label}</div>
                        <div style={{ fontSize: 15, fontWeight: 800, fontFamily: "var(--font-mono)", color }}>{value}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Info */}
              <div style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.12)", borderRadius: 10, padding: "12px 16px", display: "flex", gap: 10, alignItems: "flex-start" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 16, color: "var(--lime)", flexShrink: 0, marginTop: 1 }}>info</span>
                <p style={{ fontSize: 12, color: "rgba(210,255,58,0.6)", margin: 0, lineHeight: 1.6 }}>
                  After submission, our team will verify your revenue and set your IPO price based on the valuation algorithm. You&apos;ll be notified when your IPO is ready to launch.
                </p>
              </div>

              {error && (
                <div style={{ background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.2)", borderRadius: 10, padding: "12px 16px", fontSize: 13, color: "var(--down)" }}>
                  {error}
                </div>
              )}

              {/* Navigation */}
              <div style={{ display: "flex", gap: 12 }}>
                <button
                  onClick={() => router.push("/creator-onboarding/step-3")}
                  style={{ flex: 1, padding: "14px", borderRadius: 10, fontWeight: 700, fontSize: 14, border: "1px solid var(--line-2)", background: "var(--bg-2)", color: "var(--ink-2)", cursor: "pointer" }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-1)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-2)"; }}
                >
                  ← Back
                </button>
                <button
                  onClick={handleSubmit}
                  disabled={submitting}
                  style={{
                    flex: 1, padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14,
                    border: "none", cursor: submitting ? "not-allowed" : "pointer",
                    background: "var(--lime)", color: "#07080a",
                    opacity: submitting ? 0.5 : 1,
                  }}
                >
                  {submitting ? "Submitting…" : "Submit for Review →"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
