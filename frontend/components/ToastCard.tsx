"use client";

// THE single toast card — the one look shared by EVERY in-app toast (trade confirms,
// top-holder, dividends, vesting via TradeSuccessEffect; price alerts + the notify()
// fan-out via PriceAlertToast). Both systems normalize to ToastCardData and render this,
// so the two can never drift into different designs again. Current Klout look:
// dark card + accent line + mono badge + optional link (client-side or external).
import React from "react";

export interface ToastCardData {
  id: string;
  badge: string;             // short mono label (e.g. "Buy", "Price alert", "Deal active")
  accent?: string;           // CSS color for the accent line/dot/link — defaults to lime
  heading?: string;
  body?: string;
  linkText?: string;
  linkHref?: string;         // external URL (e.g. Solscan) — opens in a new tab
  onLink?: () => void;       // OR a client-side handler (e.g. router.push) — takes priority
  onDismiss?: () => void;
}

export default function ToastCard({ d }: { d: ToastCardData }) {
  const accent = d.accent || "var(--lime)";
  const linkStyle: React.CSSProperties = {
    display: "inline-block", marginTop: 9, background: "none", border: "none", cursor: "pointer",
    padding: 0, fontSize: 12, fontWeight: 500, color: accent, fontFamily: "var(--font-mono)", textDecoration: "none",
  };
  return (
    <div style={{ pointerEvents: "auto", background: "var(--bg-1)", border: "1px solid var(--line-2)", borderRadius: "var(--radius-lg, 12px)", overflow: "hidden", boxShadow: "0 8px 32px rgba(0,0,0,0.5)", maxWidth: 360, width: "100%" }}>
      <div style={{ height: 2, background: `linear-gradient(90deg, ${accent}, transparent)` }} />
      <div style={{ padding: "11px 14px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: d.heading || d.body ? 7 : 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 10, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.1em", color: accent }}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: accent, flexShrink: 0 }} />
            {d.badge}
          </span>
          {d.onDismiss && (
            <button onClick={d.onDismiss} aria-label="Dismiss" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", lineHeight: 0, padding: 2 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          )}
        </div>
        {d.heading && <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-0)", lineHeight: 1.3 }}>{d.heading}</div>}
        {d.body && <div style={{ fontSize: 12, color: "var(--ink-2)", marginTop: 4, lineHeight: 1.5 }}>{d.body}</div>}
        {d.linkText && (d.onLink ? (
          <button onClick={d.onLink} style={linkStyle}>{d.linkText}</button>
        ) : d.linkHref ? (
          <a href={d.linkHref} target="_blank" rel="noopener noreferrer" style={linkStyle as React.CSSProperties}>{d.linkText}</a>
        ) : null)}
      </div>
    </div>
  );
}
