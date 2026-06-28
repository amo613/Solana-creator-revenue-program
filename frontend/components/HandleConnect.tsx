"use client";

// Shared 2-step handle connect (TikTok / Instagram) used by onboarding step-2 AND
// Settings. Step 1: enter handle → "Connect" issues a one-time bio code (no scrape).
// Step 2: creator pastes the code into their bio → "Verify" scrapes ONCE, confirms
// the code is in the bio (ownership), and imports the stats. onConnected fires on success.
import React, { useState, useEffect, useRef } from "react";
import * as api from "@/lib/api";

export default function HandleConnect({ creatorId, platform, accentColor, onConnected, outerStyle }: {
  creatorId: string;
  platform: "tiktok" | "instagram";
  accentColor: string;
  onConnected: (r: { subscribers: number; engagementRate: number }) => void;
  outerStyle?: React.CSSProperties;
}) {
  const outer: React.CSSProperties = outerStyle ?? { padding: "0 16px 14px" };
  const [handle, setHandle] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const platformLabel = platform === "tiktok" ? "TikTok" : "Instagram";
  // Hold the post-verify timer so we can cancel it on unmount (avoid calling onConnected
  // — which sets parent state / navigates — after this component is gone).
  const doneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (doneTimer.current) clearTimeout(doneTimer.current); }, []);

  async function requestCode() {
    if (!handle.trim() || busy) return;
    setBusy(true); setError("");
    try { setCode((await api.requestHandleCode(creatorId, platform, handle.trim())).code); }
    catch (e: any) { setError(e.message || "Could not start verification."); }
    finally { setBusy(false); }
  }

  async function verify() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const r = await api.connectHandle(creatorId, platform, handle.trim());
      // show the "you can remove the code now" confirmation briefly, then flip the card.
      setDone(true);
      doneTimer.current = setTimeout(() => onConnected({ subscribers: r.subscribers, engagementRate: r.engagementRate }), 1800);
    } catch (e: any) { setError(e.message || "Verification failed."); setBusy(false); }
  }

  const inputStyle: React.CSSProperties = { flex: 1, background: "var(--bg-3)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "9px 12px", fontSize: 13, color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-mono)" };
  const primaryBtn = (disabled: boolean): React.CSSProperties => ({ flexShrink: 0, padding: "9px 16px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, background: `${accentColor}18`, border: `1px solid ${accentColor}30`, color: accentColor });

  if (done) {
    return (
      <div style={outer}>
        <div style={{ background: "rgba(61,220,151,0.06)", border: "1px solid rgba(61,220,151,0.25)", borderRadius: 8, padding: "12px 14px", fontSize: 12, color: "var(--up)", lineHeight: 1.5 }}>
          ✓ Verified! You can remove the code from your {platformLabel} bio now.
        </div>
      </div>
    );
  }

  if (!code) {
    return (
      <div style={outer}>
        <div style={{ display: "flex", gap: 8 }}>
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder={`@${platform}_handle`} disabled={busy}
            onKeyDown={(e) => { if (e.key === "Enter") requestCode(); }} style={inputStyle} />
          <button onClick={requestCode} disabled={busy || !handle.trim()} style={primaryBtn(busy || !handle.trim())}>
            {busy ? "…" : "Connect"}
          </button>
        </div>
        {error && <p style={{ fontSize: 11, color: "var(--down)", margin: "8px 0 0" }}>{error}</p>}
      </div>
    );
  }

  return (
    <div style={outer}>
      <div style={{ background: "var(--bg-3)", border: `1px solid ${accentColor}30`, borderRadius: 8, padding: "12px 14px" }}>
        <p style={{ fontSize: 12, color: "var(--ink-2)", margin: "0 0 10px", lineHeight: 1.5 }}>
          Add this code to your <strong style={{ color: "var(--ink-1)" }}>{platformLabel}</strong> bio for a minute, then hit Verify — we’ll confirm it’s really your account. You can remove it right after.
        </p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
          <code style={{ fontSize: 15, fontWeight: 800, fontFamily: "var(--font-mono)", color: accentColor, letterSpacing: "0.04em" }}>{code}</code>
          <button onClick={() => navigator.clipboard?.writeText(code).catch(() => {})}
            style={{ background: "none", border: "1px solid var(--line-2)", borderRadius: 6, padding: "4px 10px", fontSize: 11, color: "var(--ink-2)", cursor: "pointer", fontFamily: "var(--font-mono)" }}>Copy</button>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={verify} disabled={busy} style={{ ...primaryBtn(busy), flex: 1, textAlign: "center" }}>
            {busy ? "Verifying…" : "Verify"}
          </button>
          <button onClick={() => { setCode(null); setError(""); }} disabled={busy}
            style={{ flexShrink: 0, padding: "9px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: busy ? "not-allowed" : "pointer", background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-3)" }}>
            Change handle
          </button>
        </div>
        {error && <p style={{ fontSize: 11, color: "var(--down)", margin: "8px 0 0" }}>{error}</p>}
      </div>
    </div>
  );
}
