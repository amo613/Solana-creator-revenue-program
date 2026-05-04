"use client";

import { useState, useRef } from "react";
import Image from "next/image";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

interface ValuationResult {
  metrics: {
    platform: "youtube" | "x" | "tiktok";
    handle: string;
    displayName: string;
    avatarUrl: string | null;
    subscribers: number;
    avgViews: number;
    engagementRate: number;
  };
  valuation: {
    totalValuationUsd: number;
    pricePerShareUsd: number;
    confidenceScore: number;
    estimatedMonthlyRevenueUsd: number;
    breakdown: {
      annualRevenueUsd: number;
      revenueValuation: number;
      audienceValuation: number;
      brandValuation: number;
      appliedMultiple: number;
    };
  };
}

function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export default function ValuationTool() {
  const [platform, setPlatform] = useState<"youtube" | "x" | "tiktok">("youtube");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ValuationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const res = await fetch(`${API_BASE}/api/valuation/estimate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, input: input.trim() }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Something went wrong. Please try again.");
      }

      const data: ValuationResult = await res.json();
      setResult(data);

      setTimeout(() => {
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 100);
    } catch (err: any) {
      setError(err.message ?? "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  function getShareUrl(): string {
    if (!result) return "";
    const m = result.metrics;
    const v = result.valuation;
    const ogUrl = new URL("/api/og", window.location.origin);
    ogUrl.searchParams.set("name", m.displayName);
    ogUrl.searchParams.set("handle", m.handle);
    ogUrl.searchParams.set("platform", m.platform);
    if (m.avatarUrl) ogUrl.searchParams.set("avatar", m.avatarUrl);
    ogUrl.searchParams.set("valuation", v.totalValuationUsd.toFixed(0));
    ogUrl.searchParams.set("subscribers", m.subscribers.toString());
    ogUrl.searchParams.set("engagement", m.engagementRate.toFixed(4));
    ogUrl.searchParams.set("revenue", v.estimatedMonthlyRevenueUsd.toFixed(0));
    return ogUrl.toString();
  }

  function shareOnX() {
    if (!result) return;
    const v = result.valuation;
    const m = result.metrics;
    const platformLabel = m.platform === "youtube" ? "YouTube" : m.platform === "tiktok" ? "TikTok" : "X";
    const text = `My ${platformLabel} is valued at ${formatUsd(v.totalValuationUsd)} on @KLOUT_Market\n\nCheck yours →`;
    const shareUrl = `${window.location.origin}/value/${encodeURIComponent(m.handle)}?platform=${m.platform}`;
    const xUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl)}`;
    window.open(xUrl, "_blank");
  }

  async function downloadCard() {
    const cardUrl = getShareUrl();
    try {
      const res = await fetch(cardUrl);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `klout-valuation-${result?.metrics.handle ?? "card"}.png`;
      link.click();
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(cardUrl, "_blank");
    }
  }

  return (
    <section style={{ maxWidth: 1280, margin: "0 auto", padding: "64px 32px", position: "relative" }}>
      {/* Subtle lime glow bg */}
      <div style={{
        position: "absolute", top: "50%", left: "50%",
        transform: "translate(-50%, -50%)",
        width: 800, height: 500, borderRadius: "50%",
        background: "radial-gradient(ellipse, rgba(210,255,58,0.05) 0%, transparent 70%)",
        pointerEvents: "none",
      }} />

      <div style={{ position: "relative", zIndex: 1 }}>
        {/* Section header */}
        <div style={{ textAlign: "center", marginBottom: 40 }}>
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 8,
            padding: "4px 14px", borderRadius: 999, marginBottom: 20,
            background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)",
            color: "var(--lime)",
            fontFamily: "var(--font-mono)", fontSize: 11, textTransform: "uppercase" as const, letterSpacing: "0.08em",
          }}>
            <span style={{
              width: 6, height: 6, borderRadius: "50%", background: "var(--lime)",
              animation: "dot-pulse 2s ease-in-out infinite", flexShrink: 0,
            }} />
            Free Instant Valuation
          </div>
          <h2 style={{
            fontFamily: "var(--font-sans)", fontWeight: 500,
            fontSize: "clamp(28px, 3.5vw, 48px)", letterSpacing: "-0.035em",
            lineHeight: 1.05, margin: 0,
            color: "var(--ink-0)",
          }}>
            How much is your{" "}
            <em style={{
              fontFamily: "'Instrument Serif', 'Times New Roman', serif",
              fontStyle: "italic", fontWeight: 400,
              color: "var(--lime)",
            }}>
              channel worth?
            </em>
          </h2>
          <p style={{
            color: "var(--ink-2)", fontSize: 15, lineHeight: 1.55,
            margin: "16px auto 0", maxWidth: 540,
          }}>
            Paste your YouTube, X, or TikTok handle. Our algorithm estimates your creator value in seconds.
          </p>
        </div>

        {/* Input form */}
        <form onSubmit={handleSubmit} style={{ maxWidth: 680, margin: "0 auto" }}>
          <div className="panel" style={{ borderRadius: 14, padding: 12 }}>
            {/* Platform toggle */}
            <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" as const }}>
              <button
                type="button"
                onClick={() => { setPlatform("youtube"); setResult(null); setError(null); }}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                  cursor: "pointer", transition: "all 0.15s",
                  background: platform === "youtube" ? "rgba(239,68,68,0.12)" : "rgba(255,255,255,0.03)",
                  color: platform === "youtube" ? "#f87171" : "rgba(255,255,255,0.35)",
                  border: platform === "youtube" ? "1px solid rgba(239,68,68,0.3)" : "1px solid transparent",
                }}
              >
                <svg width="16" height="12" viewBox="0 0 24 18" fill="currentColor">
                  <path d="M23.5 2.8c-.3-1-1-1.8-2-2.1C19.6.2 12 .2 12 .2S4.4.2 2.5.7C1.5 1 .7 1.8.4 2.8 0 4.8 0 9 0 9s0 4.2.4 6.2c.3 1 1 1.8 2.1 2.1C4.4 17.8 12 17.8 12 17.8s7.6 0 9.5-.5c1-.3 1.7-1 2-2.1.5-2 .5-6.2.5-6.2s0-4.2-.5-6.2zM9.6 12.8V5.2L16 9l-6.4 3.8z" />
                </svg>
                YouTube
              </button>
              <button
                type="button"
                onClick={() => { setPlatform("x"); setResult(null); setError(null); }}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                  cursor: "pointer", transition: "all 0.15s",
                  background: platform === "x" ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.03)",
                  color: platform === "x" ? "var(--ink-0)" : "rgba(255,255,255,0.35)",
                  border: platform === "x" ? "1px solid rgba(255,255,255,0.18)" : "1px solid transparent",
                }}
              >
                <span style={{ fontSize: 15, fontWeight: 900 }}>𝕏</span>
                X / Twitter
              </button>
              <button
                type="button"
                onClick={() => { setPlatform("tiktok"); setResult(null); setError(null); }}
                style={{
                  display: "flex", alignItems: "center", gap: 8,
                  padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                  cursor: "pointer", transition: "all 0.15s",
                  background: platform === "tiktok" ? "rgba(255,0,80,0.1)" : "rgba(255,255,255,0.03)",
                  color: platform === "tiktok" ? "#ff4d7d" : "rgba(255,255,255,0.35)",
                  border: platform === "tiktok" ? "1px solid rgba(255,0,80,0.28)" : "1px solid transparent",
                }}
              >
                <span style={{ fontSize: 15 }}>♪</span>
                TikTok
              </button>
            </div>

            {/* Input + button */}
            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  platform === "youtube"
                    ? "Paste YouTube URL or @handle..."
                    : platform === "tiktok"
                      ? "Enter TikTok handle (e.g. @charlidamelio)..."
                      : "Enter X handle (e.g. @elonmusk)..."
                }
                style={{
                  flex: 1, background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8,
                  padding: "12px 16px", fontSize: 13, color: "var(--ink-0)",
                  outline: "none", transition: "border-color 0.15s",
                  fontFamily: "var(--font-sans)",
                }}
                onFocus={(e) => { e.target.style.borderColor = "rgba(210,255,58,0.4)"; }}
                onBlur={(e) => { e.target.style.borderColor = "rgba(255,255,255,0.08)"; }}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                style={{
                  padding: "12px 22px", borderRadius: 8, fontSize: 13, fontWeight: 700,
                  cursor: loading || !input.trim() ? "not-allowed" : "pointer",
                  opacity: loading || !input.trim() ? 0.45 : 1,
                  background: loading ? "rgba(210,255,58,0.25)" : "var(--lime)",
                  color: "#050507",
                  border: "none",
                  display: "flex", alignItems: "center", gap: 8,
                  transition: "all 0.15s", whiteSpace: "nowrap" as const,
                  boxShadow: loading || !input.trim() ? "none" : "0 0 20px rgba(210,255,58,0.25)",
                }}
              >
                {loading ? (
                  <>
                    <span style={{
                      width: 14, height: 14, borderRadius: "50%",
                      border: "2px solid rgba(5,5,7,0.25)", borderTopColor: "#050507",
                      animation: "spin 0.7s linear infinite", display: "inline-block",
                    }} />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>search</span>
                    Get Value
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Error */}
        {error && (
          <div style={{ maxWidth: 680, margin: "12px auto 0" }}>
            <div style={{
              borderRadius: 8, background: "rgba(255,90,106,0.08)",
              border: "1px solid rgba(255,90,106,0.2)", padding: "10px 16px",
              fontSize: 13, color: "var(--down)",
            }}>
              {error}
            </div>
          </div>
        )}

        {/* Result card */}
        {result && (
          <div ref={resultRef} style={{ maxWidth: 760, margin: "28px auto 0" }}>
            <div className="panel" style={{
              borderRadius: 16, overflow: "hidden",
              border: "1px solid rgba(210,255,58,0.18)",
              boxShadow: "0 0 60px rgba(210,255,58,0.06)",
              position: "relative",
            }}>
              {/* Subtle glow corners */}
              <div style={{
                position: "absolute", top: -60, left: -60, width: 200, height: 200,
                borderRadius: "50%",
                background: "radial-gradient(circle, rgba(210,255,58,0.08) 0%, transparent 70%)",
                pointerEvents: "none",
              }} />
              <div style={{
                position: "absolute", bottom: -60, right: -60, width: 200, height: 200,
                borderRadius: "50%",
                background: "radial-gradient(circle, rgba(210,255,58,0.06) 0%, transparent 70%)",
                pointerEvents: "none",
              }} />

              <div style={{ position: "relative", zIndex: 1, padding: "28px 32px" }}>
                {/* Avatar + Name */}
                <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
                  <div style={{
                    width: 72, height: 72, borderRadius: "50%", padding: 3, flexShrink: 0,
                    background: "linear-gradient(135deg, rgba(210,255,58,0.5), var(--lime))",
                  }}>
                    <div style={{
                      width: "100%", height: "100%", borderRadius: "50%",
                      background: "var(--bg-1)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden",
                    }}>
                      {result.metrics.avatarUrl ? (
                        <Image
                          src={result.metrics.avatarUrl}
                          alt={result.metrics.displayName}
                          width={72}
                          height={72}
                          style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }}
                          unoptimized
                        />
                      ) : (
                        <span style={{ fontSize: 24, fontWeight: 900, color: "var(--lime)" }}>
                          {result.metrics.displayName[0]?.toUpperCase() ?? "?"}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <h3 style={{ fontSize: 22, fontWeight: 700, color: "var(--ink-0)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {result.metrics.displayName}
                    </h3>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                      <span style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
                        @{result.metrics.handle}
                      </span>
                      <span style={{
                        fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 700,
                        textTransform: "uppercase", letterSpacing: "0.04em",
                        padding: "2px 8px", borderRadius: 3,
                        background: result.metrics.platform === "youtube" ? "rgba(239,68,68,0.12)"
                          : result.metrics.platform === "tiktok" ? "rgba(255,0,80,0.1)"
                          : "rgba(255,255,255,0.07)",
                        color: result.metrics.platform === "youtube" ? "#f87171"
                          : result.metrics.platform === "tiktok" ? "#ff4d7d"
                          : "rgba(255,255,255,0.5)",
                        border: `1px solid ${result.metrics.platform === "youtube" ? "rgba(239,68,68,0.25)"
                          : result.metrics.platform === "tiktok" ? "rgba(255,0,80,0.28)"
                          : "rgba(255,255,255,0.1)"}`,
                      }}>
                        {result.metrics.platform === "youtube" ? "YouTube" : result.metrics.platform === "tiktok" ? "TikTok" : "X"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Big valuation */}
                <div style={{ marginBottom: 24 }}>
                  <p style={{
                    fontSize: 10, textTransform: "uppercase", letterSpacing: "0.2em",
                    color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 6,
                  }}>
                    Estimated Creator Value
                  </p>
                  <p style={{
                    fontFamily: "var(--font-mono)", fontSize: "clamp(36px, 5vw, 60px)",
                    fontWeight: 700, letterSpacing: "-0.04em", lineHeight: 1,
                    color: "var(--lime)",
                    fontVariantNumeric: "tabular-nums",
                  }}>
                    {formatUsd(result.valuation.totalValuationUsd)}
                  </p>
                </div>

                {/* Metric cards */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginBottom: 24 }}>
                  {[
                    {
                      label: result.metrics.platform === "youtube" ? "Subscribers" : "Followers",
                      value: formatNumber(result.metrics.subscribers),
                      color: "var(--lime)",
                    },
                    {
                      label: "Engagement",
                      value: `${(result.metrics.engagementRate * 100).toFixed(1)}%`,
                      color: "var(--up)",
                    },
                    {
                      label: "Est. Monthly Rev",
                      value: formatUsd(result.valuation.estimatedMonthlyRevenueUsd),
                      color: "var(--ink-0)",
                    },
                  ].map((item) => (
                    <div key={item.label} style={{
                      borderRadius: 8, padding: "12px 14px",
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid rgba(255,255,255,0.06)",
                    }}>
                      <p style={{
                        fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em",
                        color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 4,
                      }}>
                        {item.label}
                      </p>
                      <p style={{
                        fontSize: 18, fontWeight: 700, fontFamily: "var(--font-mono)",
                        letterSpacing: "-0.02em", color: item.color,
                        fontVariantNumeric: "tabular-nums",
                      }}>
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Valuation breakdown bar */}
                <div style={{ marginBottom: 24 }}>
                  <p style={{
                    fontSize: 10, textTransform: "uppercase", letterSpacing: "0.15em",
                    color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8,
                  }}>
                    Valuation Breakdown
                  </p>
                  <div style={{ display: "flex", borderRadius: 4, overflow: "hidden", height: 8 }}>
                    {(() => {
                      const b = result.valuation.breakdown;
                      const total = b.revenueValuation + b.audienceValuation + b.brandValuation || 1;
                      return (
                        <>
                          <div style={{ width: `${(b.revenueValuation / total) * 100}%`, background: "var(--lime)" }} title={`Revenue: ${formatUsd(b.revenueValuation)}`} />
                          <div style={{ width: `${(b.audienceValuation / total) * 100}%`, background: "var(--up)" }} title={`Audience: ${formatUsd(b.audienceValuation)}`} />
                          <div style={{ width: `${(b.brandValuation / total) * 100}%`, background: "var(--ink-3)" }} title={`Brand: ${formatUsd(b.brandValuation)}`} />
                        </>
                      );
                    })()}
                  </div>
                  <div style={{ display: "flex", gap: 16, marginTop: 8 }}>
                    {[
                      { label: "Revenue", color: "var(--lime)" },
                      { label: "Audience", color: "var(--up)" },
                      { label: "Brand", color: "var(--ink-3)" },
                    ].map((item) => (
                      <div key={item.label} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ width: 8, height: 8, borderRadius: "50%", background: item.color, flexShrink: 0 }} />
                        <span style={{ fontSize: 11, color: "var(--ink-3)" }}>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action buttons */}
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" as const }}>
                  <button
                    onClick={shareOnX}
                    style={{
                      flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
                      gap: 8, padding: "12px 20px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                      cursor: "pointer", transition: "all 0.15s",
                      background: "rgba(255,255,255,0.06)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      color: "var(--ink-0)",
                    }}
                  >
                    <span style={{ fontWeight: 900, fontSize: 15 }}>𝕏</span>
                    Share on X
                  </button>
                  <button
                    onClick={downloadCard}
                    style={{
                      flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
                      gap: 8, padding: "12px 20px", borderRadius: 8, fontSize: 13, fontWeight: 600,
                      cursor: "pointer", transition: "all 0.15s",
                      background: "rgba(210,255,58,0.06)",
                      border: "1px solid rgba(210,255,58,0.2)",
                      color: "var(--lime)",
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>download</span>
                    Download Card
                  </button>
                  <a
                    href="/creator-onboarding/step-1"
                    style={{
                      flex: 1, display: "flex", alignItems: "center", justifyContent: "center",
                      gap: 8, padding: "12px 20px", borderRadius: 8, fontSize: 13, fontWeight: 700,
                      cursor: "pointer", transition: "all 0.15s", textDecoration: "none",
                      background: "var(--lime)",
                      color: "#050507",
                      boxShadow: "0 0 20px rgba(210,255,58,0.2)",
                    }}
                  >
                    <span className="material-symbols-outlined" style={{ fontSize: 16 }}>rocket_launch</span>
                    List on Klout
                  </a>
                </div>

                <p style={{
                  fontSize: 10, color: "var(--ink-4)", textAlign: "center", marginTop: 16,
                  fontFamily: "var(--font-mono)",
                }}>
                  Estimates based on public data only. Actual valuation may differ after revenue verification.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
