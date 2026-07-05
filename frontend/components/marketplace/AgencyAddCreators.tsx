// AgencyAddCreators — the dashboard "Add creators" panel (AGENCY.md §5.5.3 / §F1.7).
// Single-add + CSV paste + shareable invite-link create/manage. Attestation is mandatory;
// the whole panel is gated to ACTIVE|VERIFIED agencies (disabled + hover note otherwise).
"use client";

import React from "react";
import Link from "next/link";
import { MPanel } from "@/components/marketplace/ui";
import {
  bulkInvite, BulkRow, BulkSummary,
  createInviteLink, listInviteLinks, revokeInviteLink, InviteLink,
} from "@/lib/agency";

const inp: React.CSSProperties = { background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "9px 12px", fontSize: 13, color: "var(--ink-0)", outline: "none" };
const ATTEST = "I confirm every creator on this list is on our roster and under contract with us.";

export default function AgencyAddCreators({ status, onChanged }: { status: string; onChanged?: () => void }) {
  const gated = status !== "ACTIVE" && status !== "VERIFIED";

  const [commissionPct, setCommissionPct] = React.useState("20");
  const [attested, setAttested] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [summary, setSummary] = React.useState<BulkSummary | null>(null);
  const [err, setErr] = React.useState("");

  // single add (email-only — the email IS the identity)
  const [email, setEmail] = React.useState("");

  // csv
  const [csv, setCsv] = React.useState("");

  // links
  const [links, setLinks] = React.useState<InviteLink[]>([]);
  const [linkMsg, setLinkMsg] = React.useState("");
  const reloadLinks = React.useCallback(() => { listInviteLinks().then((d) => setLinks(d.links)).catch(() => null); }, []);
  React.useEffect(() => { if (!gated) reloadLinks(); }, [gated, reloadLinks]);

  const bps = () => Math.round(parseFloat(commissionPct || "0") * 100);

  async function submitRows(rows: BulkRow[]) {
    setErr(""); setSummary(null);
    if (!attested) { setErr("Please confirm the roster attestation first."); return; }
    if (rows.length === 0) { setErr("No valid rows to submit."); return; }
    const b = bps();
    if (!(b >= 0 && b <= 10000)) { setErr("Commission must be 0–100%."); return; }
    setBusy(true);
    try {
      const res = await bulkInvite({ commissionBps: b, attestation: true, rows });
      setSummary(res.summary);
      onChanged?.();
    } catch (e: any) {
      setErr(e?.message || "Bulk add failed");
    } finally { setBusy(false); }
  }

  function parseCsv(text: string): BulkRow[] {
    return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const [em, dn] = line.split(",").map((s) => (s || "").trim());
      return { email: em, displayName: dn || undefined };
    }).filter((r) => r.email.includes("@"));
  }

  async function createLink() {
    setLinkMsg("");
    if (!attested) { setLinkMsg("Confirm the attestation first."); return; }
    const b = bps();
    if (!(b >= 0 && b <= 10000)) { setLinkMsg("Commission must be 0–100%."); return; }
    try {
      await createInviteLink({ mode: "OPEN", commissionBps: b, attestation: true });
      reloadLinks();
    } catch (e: any) { setLinkMsg(e?.message || "Could not create link"); }
  }

  if (gated) {
    return (
      <MPanel title="Add Creators">
        <div style={{ padding: 24, textAlign: "center", color: "var(--ink-3)", fontSize: 13, display: "grid", gap: 14, justifyItems: "center" }}>
          <div style={{ fontFamily: "var(--font-mono)" }}>Add a logo + bio to your agency profile to start inviting creators.</div>
          <Link href="/agency-onboarding" className="btn btn-primary" style={{ justifyContent: "center" }}>Complete your profile →</Link>
        </div>
      </MPanel>
    );
  }

  return (
    <MPanel title="Add Creators">
      <div style={{ padding: 20, display: "grid", gap: 18 }}>
        {/* commission + attestation (shared) */}
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <label style={{ fontSize: 12, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>Commission %</label>
          <input value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} style={{ ...inp, width: 80 }} type="number" min={0} max={100} step={0.5} />
        </div>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 12.5, color: "var(--ink-2)", lineHeight: 1.5, cursor: "pointer" }}>
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} style={{ marginTop: 2 }} />
          {ATTEST}
        </label>

        {/* single add */}
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Add one</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input placeholder="creator's email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ ...inp, flex: 1, minWidth: 200 }} />
            <button disabled={busy || !email.trim().includes("@")} onClick={() => submitRows([{ email: email.trim() }])}
              className="btn btn-primary" style={{ opacity: busy || !email.trim().includes("@") ? 0.5 : 1 }}>Invite</button>
          </div>
        </div>

        {/* csv */}
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Paste emails — one per line (optionally: email,Display Name)</div>
          <textarea value={csv} onChange={(e) => setCsv(e.target.value)} rows={4} placeholder={"mrbeast@example.com\nzach@example.com,Zach King"} style={{ ...inp, resize: "vertical", fontFamily: "var(--font-mono)" }} />
          <button disabled={busy || !csv.trim()} onClick={() => submitRows(parseCsv(csv))} className="btn btn-primary" style={{ width: "fit-content", opacity: busy || !csv.trim() ? 0.5 : 1 }}>
            Import {parseCsv(csv).length || ""} rows
          </button>
        </div>

        {err && <div style={{ fontSize: 12.5, color: "var(--down)" }}>{err}</div>}
        {summary && (
          <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, padding: "12px 16px", fontSize: 12.5, color: "var(--ink-1)", display: "grid", gap: 3, fontFamily: "var(--font-mono)" }}>
            <div>✓ {summary.invited.length} invited (on-platform)</div>
            <div>✉ {summary.emailed.length} emailed</div>
            <div>… {summary.pending.length} pending</div>
            {summary.skippedRepresented.length > 0 && <div>— {summary.skippedRepresented.length} skipped: {summary.skippedRepresented.join(", ")}</div>}
            {summary.invalidRows.length > 0 && <div style={{ color: "var(--down)" }}>✗ {summary.invalidRows.length} invalid: {summary.invalidRows.join(", ")}</div>}
          </div>
        )}

        {/* invite links */}
        <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--line-1)", paddingTop: 14 }}>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Shareable invite link (carries your offer)</div>
          <button onClick={createLink} className="btn" style={{ width: "fit-content" }}>+ Create {commissionPct}% link</button>
          {linkMsg && <div style={{ fontSize: 12, color: "var(--down)" }}>{linkMsg}</div>}
          {links.filter((l) => !l.revoked).map((l) => (
            <div key={l.id} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-2)" }}>
              <input readOnly value={l.url} onFocus={(e) => e.target.select()} style={{ ...inp, flex: 1, fontSize: 11 }} />
              <span>{(l.commissionBps / 100).toFixed(0)}% · {l.uses} used · {l.accepted} joined</span>
              <button onClick={() => revokeInviteLink(l.id).then(reloadLinks)} className="btn" style={{ color: "var(--down)" }}>Revoke</button>
            </div>
          ))}
        </div>
      </div>
    </MPanel>
  );
}
