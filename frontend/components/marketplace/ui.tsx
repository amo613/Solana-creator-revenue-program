"use client";

// Shared marketplace UI — ported 1:1 from the approved prototype
// (Klout-Market-10_06-version/market-ui.jsx), wired to real data shapes.

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { MktBrand, MktCampaign, MktVerdict } from "@/lib/marketplace";
import { fmtUsdc } from "@/lib/marketplace";

// ── icons (inline, stroke = currentColor) ────────────────────────────────────

const I = (p: React.SVGProps<SVGSVGElement>) => ({
  width: 12, height: 12, viewBox: "0 0 24 24", fill: "none",
  stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, ...p,
});
export const Icon = {
  check: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><path d="M20 6 9 17l-5-5" /></svg>),
  plus: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><path d="M12 5v14M5 12h14" /></svg>),
  ext: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ width: 10, height: 10, ...p })}><path d="M7 17 17 7M9 7h8v8" /></svg>),
  search: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>),
  lock: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><rect x="4" y="11" width="16" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>),
  gavel: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><path d="m14 13 7 7M9 8l6 6M5 12l6-6M3 21h7" /></svg>),
  handshake: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><path d="m11 17 2 2a2 2 0 1 0 3-3l-5-5 2-2 5 5a2 2 0 1 0 3-3l-7-7-9 9 6 6Z" /><path d="m3 13 4 4" /></svg>),
  wallet: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h2" /></svg>),
  chev: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ width: 10, height: 10, ...p })}><path d="m6 9 6 6 6-6" /></svg>),
  arrow: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><path d="M5 12h14m-6-6 6 6-6 6" /></svg>),
  gift: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><rect x="3" y="8" width="18" height="4" /><path d="M12 8v13M5 12v9h14v-9M7.5 8a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" /></svg>),
  yt: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ fill: "currentColor", stroke: "none", ...p })}><path d="M23 7.5a4 4 0 0 0-2.8-2.8C18.2 4 12 4 12 4s-6.2 0-8.2.7A4 4 0 0 0 1 7.5 41 41 0 0 0 .5 12 41 41 0 0 0 1 16.5a4 4 0 0 0 2.8 2.8c2 .7 8.2.7 8.2.7s6.2 0 8.2-.7a4 4 0 0 0 2.8-2.8A41 41 0 0 0 23.5 12 41 41 0 0 0 23 7.5ZM9.8 15.3V8.7L15.7 12l-5.9 3.3Z" /></svg>),
  x: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ fill: "currentColor", stroke: "none", ...p })}><path d="M18.9 2H22l-7.6 8.7L23.3 22h-7l-5.5-7.1L4.5 22H1.4l8.1-9.3L1 2h7.2l5 6.5L18.9 2Zm-1.2 18h1.9L6.1 3.9H4L17.7 20Z" /></svg>),
  tt: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ fill: "currentColor", stroke: "none", ...p })}><path d="M19.6 6.7a5 5 0 0 1-3.8-4.2V2h-3.4v13.6a2.9 2.9 0 1 1-2.9-2.9c.3 0 .6 0 .9.1V9.4a6.3 6.3 0 1 0 5.4 6.2V8.9a8.3 8.3 0 0 0 4.4 1.3V6.8l-.6-.1Z" /></svg>),
  ig: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I(p)}><rect x="2.5" y="2.5" width="19" height="19" rx="5" /><circle cx="12" cy="12" r="4.5" /><circle cx="17.8" cy="6.2" r="1.1" fill="currentColor" stroke="none" /></svg>),
  tg: (p: React.SVGProps<SVGSVGElement> = {}) => (<svg {...I({ fill: "currentColor", stroke: "none", ...p })}><path d="M21.9 3.4 1.9 11.1c-1.1.4-1 1.1-.2 1.4l5 1.6 1.9 5.9c.2.6.4.9 1 .9.5 0 .7-.2 1.1-.6l2.6-2.5 5 3.7c.9.5 1.6.2 1.8-.9l3.3-15.5c.3-1.3-.5-1.9-1.5-1.7Z" /></svg>),
};

// ── primitives ───────────────────────────────────────────────────────────────

