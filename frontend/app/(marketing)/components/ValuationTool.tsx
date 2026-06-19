"use client";

import { useState, useRef } from "react";
import ScoreLoader from "./ScoreLoader";
import KloutScoreCard from "./KloutScoreCard";
import type { ScorePayload, KloutVerdict, ScorePlatform } from "../../../lib/kloutScore";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;

export default function ValuationTool() {
  const [platform, setPlatform] = useState<ScorePlatform>("youtube");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [payload, setPayload] = useState<ScorePayload | null>(null);
  const [verdict, setVerdict] = useState<KloutVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const q = input.trim();
    setLoading(true);
    setError(null);
    setPayload(null);
    setVerdict(null);

    try {
      const res = await fetch(`${API_BASE}/api/valuation/score`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, input: q }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Something went wrong. Please try again.");
      }

      const data: ScorePayload = await res.json();
      setPayload(data);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);

      // Fire the AI verdict separately so the score renders instantly.
      fetch(`${API_BASE}/api/valuation/verdict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, input: q }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((v) => { if (v && v.headline) setVerdict(v); })
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  const platformBtn = (p: ScorePlatform, label: string, icon: React.ReactNode, activeBg: string, activeColor: string, activeBorder: string) => (
    <button
      type="button"
      onClick={() => { setPlatform(p); setPayload(null); setVerdict(null); setError(null); }}
      style={{
        display: "flex", alignItems: "center", gap: 8,
        padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600,
        cursor: "pointer", transition: "all 0.15s",
        background: platform === p ? activeBg : "rgba(255,255,255,0.03)",
        color: platform === p ? activeColor : "rgba(255,255,255,0.35)",
        border: platform === p ? `1px solid ${activeBorder}` : "1px solid transparent",
      }}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <section id="valuation" className="py-16 px-4 sm:px-8" style={{ maxWidth: 1280, margin: "0 auto", position: "relative" }}>
      <div style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: 800, height: 500, borderRadius: "50%", background: "radial-gradient(ellipse, rgba(210,255,58,0.05) 0%, transparent 70%)", pointerEvents: "none" }} />

      <div style={{ position: "relative", zIndex: 1 }}>
        {/* Header */}
        <div style={{ textAlign: "center", marginBottom: 40 }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "4px 14px", borderRadius: 999, marginBottom: 20, background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime)", fontFamily: "var(--font-mono)", fontSize: 11, textTransform: "uppercase" as const, letterSpacing: "0.08em" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", animation: "dot-pulse 2s ease-in-out infinite", flexShrink: 0 }} />
            Free Klout Score
          </div>
          <h2 style={{ fontFamily: "var(--font-sans)", fontWeight: 500, fontSize: "clamp(28px, 3.5vw, 48px)", letterSpacing: "-0.035em", lineHeight: 1.05, margin: 0, color: "var(--ink-0)" }}>
            What&apos;s your{" "}
            <em style={{ fontFamily: "'Instrument Serif', 'Times New Roman', serif", fontStyle: "italic", fontWeight: 400, color: "var(--lime)" }}>
              Klout Score?
            </em>
          </h2>
          <p style={{ color: "var(--ink-2)", fontSize: 15, lineHeight: 1.55, margin: "16px auto 0", maxWidth: 560 }}>
            Paste your YouTube, X, or TikTok handle. We score you 0–1000 across six pillars —
            reach, resonance, momentum, consistency, earning power, and influence.
          </p>
        </div>

        {/* Input form */}
        <form onSubmit={handleSubmit} style={{ maxWidth: 680, margin: "0 auto" }}>
          <div className="panel" style={{ borderRadius: 14, padding: 12 }}>
            <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" as const }}>
              {platformBtn("youtube", "YouTube", (
                <svg width="16" height="12" viewBox="0 0 24 18" fill="currentColor"><path d="M23.5 2.8c-.3-1-1-1.8-2-2.1C19.6.2 12 .2 12 .2S4.4.2 2.5.7C1.5 1 .7 1.8.4 2.8 0 4.8 0 9 0 9s0 4.2.4 6.2c.3 1 1 1.8 2.1 2.1C4.4 17.8 12 17.8 12 17.8s7.6 0 9.5-.5c1-.3 1.7-1 2-2.1.5-2 .5-6.2.5-6.2s0-4.2-.5-6.2zM9.6 12.8V5.2L16 9l-6.4 3.8z" /></svg>
              ), "rgba(239,68,68,0.12)", "#f87171", "rgba(239,68,68,0.3)")}
              {platformBtn("x", "X / Twitter", <span style={{ fontSize: 15, fontWeight: 900 }}>𝕏</span>, "rgba(255,255,255,0.08)", "var(--ink-0)", "rgba(255,255,255,0.18)")}
              {platformBtn("tiktok", "TikTok", <span style={{ fontSize: 15 }}>♪</span>, "rgba(255,0,80,0.1)", "#ff4d7d", "rgba(255,0,80,0.28)")}
              {platformBtn("instagram", "Instagram", (
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>
              ), "rgba(225,48,108,0.12)", "#e1306c", "rgba(225,48,108,0.32)")}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={platform === "youtube" ? "Paste YouTube URL or @handle..." : platform === "tiktok" ? "Enter TikTok handle (e.g. @charlidamelio)..." : platform === "instagram" ? "Enter Instagram handle (e.g. @nikolaisavic)..." : "Enter X handle (e.g. @elonmusk)..."}
                style={{ flex: 1, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 8, padding: "12px 16px", fontSize: 13, color: "var(--ink-0)", outline: "none", transition: "border-color 0.15s", fontFamily: "var(--font-sans)" }}
                onFocus={(e) => { e.target.style.borderColor = "rgba(210,255,58,0.4)"; }}
                onBlur={(e) => { e.target.style.borderColor = "rgba(255,255,255,0.08)"; }}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                style={{ padding: "12px 22px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: loading || !input.trim() ? "not-allowed" : "pointer", opacity: loading || !input.trim() ? 0.45 : 1, background: loading ? "rgba(210,255,58,0.25)" : "var(--lime)", color: "#050507", border: "none", display: "flex", alignItems: "center", gap: 8, transition: "all 0.15s", whiteSpace: "nowrap" as const, boxShadow: loading || !input.trim() ? "none" : "0 0 20px rgba(210,255,58,0.25)" }}
              >
                {loading ? "Scoring..." : (<><span className="material-symbols-outlined" style={{ fontSize: 16 }}>bolt</span>Get my Score</>)}
              </button>
            </div>
          </div>
        </form>

        {/* Error */}
        {error && (
          <div style={{ maxWidth: 680, margin: "12px auto 0" }}>
            <div style={{ borderRadius: 8, background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.2)", padding: "10px 16px", fontSize: 13, color: "var(--down)" }}>{error}</div>
          </div>
        )}

        {/* Result */}
        <div ref={resultRef}>
          {loading && !payload && <ScoreLoader platform={platform} />}
          {payload && <KloutScoreCard payload={payload} verdict={verdict} />}
        </div>
      </div>
    </section>
  );
}
