// CoopButton — reusable "Request cooperation" button + inline composer (AGENCY.md §13.6).
// Drop it on a creator/brand/agency profile with the target wallet; opens a small composer
// and POSTs a cooperation request. Self-contained (no global modal infra needed).
"use client";

import React from "react";
import { sendCooperationRequest } from "@/lib/agency";

export default function CoopButton({ toWallet, campaignId, label = "Request cooperation" }: { toWallet: string; campaignId?: string; label?: string }) {
  const [open, setOpen] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [err, setErr] = React.useState("");

  async function send() {
    if (!message.trim()) { setErr("Write a short message first."); return; }
    setBusy(true); setErr("");
    try {
      await sendCooperationRequest({ toWallet, message: message.trim(), campaignId });
      setDone(true); setOpen(false); setMessage("");
    } catch (e: any) {
      setErr(e?.message || "Could not send request");
    } finally { setBusy(false); }
  }

  if (done) return <span style={{ fontSize: 12, color: "var(--up)", fontFamily: "var(--font-mono)" }}>✓ Request sent</span>;

  if (!open) {
    return <button onClick={() => setOpen(true)} className="btn" style={{ fontSize: 13 }}>{label}</button>;
  }

  return (
    <div style={{ display: "grid", gap: 8, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, padding: 14, maxWidth: 360 }}>
      <textarea value={message} onChange={(e) => { setMessage(e.target.value); setErr(""); }} rows={3} placeholder="Tell them what you have in mind…"
        style={{ width: "100%", background: "var(--bg-1)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "9px 12px", fontSize: 13, color: "var(--ink-0)", outline: "none", resize: "vertical" }} />
      {err && <div style={{ fontSize: 12, color: "var(--down)" }}>{err}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button disabled={busy} onClick={send} className="btn btn-primary" style={{ opacity: busy ? 0.5 : 1 }}>{busy ? "Sending…" : "Send request"}</button>
        <button disabled={busy} onClick={() => { setOpen(false); setErr(""); }} className="btn">Cancel</button>
      </div>
    </div>
  );
}