export function Avatar({ label, url, color = "#888", size = 36, style = {} }: { label: string; url?: string | null; color?: string; size?: number; style?: React.CSSProperties }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42, ...(url ? {} : { background: `linear-gradient(135deg, ${color}33, ${color}14)`, borderColor: `${color}55` }), ...style }}>
      {url ? <img src={url} alt={label} style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 999 }} /> : (label || "?")[0].toUpperCase()}
    </span>
  );
}

const brandColor = (name: string) => {
  const palette = ["#d2ff3a", "#3ddc97", "#6aa0ff", "#c084fc", "#f472b6", "#fb923c", "#38bdf8", "#f9a8d4"];
  let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
};

export function BrandLogo({ brand, size = 40, radius }: { brand?: Pick<MktBrand, "name" | "logoUrl"> | null; size?: number; radius?: number }) {
  if (!brand) return null;
  const color = brandColor(brand.name);
  return (
    <div style={{
      width: size, height: size, borderRadius: radius ?? Math.round(size * 0.26),
      display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      fontWeight: 700, fontSize: size * 0.46, letterSpacing: "-0.04em", overflow: "hidden",
      background: `linear-gradient(135deg, ${color}26, ${color}12)`,
      border: `1px solid ${color}40`, color,
    }}>
      {brand.logoUrl
        ? <img src={brand.logoUrl} alt={brand.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        : brand.name[0]?.toUpperCase()}
    </div>
  );
}

export const MODE_ACCENT: Record<string, { col: string; soft: string; bd: string }> = {
  DEAL: { col: "#b79bf7", soft: "rgba(167,139,250,0.12)", bd: "rgba(167,139,250,0.34)" },
  QUEST: { col: "#3dd6ec", soft: "rgba(34,211,238,0.12)", bd: "rgba(34,211,238,0.34)" },
};

export function ModeBadge({ mode, size = "md" }: { mode: string; size?: "sm" | "md" }) {
  const a = MODE_ACCENT[mode] ?? MODE_ACCENT.DEAL;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5, padding: size === "sm" ? "2px 7px" : "3px 9px",
      borderRadius: 4, fontSize: size === "sm" ? 9 : 10, fontFamily: "var(--font-mono)", fontWeight: 600,
      textTransform: "uppercase", letterSpacing: "0.1em", background: a.soft, border: `1px solid ${a.bd}`, color: a.col,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: mode === "DEAL" ? 1 : 999, background: "currentColor" }} />
      {mode === "DEAL" ? "Deal" : "Quest"}
    </span>
  );
}

export function EscrowChip({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5, padding: size === "sm" ? "2px 7px" : "3px 9px",
      borderRadius: 4, fontSize: size === "sm" ? 9 : 10, fontFamily: "var(--font-mono)", fontWeight: 500,
      textTransform: "uppercase", letterSpacing: "0.06em",
      background: "var(--up-soft)", border: "1px solid rgba(61,220,151,0.3)", color: "var(--up)",
    }}><Icon.lock /> Escrow-funded</span>
  );
}

