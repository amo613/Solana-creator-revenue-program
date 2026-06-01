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
  potential: "Potential",
};

// ── Animated circular score dial (0–1000) ───────────────────────────────────
function ScoreDial({ total, color, tierName }: { total: number; color: string; tierName: string }) {
  const [shown, setShown] = useState(0);
  const size = 156;
  const stroke = 11;
  const r = (size - stroke) / 2 - 5;
  const circ = 2 * Math.PI * r;
  const progress = Math.max(0, Math.min(1, total / 1000));

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const dur = 1200;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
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
            <feGaussianBlur stdDeviation="3.5" result="b" />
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
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1 }}>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 36, fontWeight: 800, lineHeight: 1, color: "var(--ink-0)", fontVariantNumeric: "tabular-nums" }}>{shown}</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--ink-3)" }}>/ 1000</span>
        <span style={{ marginTop: 4, fontSize: 11, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.12em", color }}>{tierName}</span>
      </div>
    </div>
  );
}

// ── Hexagon/heptagon radar — wider than tall so the 7 labels never clip ──────
function ScoreRadar({ pillars }: { pillars: ScorePillar[] }) {
  const w = 250;
  const h = 180;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = 56;
  const n = pillars.length;
  const angle = (i: number) => (-90 + (360 / n) * i) * (Math.PI / 180);
  const pt = (i: number, frac: number) => [cx + maxR * frac * Math.cos(angle(i)), cy + maxR * frac * Math.sin(angle(i))];

  const ring = (frac: number) => pillars.map((_, i) => pt(i, frac).join(",")).join(" ");
  const dataPoly = pillars.map((p, i) => pt(i, Math.max(0.04, p.value / 100)).join(",")).join(" ");

  return (
    <svg width={w} height={h} style={{ flexShrink: 0 }}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <polygon key={f} points={ring(f)} fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth={1} />
      ))}
      {pillars.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth={1} />;
      })}
      <polygon points={dataPoly} fill="rgba(210,255,58,0.18)" stroke="var(--lime)" strokeWidth={2} strokeLinejoin="round" />
      {pillars.map((p, i) => {
        const [dx, dy] = pt(i, Math.max(0.04, p.value / 100));
        return <circle key={p.key} cx={dx} cy={dy} r={2} fill="var(--lime)" />;
      })}
      {pillars.map((p, i) => {
        const [x, y] = pt(i, 1.24);
        const cos = Math.cos(angle(i));
        const anchor = cos > 0.3 ? "start" : cos < -0.3 ? "end" : "middle";
        return (
          <text key={`l-${p.key}`} x={x} y={y} textAnchor={anchor} dominantBaseline="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 8, fill: "var(--ink-2)", textTransform: "uppercase", letterSpacing: "0.03em" }}>
            {RADAR_SHORT[p.key] ?? p.label}
          </text>
        );
      })}
    </svg>
  );
}

