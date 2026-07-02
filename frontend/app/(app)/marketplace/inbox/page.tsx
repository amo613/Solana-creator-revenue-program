// frontend/app/(app)/marketplace/inbox/page.tsx
// Cooperation inbox (AGENCY.md §C0/§13.6) — one flat list of cooperation requests
// (incoming + outgoing), each stamped with `direction`. Recipients accept/decline.
"use client";

import React from "react";
import { getMyCooperations, respondToCooperation, CooperationRequest } from "@/lib/agency";
import { MPanel, MStatus } from "@/components/marketplace/ui";

const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;

export default function CooperationInbox() {
  const [rows, setRows] = React.useState<CooperationRequest[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const reload = React.useCallback(() => { getMyCooperations().then(setRows).catch(() => setRows([])); }, []);
  React.useEffect(reload, [reload]);

  async function respond(id: string, accept: boolean) {
    setBusy(id);
    try { await respondToCooperation(id, accept); reload(); } finally { setBusy(null); }
  }

  return (
    <div style={{ maxWidth: 880, margin: "32px auto 60px", padding: "0 24px" }}>
      <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 12 }}>
        / Cooperation Inbox
      </div>
      <MPanel title="Requests">
        {rows === null ? (
          <div style={{ padding: 40, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 36, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>
            No cooperation requests yet.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
            {rows.map((r) => (
              <div key={r.id} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
                <span style={{ fontSize: 9, fontWeight: 800, fontFamily: "var(--font-mono)", padding: "2px 7px", borderRadius: 5, textTransform: "uppercase", letterSpacing: "0.08em",
                  color: r.direction === "incoming" ? "var(--lime)" : "var(--ink-3)", border: `1px solid ${r.direction === "incoming" ? "rgba(210,255,58,0.3)" : "var(--line-2)"}` }}>
                  {r.direction === "incoming" ? "IN" : "OUT"}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, color: "var(--ink-0)" }}>{r.message}</div>
                  <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 4 }}>
                    {r.direction === "incoming" ? `from ${r.fromType.toLowerCase()} ${short(r.fromWallet)}` : `to ${r.toType.toLowerCase()} ${short(r.toWallet)}`}
                  </div>
                </div>
                {r.direction === "incoming" && r.status === "PENDING" ? (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button disabled={busy === r.id} onClick={() => respond(r.id, true)} className="btn btn-primary" style={{ opacity: busy === r.id ? 0.5 : 1 }}>Accept</button>
                    <button disabled={busy === r.id} onClick={() => respond(r.id, false)} className="btn" style={{ opacity: busy === r.id ? 0.5 : 1 }}>Decline</button>
                  </div>
                ) : (
                  <MStatus status={r.status} size="sm" />
                )}
              </div>
            ))}
          </div>
        )}
      </MPanel>
    </div>
  );
}