export const STATUS_META: Record<string, { label: string; col: string; bg: string; bd: string }> = {
  DRAFT:      { label: "Draft",      col: "var(--ink-3)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  FUNDED:     { label: "Open",       col: "var(--lime)", bg: "var(--lime-soft)", bd: "rgba(210,255,58,0.25)" },
  ACTIVE:     { label: "Active",     col: "var(--up)", bg: "var(--up-soft)", bd: "rgba(61,220,151,0.3)" },
  COMPLETING: { label: "Completing", col: "var(--warn)", bg: "rgba(255,181,71,0.1)", bd: "rgba(255,181,71,0.3)" },
  SETTLED:    { label: "Settled",    col: "var(--ink-2)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  DISPUTED:   { label: "Disputed",   col: "var(--down)", bg: "var(--down-soft)", bd: "rgba(255,90,106,0.3)" },
  REFUNDED:   { label: "Refunded",   col: "var(--ink-2)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  PENDING:    { label: "Pending",    col: "var(--ink-3)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  SUBMITTED:  { label: "Submitted",  col: "var(--info)", bg: "rgba(106,160,255,0.1)", bd: "rgba(106,160,255,0.3)" },
  VERIFYING:  { label: "Verifying",  col: "var(--warn)", bg: "rgba(255,181,71,0.1)", bd: "rgba(255,181,71,0.3)" },
  TRACKING:   { label: "Tracking",   col: "var(--info)", bg: "rgba(106,160,255,0.1)", bd: "rgba(106,160,255,0.3)" },
  APPROVED_PENDING_RELEASE: { label: "Release hold", col: "var(--info)", bg: "rgba(106,160,255,0.1)", bd: "rgba(106,160,255,0.3)" },
  APPROVED:   { label: "Released",   col: "var(--up)", bg: "var(--up-soft)", bd: "rgba(61,220,151,0.3)" },
  REJECTED:   { label: "Rejected",   col: "var(--down)", bg: "var(--down-soft)", bd: "rgba(255,90,106,0.3)" },
  ACCEPTED:   { label: "Accepted",   col: "var(--up)", bg: "var(--up-soft)", bd: "rgba(61,220,151,0.3)" },
  INVITED:    { label: "Invited",    col: "var(--info)", bg: "rgba(106,160,255,0.1)", bd: "rgba(106,160,255,0.3)" },
  EXPIRED:    { label: "Expired",    col: "var(--ink-3)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  DECLINED:   { label: "Declined",   col: "var(--ink-3)", bg: "var(--bg-2)", bd: "var(--line-2)" },
  PASSED:     { label: "Passed",     col: "var(--up)", bg: "var(--up-soft)", bd: "rgba(61,220,151,0.3)" },
  FAILED:     { label: "Failed",     col: "var(--down)", bg: "var(--down-soft)", bd: "rgba(255,90,106,0.3)" },
  OPEN:       { label: "Open",       col: "var(--warn)", bg: "rgba(255,181,71,0.1)", bd: "rgba(255,181,71,0.3)" },
  RESOLVED:   { label: "Resolved",   col: "var(--up)", bg: "var(--up-soft)", bd: "rgba(61,220,151,0.3)" },
};

export function MStatus({ status, size = "md" }: { status: string; size?: "sm" | "md" }) {
  const m = STATUS_META[status] ?? STATUS_META.PENDING;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 5, padding: size === "sm" ? "2px 7px" : "3px 9px",
      borderRadius: 4, fontSize: size === "sm" ? 9 : 10, fontFamily: "var(--font-mono)", fontWeight: 500,
      textTransform: "uppercase", letterSpacing: "0.08em", background: m.bg, border: `1px solid ${m.bd}`, color: m.col,
      whiteSpace: "nowrap",
    }}>
      <span style={{ width: 5, height: 5, borderRadius: 999, background: m.col }} />
      {m.label}
    </span>
  );
}

const PLATFORM_ICON: Record<string, { C: (p?: any) => JSX.Element; color: string }> = {
  YOUTUBE: { C: Icon.yt, color: "#ff5a6a" },
  X: { C: Icon.x, color: "#d4d8df" },
  TIKTOK: { C: Icon.tt, color: "#e5e7eb" },
  INSTAGRAM: { C: Icon.ig, color: "#e879a6" },
  TELEGRAM: { C: Icon.tg, color: "#5aa9e6" },
};

export function Platforms({ list = [], size = 11 }: { list?: string[]; size?: number }) {
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
      {list.map((k) => {
        const e = PLATFORM_ICON[k];
        return e ? <span key={k} style={{ color: e.color, display: "inline-flex" }}><e.C width={size} height={size} /></span> : null;
      })}
    </span>
  );
}

export function Segmented<T extends string>({ options, value, onChange, size = "md" }: {
  options: (T | { v: T; label: string })[]; value: T; onChange: (v: T) => void; size?: "sm" | "md";
}) {
  return (
    <div style={{ display: "inline-flex", gap: 2, padding: 3, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
      {options.map((o) => {
        const v = typeof o === "string" ? o : o.v;
        const label = typeof o === "string" ? o : o.label;
        const on = v === value;
        return (
          <button key={v} onClick={() => onChange(v)} style={{
            padding: size === "sm" ? "5px 10px" : "7px 14px", borderRadius: 6, border: "none", cursor: "pointer",
            fontFamily: "var(--font-sans)", fontSize: 12.5, fontWeight: 500,
            background: on ? "var(--bg-4)" : "transparent", color: on ? "var(--ink-0)" : "var(--ink-2)",
            transition: "all .15s", whiteSpace: "nowrap",
          }}>{label}</button>
        );
      })}
    </div>
  );
}

export function Bar({ pct, color = "var(--lime)", h = 6 }: { pct: number; color?: string; h?: number }) {
  return (
    <div style={{ height: h, borderRadius: h / 2, background: "var(--bg-2)", border: "1px solid var(--line-1)", overflow: "hidden" }}>
      <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: "100%", background: color, borderRadius: h / 2, transition: "width .4s" }} />
    </div>
  );
}

