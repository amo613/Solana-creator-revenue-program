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
    annualRevenueUsd: number;
    revenueValuation: number;
    audienceValuation: number;
    brandValuation: number;
    appliedMultiple: number;
  };
}

function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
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
    if (!stored) { router.push("/creator-onboarding/step-1"); return; }
    let parsed: any;
    try { parsed = JSON.parse(stored); } catch { router.push("/creator-onboarding/step-1"); return; }
    setOnboarding(parsed);

    if (parsed.creatorId) {
      setValuationLoading(true);
      api.getValuation(parsed.creatorId)
        .then((data) => setValuation(data?.valuation ?? null))
        .catch(() => {})
        .finally(() => setValuationLoading(false));
    }
  }, [router]);

  const totalSupply = 1_000_000_000;
  const offeredShares = Math.floor(totalSupply * (offeredPct / 100));
  const retainedShares = totalSupply - offeredShares;

  const ipoMarketCapUsd = valuation ? valuation.totalValuationUsd * (offeredPct / 100) : null;
  const pricePerShareUsd = valuation
    ? (valuation.totalValuationUsd * (offeredPct / 100)) / offeredShares
    : null;

  function handleNext() {
    if (!onboarding) return;
    localStorage.setItem("onboarding", JSON.stringify({ ...onboarding, offeredPct }));
    router.push("/creator-onboarding/step-4");
  }

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
        <OnboardingProgressBar currentStep={3} />

        {/* Step header */}
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Creator Onboarding — Step 3 of 4
          </div>
          <h1 style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Configure your{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>IPO.</em>
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10, marginBottom: 0 }}>Choose how many shares to offer investors</p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* Valuation Card */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 6px #8B5CF6" }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>Estimated Valuation</span>
              </div>
              {valuation && (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Confidence</span>
                  <div style={{ display: "flex", gap: 2 }}>
                    {Array.from({ length: 10 }).map((_, i) => (
                      <div
                        key={i}
                        style={{
                          width: 8, height: 8, borderRadius: 2,
                          background: i < Math.round(valuation.confidenceScore / 10)
                            ? i < 6 ? "var(--lime)" : "#8B5CF6"
                            : "var(--bg-3)",
                        }}
                      />
                    ))}
                  </div>
                  <span style={{ fontSize: 10, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)" }}>
                    {valuation.confidenceScore}%
                  </span>
                </div>
              )}
            </div>

            <div style={{ padding: "20px" }}>
              {valuationLoading ? (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "32px 0", gap: 12 }}>
                  <svg className="animate-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--lime)" strokeWidth="2.5">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                  </svg>
                  <span style={{ fontSize: 12, color: "var(--ink-3)" }}>Calculating your valuation…</span>
                </div>
              ) : valuation ? (
                <>
                  {/* 3 key metrics */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 20 }}>
                    <div style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.18)", borderRadius: 10, padding: "12px", textAlign: "center" }}>
                      <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "rgba(139,92,246,0.6)", fontFamily: "var(--font-mono)", marginBottom: 6 }}>Total Value</div>
                      <div style={{ fontSize: 18, fontWeight: 800, fontFamily: "var(--font-mono)", color: "#8B5CF6" }}>{formatUsd(valuation.totalValuationUsd)}</div>
                      <div style={{ fontSize: 9, color: "var(--ink-3)", marginTop: 2 }}>of your brand</div>
                    </div>
                    <div style={{ background: "rgba(210,255,58,0.05)", border: "1px solid rgba(210,255,58,0.18)", borderRadius: 10, padding: "12px", textAlign: "center" }}>
                      <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "rgba(210,255,58,0.6)", fontFamily: "var(--font-mono)", marginBottom: 6 }}>IPO Raise</div>
                      <div style={{ fontSize: 18, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)", transition: "all 0.15s" }}>{formatUsd(ipoMarketCapUsd!)}</div>
                      <div style={{ fontSize: 9, color: "var(--ink-3)", marginTop: 2 }}>at {offeredPct}% float</div>
                    </div>
                    <div style={{ background: "rgba(61,220,151,0.04)", border: "1px solid rgba(61,220,151,0.15)", borderRadius: 10, padding: "12px", textAlign: "center" }}>
                      <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "rgba(61,220,151,0.5)", fontFamily: "var(--font-mono)", marginBottom: 6 }}>Per Share</div>
                      <div style={{ fontSize: 18, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--up)", transition: "all 0.15s" }}>
                        ${pricePerShareUsd! < 0.01 ? pricePerShareUsd!.toFixed(5) : pricePerShareUsd!.toFixed(4)}
                      </div>
                      <div style={{ fontSize: 9, color: "var(--ink-3)", marginTop: 2 }}>USD est.</div>
                    </div>
                  </div>

                  {/* Breakdown bar */}
                  <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, padding: "12px", marginBottom: 16 }}>
                    <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8 }}>Valuation Breakdown</div>
                    {(() => {
                      const items = [
                        { label: "Annual Revenue", val: valuation.breakdown.annualRevenueUsd ?? 0, color: "#8B5CF6" },
                        { label: "Audience", val: valuation.breakdown.audienceValuation, color: "var(--lime)" },
                        { label: "Brand", val: valuation.breakdown.brandValuation, color: "var(--up)" },
                      ];
                      const total = items.reduce((s, x) => s + x.val, 0);
                      return (
                        <>
                          <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 8, marginBottom: 8 }}>
                            {items.map(({ val, color }, i) => (
                              <div key={i} style={{ width: `${total > 0 ? (val / total) * 100 : 33.3}%`, background: color }} />
                            ))}
                          </div>
                          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                            {items.map(({ label, val, color }) => (
                              <div key={label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <div style={{ width: 6, height: 6, borderRadius: "50%", background: color, flexShrink: 0 }} />
                                <span style={{ fontSize: 10, color: "var(--ink-2)" }}>{label}</span>
                                <span style={{ fontSize: 10, fontWeight: 700, fontFamily: "var(--font-mono)", color }}>{formatUsd(val)}</span>
                              </div>
                            ))}
                          </div>
                        </>
                      );
                    })()}
                  </div>

                  {/* Disclaimer */}
                  <div style={{ background: "rgba(251,191,36,0.05)", border: "1px solid rgba(251,191,36,0.12)", borderRadius: 10, padding: "10px 14px", display: "flex", gap: 10, alignItems: "flex-start" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 14, color: "#fbbf24", flexShrink: 0, marginTop: 1 }}>info</span>
                    <p style={{ fontSize: 10, color: "rgba(251,191,36,0.6)", margin: 0, lineHeight: 1.6 }}>
                      Estimate based on connected social metrics. Admin confirms final IPO price after revenue verification.
                    </p>
                  </div>
                </>
              ) : (
                <div style={{ textAlign: "center", padding: "24px 0" }}>
                  <div style={{ width: 40, height: 40, borderRadius: "50%", margin: "0 auto 12px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 18, color: "#8B5CF6" }}>bar_chart</span>
                  </div>
                  <p style={{ fontSize: 12, color: "var(--ink-3)", margin: 0 }}>Connect a social account in Step 2 to see your estimated valuation</p>
                </div>
              )}
            </div>
          </div>

          {/* Slider Panel */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>Share Distribution</span>
            </div>

            <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 24 }}>
              {/* Slider */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
                  <label style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Offered to Investors</label>
                  <span style={{ fontSize: 32, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)" }}>{offeredPct}%</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="50"
                  value={offeredPct}
                  onChange={(e) => setOfferedPct(parseInt(e.target.value))}
                  style={{
                    width: "100%", height: 8, borderRadius: 4, appearance: "none", cursor: "pointer",
                    background: `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${((offeredPct - 5) / 45) * 100}%, var(--bg-3) ${((offeredPct - 5) / 45) * 100}%, var(--bg-3) 100%)`,
                  }}
                />
                <style>{`
                  input[type=range]::-webkit-slider-thumb {
                    -webkit-appearance: none;
                    width: 20px; height: 20px;
                    border-radius: 50%;
                    background: var(--lime);
                    border: 2px solid #07080a;
                    box-shadow: 0 0 12px rgba(210,255,58,0.4);
                    cursor: pointer;
                  }
                `}</style>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--ink-3)", marginTop: 8 }}>
                  <span>5% min</span>
                  <span>50% max</span>
                </div>
              </div>

              {/* Distribution bar */}
              <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, overflow: "hidden" }}>
                <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line-1)" }}>
                  <span style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Token Distribution — 1,000,000,000 Total</span>
                </div>
                <div style={{ padding: "16px" }}>
                  <div style={{ display: "flex", borderRadius: 6, overflow: "hidden", height: 24, background: "var(--bg-3)", marginBottom: 12 }}>
                    <div
                      style={{
                        width: `${offeredPct}%`, background: "var(--lime)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: 10, fontWeight: 800, color: "#07080a",
                        transition: "width 0.3s",
                        boxShadow: "2px 0 10px rgba(210,255,58,0.25)",
                      }}
                    >
                      {offeredPct > 8 ? `${offeredPct}%` : ""}
                    </div>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 600, color: "var(--ink-3)", transition: "all 0.3s" }}>
                      {100 - offeredPct}%
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <div style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.1)", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <div style={{ width: 10, height: 10, borderRadius: 2, background: "var(--lime)", flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ fontSize: 10, color: "var(--ink-3)", marginBottom: 2 }}>For Investors (IPO)</div>
                        <div style={{ fontSize: 13, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)" }}>{formatNumber(offeredShares)}</div>
                      </div>
                    </div>
                    <div style={{ background: "var(--bg-3)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "flex-start", gap: 10 }}>
                      <div style={{ width: 10, height: 10, borderRadius: 2, background: "var(--line-2)", flexShrink: 0, marginTop: 2 }} />
                      <div>
                        <div style={{ fontSize: 10, color: "var(--ink-3)", marginBottom: 2 }}>Creator Treasury</div>
                        <div style={{ fontSize: 13, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--ink-2)" }}>{formatNumber(retainedShares)}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Info */}
              <div style={{ background: "rgba(251,191,36,0.05)", border: "1px solid rgba(251,191,36,0.12)", borderRadius: 10, padding: "12px 16px", display: "flex", gap: 10, alignItems: "flex-start" }}>
                <span className="material-symbols-outlined" style={{ fontSize: 16, color: "#fbbf24", flexShrink: 0, marginTop: 1 }}>info</span>
                <p style={{ fontSize: 12, color: "rgba(251,191,36,0.7)", margin: 0, lineHeight: 1.6 }}>
                  Total supply is always <strong style={{ color: "#fbbf24" }}>1,000,000,000</strong> shares. Your retained shares are locked via vesting and non-tradeable.
                </p>
              </div>

              {/* Navigation */}
              <div style={{ display: "flex", gap: 12 }}>
                <button
                  onClick={() => router.push("/creator-onboarding/step-2")}
                  style={{ flex: 1, padding: "14px", borderRadius: 10, fontWeight: 700, fontSize: 14, border: "1px solid var(--line-2)", background: "var(--bg-2)", color: "var(--ink-2)", cursor: "pointer" }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-1)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-2)"; }}
                >
                  ← Back
                </button>
                <button
                  onClick={handleNext}
                  style={{ flex: 1, padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14, border: "none", cursor: "pointer", background: "var(--lime)", color: "#07080a" }}
                >
                  Continue to Review →
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
