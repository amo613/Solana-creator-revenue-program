"use client";

// Marketplace dispute queue inside the EXISTING admin panel (locked decision:
// one admin panel for both markets). Styled to match the admin's tailwind look.
// Resolve = splitBps of the disputed milestone to the creator (10000 = full
// release, 0 = full refund) → on-chain resolve_dispute via the backend.

import React from "react";
import { getAdminDisputes, resolveDispute, fmtUsdc } from "@/lib/marketplace";

type Row = {
  id: string; status: string; reason: string; openedBy: string; openedAt: string; slaAt: string | null;
  campaignId: string | null; campaignTitle: string | null; brand: string | null;
  creator: { handle: string; displayName: string } | null;
  milestoneIndex: number | null; amountUsdc: string | null;
  verdict: { pass?: boolean; source?: string; reason?: string } | null;
};

export default function AdminDisputes() {
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string>>({});

  const reload = React.useCallback(() => {
    getAdminDisputes().then(setRows as any).catch(() => setRows([]));
  }, []);
  React.useEffect(reload, [reload]);

  const resolve = async (id: string, splitBps: number) => {
    setBusy(id);
    try {
      const res = await resolveDispute(id, splitBps);
      setMsg((m) => ({ ...m, [id]: res.resolveTx ? `Resolved on-chain · ${res.resolveTx.slice(0, 12)}…` : "Resolved" }));
      reload();
    } catch (e: any) {
      setMsg((m) => ({ ...m, [id]: e.message }));
    } finally { setBusy(null); }
  };

  if (rows === null) return null;

  return (
    <section className="mt-10">
      <div className="flex items-center gap-3 mb-4">
        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Marketplace Disputes</span>
        <span className="text-[11px] font-mono text-white/30">{rows.length} open · 7-day SLA</span>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-6 text-center text-sm text-white/40">
          No open disputes.
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((d) => (
            <div key={d.id} className="rounded-xl border border-amber-400/20 bg-white/[0.02] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white">
                    {d.brand ?? "Brand"} <span className="text-white/30">vs</span> {d.creator?.displayName ?? "Creator"}
                    {d.milestoneIndex != null && <span className="text-white/40"> · Milestone {d.milestoneIndex + 1}</span>}
                  </div>
                  <div className="mt-1 text-xs text-white/50">{d.campaignTitle}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-widest text-white/40">In escrow</div>
                  <div className="font-mono text-base font-bold text-white">{d.amountUsdc ? fmtUsdc(d.amountUsdc) : "—"}</div>
                </div>
              </div>

              <div className="mt-3 rounded-lg border border-white/10 bg-black/30 p-3 text-[13px] leading-relaxed text-white/70">
                <span className="mr-2 text-[10px] uppercase tracking-widest text-white/40">Claim ({d.openedBy.slice(0, 6)}…)</span>
                "{d.reason}"
              </div>

              {d.verdict && (
                <div className="mt-2 flex items-center gap-3 text-xs text-white/50">
                  <span className={`font-mono font-bold ${d.verdict.pass ? "text-emerald-400" : "text-rose-400"}`}>
                    Auto-Check: {d.verdict.pass ? "PASS" : "FAIL"}{d.verdict.source ? ` · ${d.verdict.source}` : ""}
                  </span>
                  {d.verdict.reason && <span className="truncate">{d.verdict.reason}</span>}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] font-mono text-white/30">
                  opened {new Date(d.openedAt).toLocaleDateString()}{d.slaAt ? ` · SLA ${new Date(d.slaAt).toLocaleDateString()}` : ""}
                </span>
                <div className="flex gap-2">
                  <button disabled={busy === d.id} onClick={() => resolve(d.id, 0)}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white/70 hover:bg-white/5 disabled:opacity-40">
                    Refund brand
                  </button>
                  <button disabled={busy === d.id} onClick={() => resolve(d.id, 5000)}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-bold text-white/70 hover:bg-white/5 disabled:opacity-40">
                    Split 50/50
                  </button>
                  <button disabled={busy === d.id} onClick={() => resolve(d.id, 10000)}
                    className="rounded-lg bg-emerald-400/90 px-3 py-1.5 text-xs font-bold text-black hover:bg-emerald-300 disabled:opacity-40">
                    {busy === d.id ? "Resolving…" : "Release to creator"}
                  </button>
                </div>
              </div>
              {msg[d.id] && <div className="mt-2 text-[11px] font-mono text-sky-300">{msg[d.id]}</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
