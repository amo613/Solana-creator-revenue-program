"use client";

// Contact a creator who is NOT on the platform yet (§22.2). Resolves their public
// e-mail (cache → static → headless), sends a Resend invite if found, and ALWAYS
// offers brand-self-send deep links (zero ToS risk) + the claim link.
import React from "react";
import { inviteDiscoveryCreator, toRawUsdc } from "@/lib/marketplace";

export function DiscoveryContactModal({ platform, handle, displayName, onClose }: { platform: string; handle: string; displayName: string | null; onClose: () => void }) {
  const [offer, setOffer] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [res, setRes] = React.useState<Awaited<ReturnType<typeof inviteDiscoveryCreator>> | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await inviteDiscoveryCreator(platform, handle, {
        offerUsdc: offer ? toRawUsdc(offer) : undefined,
        message: message.trim() || undefined,
      });
      setRes(r);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: "var(--radius-lg)", padding: 22, width: "100%", maxWidth: 460 }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 3 }}>Contact {displayName ?? `@${handle}`}</div>
        <div style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 16 }}>Not on Klout yet — we find their public business e-mail and send the invite.</div>

        {!res ? (
          <>
            <label style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Offer (USDC, optional)</label>
            <input value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="e.g. 500" inputMode="decimal"
              style={{ width: "100%", margin: "5px 0 14px", padding: "9px 11px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 7, color: "var(--ink-1)", fontSize: 13 }} />
            <label style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Message (optional)</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="What's it about?"
              style={{ width: "100%", margin: "5px 0 16px", padding: "9px 11px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 7, color: "var(--ink-1)", fontSize: 13, resize: "vertical" }} />
            {err && <div style={{ fontSize: 12, color: "var(--down)", marginBottom: 10 }}>{err}</div>}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={onClose} className="btn" style={{ padding: "9px 14px", fontSize: 13 }}>Cancel</button>
              <button onClick={send} disabled={busy} className="btn btn-primary" style={{ padding: "9px 16px", fontSize: 13 }}>{busy ? "Finding e-mail…" : "Invite"}</button>
            </div>
          </>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {res.emailed ? (
              <div style={{ fontSize: 13, color: "var(--up)" }}>✓ E-mail sent to <strong>{res.email}</strong> ({res.emailSource}).</div>
            ) : res.email ? (
              <div style={{ fontSize: 13, color: "var(--warn)" }}>E-mail found ({res.email}), sending failed — reach out yourself:</div>
            ) : (
              <div style={{ fontSize: 13, color: "var(--ink-2)" }}>No public e-mail found — reach {`@${handle}`} yourself (zero risk):</div>
            )}
            <div style={{ display: "grid", gap: 7 }}>
              <a href={res.selfSend.x} target="_blank" rel="noreferrer" className="btn" style={{ padding: "9px 12px", fontSize: 12.5, textAlign: "center" }}>Open in X &amp; send</a>
              {res.selfSend.mailto && <a href={res.selfSend.mailto} className="btn" style={{ padding: "9px 12px", fontSize: 12.5, textAlign: "center" }}>Open e-mail draft</a>}
              <button onClick={() => navigator.clipboard?.writeText(res.selfSend.copy)} className="btn" style={{ padding: "9px 12px", fontSize: 12.5 }}>Copy message + claim link</button>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--ink-4)", fontFamily: "var(--font-mono)", wordBreak: "break-all" }}>{res.claimUrl}</div>
            <button onClick={onClose} className="btn btn-primary" style={{ padding: "9px 14px", fontSize: 13 }}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}