export function MPanel({ title, accent = "var(--lime)", right, children, style = {} }: {
  title: string; accent?: string; right?: React.ReactNode; children: React.ReactNode; style?: React.CSSProperties;
}) {
  return (
    <div className="panel" style={{ overflow: "hidden", ...style }}>
      <div style={{ padding: "13px 18px", borderBottom: "1px solid var(--line-1)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>
          <span style={{ color: "var(--ink-4)", marginRight: 6 }}>/</span>
          <span style={{ color: accent }}>{title}</span>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

export function Addr({ value, label, kind = "tx" }: { value: string | null | undefined; label?: string; kind?: "tx" | "address" }) {
  if (!value) return null;
  const short = value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
  return (
    <a href={`https://solscan.io/${kind}/${value}?cluster=devnet`} target="_blank" rel="noreferrer"
      style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer", fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--ink-2)", textDecoration: "none" }}
      onMouseEnter={(e) => (e.currentTarget.style.color = "var(--lime)")}
      onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-2)")}>
      {label && <span style={{ color: "var(--ink-4)" }}>{label}</span>}
      {short}<Icon.ext />
    </a>
  );
}

// ── verification widgets ─────────────────────────────────────────────────────

export function ConfRing({ value, size = 52 }: { value: number; size?: number }) {
  const r = (size - 8) / 2, c = 2 * Math.PI * r;
  const col = value >= 0.8 ? "var(--up)" : "var(--warn)";
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--bg-3)" strokeWidth="4" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - value)} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span className="mono" style={{ fontSize: 13, fontWeight: 600, color: col, lineHeight: 1 }}>{Math.round(value * 100)}</span>
      </div>
    </div>
  );
}

