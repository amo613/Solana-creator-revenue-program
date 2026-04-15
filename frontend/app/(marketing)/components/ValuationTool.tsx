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

      // Scroll to result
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
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 relative">
      {/* Background glow */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[600px] rounded-full pointer-events-none"
        style={{
          background: "radial-gradient(ellipse, rgba(139,92,246,0.08) 0%, rgba(0,242,255,0.04) 40%, transparent 70%)",
        }}
      />

      <div className="relative z-10">
        {/* Header */}
        <div className="text-center mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold text-neon-purple border border-neon-purple/25 bg-neon-purple/8 mb-5">
            <span
              className="w-1.5 h-1.5 rounded-full bg-neon-purple block"
              style={{ animation: "dot-pulse 2s ease-in-out infinite" }}
            />
            Free Instant Valuation
          </div>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight">
            How much is your
            <span
              className="block sm:inline sm:ml-2"
              style={{
                background: "linear-gradient(90deg, #8B5CF6, #00f2ff)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              channel worth?
            </span>
          </h2>
          <p className="text-white/45 mt-3 max-w-lg mx-auto text-sm sm:text-base">
            Paste your YouTube, X, or TikTok handle. Our algorithm estimates your creator value in seconds.
          </p>
        </div>

        {/* Input form */}
        <form onSubmit={handleSubmit} className="max-w-2xl mx-auto">
          <div className="glass-panel rounded-2xl border border-white/[0.09] p-3">
            {/* Platform toggle */}
            <div className="flex gap-2 mb-3 flex-wrap">
              <button
                type="button"
                onClick={() => { setPlatform("youtube"); setResult(null); setError(null); }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                  platform === "youtube"
                    ? "bg-red-500/15 text-red-400 border border-red-500/30"
                    : "bg-white/[0.03] text-white/40 border border-transparent hover:text-white/60"
                }`}
              >
                <svg width="16" height="12" viewBox="0 0 24 18" fill="currentColor">
                  <path d="M23.5 2.8c-.3-1-1-1.8-2-2.1C19.6.2 12 .2 12 .2S4.4.2 2.5.7C1.5 1 .7 1.8.4 2.8 0 4.8 0 9 0 9s0 4.2.4 6.2c.3 1 1 1.8 2.1 2.1C4.4 17.8 12 17.8 12 17.8s7.6 0 9.5-.5c1-.3 1.7-1 2-2.1.5-2 .5-6.2.5-6.2s0-4.2-.5-6.2zM9.6 12.8V5.2L16 9l-6.4 3.8z" />
                </svg>
                YouTube
              </button>
              <button
                type="button"
                onClick={() => { setPlatform("x"); setResult(null); setError(null); }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                  platform === "x"
                    ? "bg-white/10 text-white border border-white/20"
                    : "bg-white/[0.03] text-white/40 border border-transparent hover:text-white/60"
                }`}
              >
                <span className="text-base font-black">𝕏</span>
                X / Twitter
              </button>
              <button
                type="button"
                onClick={() => { setPlatform("tiktok"); setResult(null); setError(null); }}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                  platform === "tiktok"
                    ? "border"
                    : "bg-white/[0.03] text-white/40 border border-transparent hover:text-white/60"
                }`}
                style={platform === "tiktok" ? {
                  background: "rgba(255,0,80,0.12)",
                  color: "#ff4d7d",
                  borderColor: "rgba(255,0,80,0.3)",
                } : {}}
              >
                <span className="text-base">♪</span>
                TikTok
              </button>
            </div>

            {/* Input + button */}
            <div className="flex gap-2">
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
                className="flex-1 bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-3.5 text-sm text-white placeholder:text-white/25 focus:outline-none focus:border-neon-purple/40 focus:ring-1 focus:ring-neon-purple/20 transition-all"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="px-6 py-3.5 rounded-xl text-sm font-bold transition-all flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  background: loading
                    ? "rgba(139,92,246,0.3)"
                    : "linear-gradient(135deg, #8B5CF6, #6D28D9)",
                  boxShadow: loading ? "none" : "0 0 24px rgba(139,92,246,0.3)",
                  color: "white",
                }}
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Analyzing...
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-base">search</span>
                    Get Value
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Error */}
        {error && (
          <div className="max-w-2xl mx-auto mt-4">
            <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          </div>
        )}

        {/* Result card */}
        {result && (
          <div ref={resultRef} className="max-w-3xl mx-auto mt-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div
              className="rounded-3xl overflow-hidden relative"
              style={{
                background: "rgba(8,8,22,0.95)",
                border: "1px solid rgba(139,92,246,0.2)",
                boxShadow: "0 0 80px rgba(139,92,246,0.08), 0 0 160px rgba(0,242,255,0.04)",
              }}
            >
              {/* Glow accents */}
              <div
                className="absolute -top-20 -left-20 w-60 h-60 rounded-full pointer-events-none"
                style={{ background: "radial-gradient(circle, rgba(139,92,246,0.15) 0%, transparent 70%)" }}
              />
              <div
                className="absolute -bottom-20 -right-20 w-60 h-60 rounded-full pointer-events-none"
                style={{ background: "radial-gradient(circle, rgba(0,242,255,0.1) 0%, transparent 70%)" }}
              />

              <div className="relative z-10 p-6 sm:p-8">
                {/* Top: Avatar + Name + Platform */}
                <div className="flex items-center gap-4 mb-6">
                  <div
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-full p-[3px] flex-shrink-0"
                    style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }}
                  >
                    <div className="w-full h-full rounded-full bg-[#0a0a14] flex items-center justify-center overflow-hidden">
                      {result.metrics.avatarUrl ? (
                        <Image
                          src={result.metrics.avatarUrl}
                          alt={result.metrics.displayName}
                          width={80}
                          height={80}
                          className="w-full h-full rounded-full object-cover"
                          unoptimized
                        />
                      ) : (
                        <span className="text-2xl font-black text-white">
                          {result.metrics.displayName[0]?.toUpperCase() ?? "?"}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xl sm:text-2xl font-black text-white truncate">
                      {result.metrics.displayName}
                    </h3>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-white/30 font-mono">
                        @{result.metrics.handle}
                      </span>
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                        style={{
                          background:
                            result.metrics.platform === "youtube"
                              ? "rgba(239,68,68,0.15)"
                              : result.metrics.platform === "tiktok"
                                ? "rgba(255,0,80,0.12)"
                                : "rgba(255,255,255,0.08)",
                          color:
                            result.metrics.platform === "youtube"
                              ? "#f87171"
                              : result.metrics.platform === "tiktok"
                                ? "#ff4d7d"
                                : "rgba(255,255,255,0.5)",
                          border: `1px solid ${
                            result.metrics.platform === "youtube"
                              ? "rgba(239,68,68,0.25)"
                              : result.metrics.platform === "tiktok"
                                ? "rgba(255,0,80,0.3)"
                                : "rgba(255,255,255,0.12)"
                          }`,
                        }}
                      >
                        {result.metrics.platform === "youtube" ? "YouTube" : result.metrics.platform === "tiktok" ? "TikTok" : "X"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Big valuation */}
                <div className="mb-6">
                  <p className="text-[10px] uppercase tracking-[0.25em] text-white/25 font-mono mb-1">
                    Estimated Creator Value
                  </p>
                  <p
                    className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight"
                    style={{
                      background: "linear-gradient(90deg, #8B5CF6, #00f2ff, #c084fc)",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      backgroundClip: "text",
                    }}
                  >
                    {formatUsd(result.valuation.totalValuationUsd)}
                  </p>
                </div>

                {/* Metric cards */}
                <div className="grid grid-cols-3 gap-3 mb-6">
                  {[
                    {
                      label: result.metrics.platform === "youtube" ? "Subscribers" : "Followers",
                      value: formatNumber(result.metrics.subscribers),
                      color: "#00f2ff",
                    },
                    {
                      label: "Engagement",
                      value: `${(result.metrics.engagementRate * 100).toFixed(1)}%`,
                      color: "#8B5CF6",
                    },
                    {
                      label: "Est. Monthly Rev",
                      value: formatUsd(result.valuation.estimatedMonthlyRevenueUsd),
                      color: "#00ff88",
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl p-3 sm:p-4"
                      style={{
                        background: "rgba(255,255,255,0.03)",
                        border: "1px solid rgba(255,255,255,0.06)",
                      }}
                    >
                      <p className="text-[9px] sm:text-[10px] uppercase tracking-[0.15em] text-white/25 font-mono">
                        {item.label}
                      </p>
                      <p
                        className="text-lg sm:text-xl font-black mt-1 font-mono"
                        style={{ color: item.color }}
                      >
                        {item.value}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Valuation breakdown bar */}
                <div className="mb-6">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-white/20 font-mono mb-2">
                    Valuation Breakdown
                  </p>
                  <div className="flex rounded-lg overflow-hidden h-2.5">
                    {(() => {
                      const b = result.valuation.breakdown;
                      const total = b.revenueValuation + b.audienceValuation + b.brandValuation || 1;
                      return (
                        <>
                          <div
                            style={{
                              width: `${(b.revenueValuation / total) * 100}%`,
                              background: "#8B5CF6",
                            }}
                            title={`Revenue: ${formatUsd(b.revenueValuation)}`}
                          />
                          <div
                            style={{
                              width: `${(b.audienceValuation / total) * 100}%`,
                              background: "#00f2ff",
                            }}
                            title={`Audience: ${formatUsd(b.audienceValuation)}`}
                          />
                          <div
                            style={{
                              width: `${(b.brandValuation / total) * 100}%`,
                              background: "#00ff88",
                            }}
                            title={`Brand: ${formatUsd(b.brandValuation)}`}
                          />
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex gap-4 mt-2">
                    {[
                      { label: "Revenue", color: "#8B5CF6" },
                      { label: "Audience", color: "#00f2ff" },
                      { label: "Brand", color: "#00ff88" },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center gap-1.5">
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{ background: item.color }}
                        />
                        <span className="text-[10px] text-white/30">{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    onClick={shareOnX}
                    className="flex-1 flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-xl text-sm font-bold transition-all hover:scale-[1.02] active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(135deg, rgba(255,255,255,0.12), rgba(255,255,255,0.06))",
                      border: "1px solid rgba(255,255,255,0.15)",
                      color: "white",
                    }}
                  >
                    <span className="font-black text-base">𝕏</span>
                    Share on X
                  </button>
                  <button
                    onClick={downloadCard}
                    className="flex-1 flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold transition-all hover:scale-[1.02] active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(135deg, rgba(139,92,246,0.15), rgba(0,242,255,0.08))",
                      border: "1px solid rgba(139,92,246,0.25)",
                      color: "#c4b5fd",
                    }}
                  >
                    <span className="material-symbols-outlined text-base">download</span>
                    Download Card
                  </button>
                  <a
                    href="/creator-onboarding/step-1"
                    className="flex-1 flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold transition-all hover:scale-[1.02] active:scale-[0.98]"
                    style={{
                      background: "linear-gradient(135deg, #8B5CF6, #6D28D9)",
                      boxShadow: "0 0 24px rgba(139,92,246,0.3)",
                      color: "white",
                    }}
                  >
                    <span className="material-symbols-outlined text-base">rocket_launch</span>
                    List on Klout
                  </a>
                </div>

                {/* Disclaimer */}
                <p className="text-[10px] text-white/15 text-center mt-4">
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
