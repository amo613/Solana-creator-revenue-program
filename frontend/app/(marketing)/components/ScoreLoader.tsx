"use client";

import { useEffect, useState } from "react";

// Recreates the css-loaders.com zig-zag fill bar, recolored to --lime, with a
// staged status line so a ~10–30s wait (Apify is the slow path) feels intentional.

const STAGES = [
  "Fetching the account…",
  "Reading engagement signals…",
  "Estimating cashflow…",
  "Computing your six pillars…",
  "Consulting the analyst…",
];

export default function ScoreLoader({ platform }: { platform?: string }) {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    // Advance one stage at a time; stop at the final stage (no idle timer left running).
    if (stage >= STAGES.length - 1) return;
    // TikTok (Apify) is slower → step a touch slower so we don't outrun reality.
    const stepMs = platform === "tiktok" ? 5000 : 3200;
    const t = setTimeout(() => setStage((s) => s + 1), stepMs);
    return () => clearTimeout(t);
  }, [stage, platform]);

  return (
    <div
      style={{
        maxWidth: 680,
        margin: "28px auto 0",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 18,
        padding: "32px 16px",
      }}
    >
      <style>{`
        .klout-loader {
          --s: 46px;
          height: calc(var(--s) * 0.9);
          width: calc(var(--s) * 5);
          --v1: transparent, #000 0.5deg 108deg, #0000 109deg;
          --v2: transparent, #000 0.5deg 36deg, #0000 37deg;
          -webkit-mask:
            conic-gradient(from 54deg  at calc(var(--s)*0.68) calc(var(--s)*0.57), var(--v1)),
            conic-gradient(from 90deg  at calc(var(--s)*0.02) calc(var(--s)*0.35), var(--v2)),
            conic-gradient(from 126deg at calc(var(--s)*0.5)  calc(var(--s)*0.7),  var(--v1)),
            conic-gradient(from 162deg at calc(var(--s)*0.5)  0,                   var(--v2));
          -webkit-mask-size: var(--s) var(--s);
          -webkit-mask-composite: xor, destination-over;
                  mask-composite: exclude, add;
          -webkit-mask-repeat: repeat-x;
                  mask-repeat: repeat-x;
          background: linear-gradient(#d2ff3a 0 0) left / 0% 100% #1a1e25 no-repeat;
          animation: klout-l20 1.8s infinite linear;
        }
        @keyframes klout-l20 {
          90%, 100% { background-size: 100% 100%; }
        }
      `}</style>

      {/* Decorative — the live region below carries the announced status. */}
      <div className="klout-loader" aria-hidden="true" />

      <div
        role="status"
        aria-live="polite"
        aria-label="Klout Score progress"
        style={{
          fontFamily: "var(--font-mono)",
          fontSize: 12,
          letterSpacing: "0.04em",
          color: "var(--ink-2)",
          minHeight: 18,
          textAlign: "center",
          transition: "opacity 0.2s",
        }}
      >
        {STAGES[stage]}
      </div>
    </div>
  );
}