function PillarBar({ p }: { p: ScorePillar }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <span style={{ fontSize: 11.5, fontWeight: 600, color: "var(--ink-1)" }}>{p.label}</span>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--ink-0)", fontVariantNumeric: "tabular-nums" }}>{p.value}<span style={{ color: "var(--ink-3)" }}>/100</span></span>
      </div>
      <div style={{ height: 4, borderRadius: 2, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${p.value}%`, background: "var(--lime)", borderRadius: 2, transition: "width 1s cubic-bezier(0.22,1,0.36,1)" }} />
      </div>
      <span style={{ fontSize: 9.5, color: "var(--ink-3)", lineHeight: 1.35 }}>{p.blurb}</span>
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
    <div ref={ref} style={{ maxWidth: 820, margin: "20px auto 0" }}>
      <div className="panel" style={{ borderRadius: 16, overflow: "hidden", border: "1px solid rgba(210,255,58,0.18)", boxShadow: "0 0 60px rgba(210,255,58,0.06)", position: "relative" }}>
        <div style={{ position: "absolute", top: -70, left: -70, width: 220, height: 220, borderRadius: "50%", background: "radial-gradient(circle, rgba(210,255,58,0.08) 0%, transparent 70%)", pointerEvents: "none" }} />

        <div className="p-4 sm:p-5" style={{ position: "relative", zIndex: 1 }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12, flexWrap: "wrap" }}>
            <div style={{ width: 44, height: 44, borderRadius: "50%", padding: 2.5, flexShrink: 0, background: "linear-gradient(135deg, rgba(210,255,58,0.5), var(--lime))" }}>
              <div style={{ width: "100%", height: "100%", borderRadius: "50%", background: "var(--bg-1)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
                {m.avatarUrl ? (
                  <Image src={m.avatarUrl} alt={m.displayName} width={44} height={44} style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} unoptimized />
                ) : (
                  <span style={{ fontSize: 18, fontWeight: 900, color: "var(--lime)" }}>{m.displayName[0]?.toUpperCase() ?? "?"}</span>
                )}
              </div>
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3 style={{ fontSize: 17, fontWeight: 700, color: "var(--ink-0)", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.displayName}</h3>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>@{m.handle}</span>
                <span style={{ fontSize: 9.5, fontFamily: "var(--font-mono)", fontWeight: 700, textTransform: "uppercase", padding: "2px 6px", borderRadius: 3, background: "rgba(255,255,255,0.06)", color: "var(--ink-2)", border: "1px solid rgba(255,255,255,0.1)" }}>{platformLabel(m.platform)}</span>
                {payload.category && (
                  <span style={{ fontSize: 9.5, fontFamily: "var(--font-mono)", fontWeight: 700, textTransform: "uppercase", padding: "2px 6px", borderRadius: 3, background: `${payload.category.color}1a`, color: payload.category.color, border: `1px solid ${payload.category.color}40` }}>{payload.category.label}</span>
                )}
              </div>
            </div>
            <div title={verified ? "Verified from connected account data." : "Estimate from public data. Connect your account for a Verified Score."} style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 9px", borderRadius: 999, fontFamily: "var(--font-mono)", fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", background: verified ? "rgba(61,220,151,0.1)" : "rgba(255,159,28,0.1)", border: `1px solid ${verified ? "rgba(61,220,151,0.3)" : "rgba(255,159,28,0.3)"}`, color: verified ? "var(--up)" : "#ff9f1c" }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: verified ? "var(--up)" : "#ff9f1c" }} />
              {verified ? "Verified" : "Public estimate"}
            </div>
          </div>

          {/* Dial + Radar */}
          <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "center", flexWrap: "wrap", marginBottom: 2 }}>
            <ScoreDial total={score.total} color={score.tier.color} tierName={score.tier.name} />
            <ScoreRadar pillars={score.pillars} />
          </div>

          {score.tier.next && (
            <p style={{ textAlign: "center", fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 12 }}>
              {score.tier.next.min - score.total} pts to {score.tier.next.name}
            </p>
          )}

          {/* AI verdict */}
          <div style={{ borderRadius: 10, padding: "11px 14px", marginBottom: 12, background: "rgba(210,255,58,0.05)", border: "1px solid rgba(210,255,58,0.18)" }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 9, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--lime)", marginBottom: 6 }}>Analyst Verdict</div>
            {verdict ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <p style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-0)", margin: 0, lineHeight: 1.4 }}>{verdict.headline}</p>
                <p style={{ fontSize: 11.5, color: "var(--ink-1)", margin: 0, lineHeight: 1.4 }}>💪 {verdict.strength}</p>
                <p style={{ fontSize: 11.5, color: "var(--ink-1)", margin: 0, lineHeight: 1.4 }}>📈 {verdict.levelUp}</p>
              </div>
            ) : (
              <p style={{ fontSize: 12, color: "var(--ink-2)", margin: 0, fontStyle: "italic" }}>The analyst is reviewing your numbers…</p>
            )}
          </div>

          {/* Pillars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2" style={{ marginBottom: 12 }}>
            {score.pillars.map((p) => <PillarBar key={p.key} p={p} />)}
          </div>

          {/* Stats incl. valuation */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" style={{ marginBottom: 12 }}>
            {[
              { label: m.platform === "youtube" ? "Subscribers" : "Followers", value: formatNumber(m.subscribers), color: "var(--ink-0)" },
              { label: "Engagement", value: `${(m.engagementRate * 100).toFixed(1)}%`, color: "var(--up)" },
              { label: "Est. Creator Value", value: formatUsd(v.totalValuationUsd), color: "var(--lime)" },
              { label: "Est. Monthly Rev", value: formatUsd(v.estimatedMonthlyRevenueUsd), color: "var(--ink-0)" },
            ].map((s) => (
              <div key={s.label} style={{ borderRadius: 8, padding: "8px 11px", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                <p style={{ fontSize: 9, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 3 }}>{s.label}</p>
                <p style={{ fontSize: 15, fontWeight: 700, fontFamily: "var(--font-mono)", color: s.color, fontVariantNumeric: "tabular-nums" }}>{s.value}</p>
              </div>
            ))}
          </div>

          {/* CTAs */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={shareOnX} style={{ flex: "1 1 130px", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "9px 16px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", color: "var(--ink-0)" }}>
              <span style={{ fontWeight: 900, fontSize: 14 }}>𝕏</span> Share Score
            </button>
            <button onClick={copyLink} style={{ flex: "1 1 130px", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "9px 16px", borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>{copied ? "check" : "link"}</span>
              {copied ? "Copied" : "Copy Link"}
            </button>
            <a href="/creator-onboarding/step-1" style={{ flex: "1 1 130px", display: "flex", alignItems: "center", justifyContent: "center", gap: 7, padding: "9px 16px", borderRadius: 8, fontSize: 12.5, fontWeight: 700, textDecoration: "none", background: "var(--lime)", color: "#050507", boxShadow: "0 0 20px rgba(210,255,58,0.2)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 15 }}>rocket_launch</span> List on Klout
            </a>
          </div>

          <p style={{ fontSize: 9.5, color: "var(--ink-4)", textAlign: "center", marginTop: 8, fontFamily: "var(--font-mono)" }}>
            {verified ? "Verified from connected account data." : "Based on public data. Connect your account for a Verified Score."}
          </p>
        </div>
      </div>
    </div>
  );
}
