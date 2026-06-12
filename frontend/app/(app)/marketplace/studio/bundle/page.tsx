"use client";

// Multi-creator bundle wizard (§22.1): one brief → N creators, budget split per
// creator, funded in ONE wallet signature. Each leg is an independent 1:1 deal.
import React from "react";
import { useRouter } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { createMktBundle, bundleFundInit, bundleFundConfirm, signAndSendInstructions, toRawUsdc, fmtUsdc } from "@/lib/marketplace";

type Leg = { handle: string; budget: string; milestoneTitle: string };

export default function BundlePage() {
  const router = useRouter();
  const { connection } = useConnection();
  const wallet = useWallet();
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [legs, setLegs] = React.useState<Leg[]>([{ handle: "", budget: "", milestoneTitle: "Deliverable" }, { handle: "", budget: "", milestoneTitle: "Deliverable" }]);
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const setLeg = (i: number, patch: Partial<Leg>) => setLegs((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const addLeg = () => setLegs((l) => (l.length < 4 ? [...l, { handle: "", budget: "", milestoneTitle: "Deliverable" }] : l));
  const removeLeg = (i: number) => setLegs((l) => (l.length > 2 ? l.filter((_, j) => j !== i) : l));
  const total = legs.reduce((acc, l) => acc + (Number(l.budget) || 0), 0);

  const launch = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const created = await createMktBundle({
        title: title.trim(), description: description.trim(),
        legs: legs.map((l) => ({ handle: l.handle.trim().replace(/^@/, ""), milestones: [{ title: l.milestoneTitle || "Deliverable", amountUsdc: toRawUsdc(l.budget) }] })),
      });
      setMsg(`Bundle erstellt (${created.legs.length} Creator) — signiere die Finanzierung…`);
      const init = await bundleFundInit(created.briefGroupId);
      const sig = await signAndSendInstructions(wallet, connection, init.instructions);
      const conf = await bundleFundConfirm(created.briefGroupId, sig);
      setMsg(`✓ ${conf.confirmed}/${conf.total} Kampagnen gefundet & Einladungen verschickt.`);
      setTimeout(() => router.push("/marketplace/studio"), 1800);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const valid = title.trim() && description.trim() && legs.every((l) => l.handle.trim() && Number(l.budget) > 0) && legs.length >= 2;

  return (
    <div style={{ maxWidth: 720, margin: "40px auto", padding: "0 24px" }}>
      <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Multi-Creator Deal</div>
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 6px" }}>Ein Brief, mehrere Creator</h1>
      <p style={{ fontSize: 13.5, color: "var(--ink-3)", margin: "0 0 24px", lineHeight: 1.6 }}>
        Budget pro Creator aufteilen — jeder bekommt einen eigenen 1:1-Deal mit eigenem Escrow.
        Du finanzierst alle mit <strong>einer Signatur</strong>. Ein No-Show blockiert die anderen nicht.
      </p>

      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kampagnen-Titel"
        style={{ width: "100%", marginBottom: 10, padding: "11px 13px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 8, color: "var(--ink-1)", fontSize: 14 }} />
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="Brief / Beschreibung (gilt für alle Creator)"
        style={{ width: "100%", marginBottom: 20, padding: "11px 13px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 8, color: "var(--ink-1)", fontSize: 14, resize: "vertical" }} />

      <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
        {legs.map((l, i) => (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", background: "var(--bg-1)", border: "1px solid var(--line-2)", borderRadius: 8, padding: 10 }}>
            <span style={{ fontSize: 11, color: "var(--ink-4)", fontFamily: "var(--font-mono)", width: 18 }}>{i + 1}</span>
            <input value={l.handle} onChange={(e) => setLeg(i, { handle: e.target.value })} placeholder="@handle"
              style={{ flex: 2, padding: "8px 10px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 6, color: "var(--ink-1)", fontSize: 13 }} />
            <input value={l.budget} onChange={(e) => setLeg(i, { budget: e.target.value })} placeholder="USDC" inputMode="decimal"
              style={{ flex: 1, padding: "8px 10px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 6, color: "var(--ink-1)", fontSize: 13 }} />
            {legs.length > 2 && <button onClick={() => removeLeg(i)} className="btn" style={{ padding: "7px 10px", fontSize: 12 }}>✕</button>}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 22 }}>
        <button onClick={addLeg} disabled={legs.length >= 4} className="btn" style={{ padding: "8px 13px", fontSize: 13 }}>+ Creator (max 4)</button>
        <div style={{ fontSize: 13, color: "var(--ink-2)" }}>Gesamt-Pool: <strong style={{ color: "var(--ink-0)" }}>{fmtUsdc(toRawUsdc(String(total || 0)))} USDC</strong> + 5% Fee</div>
      </div>

      {msg && <div style={{ fontSize: 13, color: "var(--up)", marginBottom: 12 }}>{msg}</div>}
      {err && <div style={{ fontSize: 13, color: "var(--down)", marginBottom: 12 }}>{err}</div>}
      <button onClick={launch} disabled={!valid || busy} className="btn btn-primary" style={{ width: "100%", padding: "13px", fontSize: 15, opacity: !valid || busy ? 0.5 : 1 }}>
        {busy ? "Läuft…" : `${legs.length} Creator mit einer Signatur finanzieren`}
      </button>
    </div>
  );
}