export function VerdictView({ verdict, compact = false }: { verdict: MktVerdict | null; compact?: boolean }) {
  if (!verdict) return null;
  return (
    <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8, padding: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{
          display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: 4,
          fontSize: 11, fontFamily: "var(--font-mono)", fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em",
          background: verdict.pass ? "var(--up-soft)" : "var(--down-soft)",
          border: `1px solid ${verdict.pass ? "rgba(61,220,151,0.3)" : "rgba(255,90,106,0.3)"}`,
          color: verdict.pass ? "var(--up)" : "var(--down)",
        }}>{verdict.pass ? <><Icon.check /> Verified</> : "✕ Check failed"}</span>
        <span style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>· {verdict.source} · deterministic</span>
      </div>
      <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 7, lineHeight: 1.5 }}>{verdict.reason}</div>

      {/* V2 — non-binding vision opinion: tiny green check + green text if content matches,
          else a yellow horizontal-line circle (⊖) + yellow "might not be" text. Opinion only. */}
      {verdict.visionOpinion?.checked && (
        verdict.visionOpinion.match ? (
          <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 6 }}>
            <span style={{ color: "var(--up)", fontSize: 10, display: "inline-flex" }}><Icon.check /></span>
            <span style={{ fontSize: 10.5, color: "var(--up)" }}>Looks like a match.</span>
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 6 }}>
            <span style={{
              width: 12, height: 12, borderRadius: "50%", border: "1.5px solid var(--warn)", flexShrink: 0,
              display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 9, color: "var(--warn)", lineHeight: 1,
            }}>–</span>
            <span style={{ fontSize: 10.5, color: "var(--warn)" }}>Might not be what you wanted.</span>
          </div>
        )
      )}

      {/* x402 C′ — on-chain verification anchor link (explorer) */}
      {verdict.verifyTx && (
        <a href={`https://explorer.solana.com/tx/${verdict.verifyTx}?cluster=devnet`} target="_blank" rel="noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 7, fontSize: 10, color: "var(--info)", fontFamily: "var(--font-mono)", textDecoration: "none" }}>
          ⛓ Verified on-chain: {verdict.verifyTx.slice(0, 8)}…{verdict.verifyTx.slice(-6)}
        </a>
      )}

      {!compact && verdict.predicates?.length > 0 && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line-1)", display: "grid", gap: 7 }}>
          {verdict.predicates.map((p, i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12 }}>
              <span style={{
                width: 16, height: 16, borderRadius: 4, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center",
                background: p.pass ? "var(--up-soft)" : "var(--down-soft)", color: p.pass ? "var(--up)" : "var(--down)",
              }}>{p.pass ? <Icon.check /> : "✕"}</span>
              <span style={{ color: "var(--ink-1)", flex: 1 }}>{p.label}</span>
              <span style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{p.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ReleaseHold({ amountUsdc, releaseEligibleAt, brandSide = false, brandName = "the brand", onDispute }: {
  amountUsdc: string; releaseEligibleAt: string | null; brandSide?: boolean; brandName?: string;
  onDispute?: (reason: string) => Promise<void> | void;
}) {
  const [stage, setStage] = React.useState<"hold" | "form" | "disputed">("hold");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const msLeft = releaseEligibleAt ? Math.max(0, new Date(releaseEligibleAt).getTime() - Date.now()) : 0;
  const hoursLeft = Math.ceil(msLeft / 3600_000);
  const totalH = Number(process.env.NEXT_PUBLIC_HOLD_HOURS || 48);
  const pct = Math.max(0, Math.min(100, ((totalH - hoursLeft) / totalH) * 100));

  if (stage === "disputed") {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", background: "var(--down-soft)", border: "1px solid rgba(255,90,106,0.3)", borderRadius: 8, fontSize: 12.5, color: "var(--down)" }}>
        <Icon.gavel /> Release frozen — dispute opened. Admin reviews within the 7-day SLA.
      </div>
    );
  }
  return (
    <div style={{ padding: "12px 14px", background: "rgba(106,160,255,0.06)", border: "1px solid rgba(106,160,255,0.25)", borderRadius: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, color: "var(--info)", fontWeight: 500 }}>
          <span className="live-dot" style={{ width: 7, height: 7, borderRadius: 999, background: "var(--info)", flexShrink: 0 }} />
          Approved — {fmtUsdc(amountUsdc)} auto-releases in <span className="mono">{hoursLeft}h</span> (challenge window)
        </div>
        {brandSide && onDispute && (
          <button onClick={() => setStage("form")} className="btn btn-ghost" style={{ padding: "6px 11px", fontSize: 12, borderColor: "rgba(255,90,106,0.3)", color: "var(--down)" }}>
            <Icon.gavel /> Open dispute
          </button>
        )}
      </div>
      <div style={{ marginTop: 9 }}><Bar pct={pct} color="var(--info)" h={4} /></div>
      <div style={{ marginTop: 7, fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
        {brandSide ? "No action needed — the escrow releases automatically. Disputing freezes the release." : `Auto-releases unless ${brandName} opens a dispute within the window.`}
      </div>
      {stage === "form" && (
        <div style={{ display: "grid", gap: 9, marginTop: 11, paddingTop: 11, borderTop: "1px solid rgba(106,160,255,0.2)" }}>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Why are you challenging this release…"
            style={{ width: "100%", background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "8px 10px", color: "var(--ink-0)", fontSize: 12.5, outline: "none", resize: "vertical" }} />
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <button onClick={() => setStage("hold")} className="btn btn-ghost" style={{ padding: "6px 11px", fontSize: 12 }}>Cancel</button>
            <button disabled={busy || !reason.trim()} onClick={async () => { setBusy(true); try { await onDispute?.(reason.trim()); setStage("disputed"); } finally { setBusy(false); } }}
              className="btn btn-primary" style={{ padding: "6px 11px", fontSize: 12 }}>Submit dispute</button>
          </div>
        </div>
      )}
    </div>
  );
}

// deterministic model: there is no admin-review state outside disputes

// ── campaign card ────────────────────────────────────────────────────────────

// only task types the engine actually offers (platformCapabilities.PLATFORM_TASKS) —
// RETWEET/QUOTE/REPLY/TELEGRAM_POST were never createable (no verifier), so no labels.
export const TASK_LABELS: Record<string, string> = {
  FOLLOW: "Follow account",
  POST_HASHTAG: "Post with hashtag", POST_CASHTAG: "Post with cashtag", POST_MENTION: "Post with mention",
  POST_IMAGE: "Create post with image", POST_LINK: "Post with link", POST_VIDEO: "Create video",
  TELEGRAM_JOIN: "Join Telegram",
  LINK_CLICKS: "Drive link clicks",
};

export function CampaignCard({ c }: { c: MktCampaign }) {
  const color = brandColor(c.brand?.name ?? "K");
  return (
    <Link href={`/marketplace/campaigns/${c.id}`} style={{ textDecoration: "none" }}>
      <div style={{
        cursor: "pointer", background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: "var(--radius-lg)",
        overflow: "hidden", transition: "border-color .15s, transform .15s", display: "flex", flexDirection: "column", height: "100%",
      }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--line-3)"; e.currentTarget.style.transform = "translateY(-2px)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--line-1)"; e.currentTarget.style.transform = "none"; }}>
        <div style={{ height: 2, background: `linear-gradient(90deg, ${color}, transparent)` }} />
        <div style={{ padding: 16, flex: 1, display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
            <div style={{ display: "flex", gap: 11, alignItems: "center", minWidth: 0 }}>
              <BrandLogo brand={c.brand} size={38} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink-0)" }}>{c.brand?.name}</div>
                <div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{c.brand?.category ?? c.category}</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexShrink: 0, flexDirection: "column", alignItems: "flex-end" }}>
              <ModeBadge mode={c.mode} size="sm" />
              {c.escrowCampaignPda && <EscrowChip size="sm" />}
            </div>
          </div>
          <div style={{ fontSize: 15, fontWeight: 500, color: "var(--ink-0)", marginTop: 14, lineHeight: 1.3, letterSpacing: "-0.01em" }}>{c.title}</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 7, lineHeight: 1.5, flex: 1, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.description}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
            <Platforms list={c.platforms} />
            {c.platforms.length > 0 && <span style={{ color: "var(--ink-4)" }}>·</span>}
            {c.mode === "QUEST" ? <span>{c.winnerCount} winners</span> : <span>{c.milestonesDef?.length ?? 0} milestones</span>}
            {c.category && <><span style={{ color: "var(--ink-4)" }}>·</span><span>{c.category}</span></>}
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line-1)" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{c.mode === "QUEST" ? "Prize Pool" : "Budget"}</div>
              <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, color: "var(--ink-0)", letterSpacing: "-0.02em", whiteSpace: "nowrap", lineHeight: 1.15 }}>
                {fmtUsdc(c.budgetUsdc)} <span style={{ fontSize: 11, color: "var(--ink-3)" }}>USDC</span>
              </div>
              {c.mode === "QUEST" && c.winnerCount ? (
                <div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>
                  {fmtUsdc(String(Math.floor(Number(c.budgetUsdc) / c.winnerCount)))} / winner
                </div>
              ) : null}
            </div>
            <MStatus status={c.status} size="sm" />
          </div>
        </div>
      </div>
    </Link>
  );
}

