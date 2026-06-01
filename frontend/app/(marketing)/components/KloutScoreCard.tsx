"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  type ScorePayload,
  type KloutVerdict,
  type ScorePillar,
  formatUsd,
  formatNumber,
  platformLabel,
} from "../../../lib/kloutScore";

const RADAR_SHORT: Record<string, string> = {
  reach: "Reach",
  resonance: "Resonance",
  momentum: "Momentum",
  consistency: "Consistency",
  earning: "Earning",
  influence: "Influence",
};

// ── Animated circular score dial (0–1000) ───────────────────────────────────
function ScoreDial({ total, color, tierName }: { total: number; color: string; tierName: string }) {
  const [shown, setShown] = useState(0);
  const size = 200;
  const stroke = 14;
  const r = (size - stroke) / 2 - 6;
  const circ = 2 * Math.PI * r;
  const progress = Math.max(0, Math.min(1, total / 1000));

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const dur = 1200;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      setShown(Math.round(total * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [total]);

  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <defs>
          <filter id="dialGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - progress)}
          filter="url(#dialGlow)"
          style={{ transition: "stroke-dashoffset 1.2s cubic-bezier(0.22,1,0.36,1)" }}
        />
      </svg>
      <div
        style={{
          position: "absolute", inset: 0, display: "flex", flexDirection: "column",
          alignItems: "center", justifyContent: "center", gap: 2,
        }}
      >
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 46, fontWeight: 800, lineHeight: 1, color: "var(--ink-0)", fontVariantNumeric: "tabular-nums" }}>
          {shown}
        </span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-3)" }}>/ 1000</span>
        <span style={{ marginTop: 6, fontSize: 12, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.12em", color }}>
          {tierName}
        </span>
      </div>
    </div>
  );
}

// ── Hexagon radar of the six pillars ─────────────────────────────────────────
function ScoreRadar({ pillars }: { pillars: ScorePillar[] }) {
  const size = 230;
  const c = size / 2;
  const maxR = 78;
  const n = pillars.length;
  const angle = (i: number) => (-90 + (360 / n) * i) * (Math.PI / 180);
  const pt = (i: number, frac: number) => [c + maxR * frac * Math.cos(angle(i)), c + maxR * frac * Math.sin(angle(i))];

  const ring = (frac: number) =>
    pillars.map((_, i) => pt(i, frac).join(",")).join(" ");
  const dataPoly = pillars.map((p, i) => pt(i, Math.max(0.04, p.value / 100)).join(",")).join(" ");

  return (
    <svg width={size} height={size} style={{ flexShrink: 0 }}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
      ))}
      {pillars.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />;
      })}
      <polygon points={dataPoly} fill="rgba(210,255,58,0.18)" stroke="var(--lime)" strokeWidth={2} strokeLinejoin="round" />
      {pillars.map((p, i) => {
        const [dx, dy] = pt(i, Math.max(0.04, p.value / 100));
        return <circle key={p.key} cx={dx} cy={dy} r={2.5} fill="var(--lime)" />;
      })}
      {pillars.map((p, i) => {
        const [x, y] = pt(i, 1.16);
        const cos = Math.cos(angle(i));
        const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
        return (
          <text
            key={`l-${p.key}`}
            x={x}
            y={y}
            textAnchor={anchor}
            dominantBaseline="middle"
            style={{ fontFamily: "var(--font-mono)", fontSize: 9.5, fill: "var(--ink-2)", textTransform: "uppercase", letterSpacing: "0.04em" }}
          >
            {RADAR_SHORT[p.key] ?? p.label}
          </text>
        );
      })}
    </svg>
  );
}

