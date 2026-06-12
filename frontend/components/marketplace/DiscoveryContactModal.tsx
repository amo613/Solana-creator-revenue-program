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
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 3 }}>Kontaktiere {displayName ?? `@${handle}`}</div>
        <div style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 16 }}>Noch nicht auf Klout — wir finden die öffentliche Geschäfts-Mail und laden ein.</div>

        {!res ? (
          <>
            <label style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Angebot (USDC, optional)</label>
            <input value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="z.B. 500" inputMode="decimal"
              style={{ width: "100%", margin: "5px 0 14px", padding: "9px 11px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 7, color: "var(--ink-1)", fontSize: 13 }} />
            <label style={{ fontSize: 11, color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Nachricht (optional)</label>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} placeholder="Worum geht's?"
              style={{ width: "100%", margin: "5px 0 16px", padding: "9px 11px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 7, color: "var(--ink-1)", fontSize: 13, resize: "vertical" }} />
            {err && <div style={{ fontSize: 12, color: "var(--down)", marginBottom: 10 }}>{err}</div>}
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button onClick={onClose} className="btn" style={{ padding: "9px 14px", fontSize: 13 }}>Abbrechen</button>
              <button onClick={send} disabled={busy} className="btn btn-primary" style={{ padding: "9px 16px", fontSize: 13 }}>{busy ? "Suche Mail…" : "Einladen"}</button>
            </div>
          </>
        ) : (
          <div style={{ display: "grid", gap: 12 }}>
            {res.emailed ? (
              <div style={{ fontSize: 13, color: "var(--up)" }}>✓ E-Mail an <strong>{res.email}</strong> gesendet ({res.emailSource}).</div>
            ) : res.email ? (
              <div style={{ fontSize: 13, color: "var(--warn)" }}>Mail gefunden ({res.email}), Versand fehlgeschlagen — sende selbst:</div>
            ) : (
              <div style={{ fontSize: 13, color: "var(--ink-2)" }}>Keine öffentliche Mail gefunden — erreiche {`@${handle}`} selbst (null Risiko):</div>
            )}
            <div style={{ display: "grid", gap: 7 }}>
              <a href={res.selfSend.x} target="_blank" rel="noreferrer" className="btn" style={{ padding: "9px 12px", fontSize: 12.5, textAlign: "center" }}>In X öffnen & senden</a>
              {res.selfSend.mailto && <a href={res.selfSend.mailto} className="btn" style={{ padding: "9px 12px", fontSize: 12.5, textAlign: "center" }}>E-Mail-Entwurf öffnen</a>}
              <button onClick={() => navigator.clipboard?.writeText(res.selfSend.copy)} className="btn" style={{ padding: "9px 12px", fontSize: 12.5 }}>Nachricht + Claim-Link kopieren</button>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--ink-4)", fontFamily: "var(--font-mono)", wordBreak: "break-all" }}>{res.claimUrl}</div>
            <button onClick={onClose} className="btn btn-primary" style={{ padding: "9px 14px", fontSize: 13 }}>Fertig</button>
          </div>
        )}
      </div>
    </div>
  );
}