// ── marketplace sub-nav ──────────────────────────────────────────────────────

export function MarketNav() {
  const pathname = usePathname() ?? "";
  const items = [
    { href: "/marketplace", label: "Discover", exact: true },
    { href: "/marketplace/studio", label: "Studio" },
    { href: "/marketplace/my-deals", label: "My Deals" },
    { href: "/marketplace/brands", label: "Brands" },
    { href: "/marketplace/hire", label: "Creators" },
    { href: "/marketplace/leaderboard", label: "Leaderboard" },
  ];
  return (
    <nav style={{ position: "sticky", top: 0, zIndex: 50, background: "rgba(7,8,10,0.88)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--line-1)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 2, padding: "10px 28px", maxWidth: 1280, margin: "0 auto", overflowX: "auto" }}>
        <span style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginRight: 14, whiteSpace: "nowrap" }}>/ Marketplace</span>
        {items.map((it) => {
          const active = it.exact ? pathname === it.href : pathname.startsWith(it.href);
          return (
            <Link key={it.href} href={it.href} style={{
              padding: "7px 11px", fontSize: 13, fontWeight: 500, whiteSpace: "nowrap", textDecoration: "none",
              color: active ? "var(--ink-0)" : "var(--ink-2)", background: active ? "var(--bg-2)" : "transparent", borderRadius: 6,
            }}>{it.label}</Link>
          );
        })}
      </div>
    </nav>
  );
}