function PillarBar({ p }: { p: ScorePillar }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--ink-1)" }}>{p.label}</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-0)", fontVariantNumeric: "tabular-nums" }}>{p.value}<span style={{ color: "var(--ink-3)" }}>/100</span></span>
      </div>
      <div style={{ height: 5, borderRadius: 3, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${p.value}%`, background: "var(--lime)", borderRadius: 3, transition: "width 1s cubic-bezier(0.22,1,0.36,1)" }} />
      </div>
      <span style={{ fontSize: 10.5, color: "var(--ink-3)", lineHeight: 1.4 }}>{p.blurb}</span>
    </div>
  );
}

export default function KloutScoreCard({
  payload,
  verdict,
}: {
  payload: ScorePayload;
  verdict?: KloutVerdict | null;
}) {
  const { metrics: m, valuation: v, score } = payload;
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  function shareUrl(): string {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return `${origin}/score/${m.platform}/${encodeURIComponent(m.handle)}`;
  }

  function shareOnX() {
    const text = `My Klout Score is ${score.total} — ${score.tier.name} tier 🎯\n\nWhat's yours?`;
    const url = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl())}`;
    window.open(url, "_blank");
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  }

  const verified = score.confidence === "verified";

  return (
    <div ref={ref} style={{ maxWidth: 820, margin: "28px auto 0" }}>
      <div className="panel" style={{ borderRadius: 18, overflow: "hidden", border: "1px solid rgba(210,255,58,0.18)", boxShadow: "0 0 60px rgba(210,255,58,0.06)", position: "relative" }}>
        <div style={{ position: "absolute", top: -70, left: -70, width: 220, height: 220, borderRadius: "50%", background: "radial-gradient(circle, rgba(210,255,58,0.08) 0%, transparent 70%)", pointerEvents: "none" }} />

        <div className="p-5 sm:p-8" style={{ position: "relative", zIndex: 1 }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 24, flexWrap: "wrap" }}>
            <div style={{ width: 60, height: 60, borderRadius: "50%", padding: 3, flexShrink: 0, background: "linear-gradient(135deg, rgba(210,255,58,0.5), var(--lime))" }}>
              <div style={{ width: "100%", height: "100%", borderRadius: "50%", background: "var(--bg-1)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                {m.avatarUrl ? (
                  <Image src={m.avatarUrl} alt={m.displayName} width={60} height={60} style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} unoptimized />
                ) : (
                  <span style={{ fontSize: 22, fontWeight: 900, color: "var(--lime)" }}>{m.displayName[0]?.toUpperCase() ?? "?"}</span>
                )}
              </div>
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3 style={{ fontSize: 20, fontWeight: 700, color: "var(--ink-0)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.displayName}</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 3 }}>
                <span style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>@{m.handle}</span>
                <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", fontWeight: 700, textTransform: "uppercase", padding: "2px 7px", borderRadius: 3, background: "rgba(255,255,255,0.06)", color: "var(--ink-2)", border: "1px solid rgba(255,255,255,0.1)" }}>{platformLabel(m.platform)}</span>
              </div>
            </div>
            {/* Confidence badge */}
            <div title={verified ? "Verified from connected account data." : "Estimate from public data. Connect your account for a Verified Score."} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 11px", borderRadius: 999, fontFamily: "var(--font-mono)", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", background: verified ? "rgba(61,220,151,0.1)" : "rgba(255,159,28,0.1)", border: `1px solid ${verified ? "rgba(61,220,151,0.3)" : "rgba(255,159,28,0.3)"}`, color: verified ? "var(--up)" : "#ff9f1c" }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: verified ? "var(--up)" : "#ff9f1c" }} />
              {verified ? "Verified" : "Public estimate"}
            </div>
          </div>

          {/* Dial + Radar */}
          <div style={{ display: "flex", gap: 24, alignItems: "center", justifyContent: "center", flexWrap: "wrap", marginBottom: 8 }}>
            <ScoreDial total={score.total} color={score.tier.color} tierName={score.tier.name} />
            <ScoreRadar pillars={score.pillars} />
          </div>

          {score.tier.next && (
            <p style={{ textAlign: "center", fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 20 }}>
              {score.tier.next.min - score.total} pts to {score.tier.next.name}
            </p>
          )}

          {/* AI verdict */}
          <div style={{ borderRadius: 12, padding: "16px 18px", marginBottom: 22, background: "rgba(210,255,58,0.05)", border: "1px solid rgba(210,255,58,0.18)", minHeight: 64 }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--lime)", marginBottom: 8 }}>Analyst Verdict</div>
            {verdict ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <p style={{ fontSize: 14, fontWeight: 600, color: "var(--ink-0)", margin: 0, lineHeight: 1.45 }}>{verdict.headline}</p>
                <p style={{ fontSize: 12.5, color: "var(--ink-1)", margin: 0 }}>💪 {verdict.strength}</p>
                <p style={{ fontSize: 12.5, color: "var(--ink-1)", margin: 0 }}>📈 {verdict.levelUp}</p>
              </div>
            ) : (
              <p style={{ fontSize: 13, color: "var(--ink-2)", margin: 0, fontStyle: "italic" }}>The analyst is reviewing your numbers…</p>
            )}
          </div>

          {/* Pillars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-7 gap-y-4" style={{ marginBottom: 22 }}>
            {score.pillars.map((p) => <PillarBar key={p.key} p={p} />)}
          </div>

          {/* Stats incl. valuation */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" style={{ marginBottom: 22 }}>
            {[
              { label: m.platform === "youtube" ? "Subscribers" : "Followers", value: formatNumber(m.subscribers), color: "var(--ink-0)" },
              { label: "Engagement", value: `${(m.engagementRate * 100).toFixed(1)}%`, color: "var(--up)" },
              { label: "Est. Creator Value", value: formatUsd(v.totalValuationUsd), color: "var(--lime)" },
              { label: "Est. Monthly Rev", value: formatUsd(v.estimatedMonthlyRevenueUsd), color: "var(--ink-0)" },
            ].map((s) => (
              <div key={s.label} style={{ borderRadius: 8, padding: "11px 13px", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                <p style={{ fontSize: 9.5, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 4 }}>{s.label}</p>
                <p style={{ fontSize: 16, fontWeight: 700, fontFamily: "var(--font-mono)", color: s.color, fontVariantNumeric: "tabular-nums" }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* CTAs */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button onClick={shareOnX} style={{ flex: "1 1 140px", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "var(--ink-0)" }}>
              <span style={{ fontWeight: 900, fontSize: 15 }}>𝕏</span> Share Score
            </button>
            <button onClick={copyLink} style={{ flex: "1 1 140px", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 18px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>{copied ? "check" : "link"}</span>
              {copied ? "Copied" : "Copy Link"}
            </button>
            <a href="/creator-onboarding/step-1" style={{ flex: "1 1 140px", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "12px 18px", borderRadius: 8, fontSize: 13, fontWeight: 700, textDecoration: "none", background: "var(--lime)", color: "#050507", boxShadow: "0 0 20px rgba(210,255,58,0.2)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>rocket_launch</span> List on Klout
            </a>
          </div>

          <p style={{ fontSize: 10, color: "var(--ink-4)", textAlign: "center", marginTop: 16, fontFamily: "var(--font-mono)" }}>
            {verified ? "Verified from connected account data." : "Based on public data. Connect your account for a Verified Score."}
          </p>
        </div>
      </div>
    </div>
  );
}
