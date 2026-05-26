"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { claimReferral, type ReferralDashboard } from "@/lib/api";

function solStr(lamports: string | number | null | undefined, digits = 4): string {
  if (lamports == null) return "0";
  return (Number(lamports) / 1e9).toFixed(digits);
}
function usdShort(n: number | null): string {
  if (n == null) return "—";
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(n < 10 ? 2 : 0)}`;
}

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  Trading: { bg: "rgba(61,220,151,0.1)", color: "var(--up)" },
  "IPO Live": { bg: "rgba(210,255,58,0.1)", color: "var(--lime)" },
  Pending: { bg: "rgba(251,191,36,0.1)", color: "#fbbf24" },
  Draft: { bg: "rgba(255,255,255,0.05)", color: "var(--ink-3)" },
  Suspended: { bg: "rgba(255,90,106,0.1)", color: "var(--down)" },
  "Not started": { bg: "rgba(255,255,255,0.05)", color: "var(--ink-3)" },
};

type FilterKey = "all" | "live" | "pending" | "completed";

export default function ReferralsPanel({
  data,
  loading,
  onClaimed,
  solUsd,
}: {
  data: ReferralDashboard | null;
  loading: boolean;
  onClaimed: () => void;
  solUsd: number | null;
}) {
  const [claimingAll, setClaimingAll] = useState(false);
  const [claimingWallet, setClaimingWallet] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [filter, setFilter] = useState<FilterKey>("all");

  function copy(text: string, which: "code" | "link") {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    });
  }

  async function doClaim(referredWallet?: string) {
    if (referredWallet) setClaimingWallet(referredWallet);
    else setClaimingAll(true);
    setMsg(null);
    try {
      const res = await claimReferral(referredWallet);
      if (res.note === "nothing to claim" || res.claimedLamports === "0") {
        setMsg("Nothing to claim yet.");
      } else {
        setMsg(`Claimed ${solStr(res.claimedLamports)} SOL — sent to your wallet ✓`);
        onClaimed();
      }
    } catch (e: any) {
      setMsg(e?.message ?? "Claim failed");
    } finally {
      setClaimingWallet(null);
      setClaimingAll(false);
    }
  }

  const derived = useMemo(() => {
    if (!data) return null;
    const referred = data.referred;
    const live = referred.filter((r) => r.ipoStatusLabel === "IPO Live").length;
    const done = referred.filter((r) => r.ipoStatusLabel === "Trading").length;
    const claimableReferees = referred.filter((r) => r.earningStatus === "CLAIMABLE").length;
    const lifetimeLamports = referred.reduce((s, r) => s + (r.earningLamports ? Number(r.earningLamports) : 0), 0);
    return {
      referred,
      total: referred.length,
      live,
      done,
      hosted: live + done,
      claimableReferees,
      lifetimeSol: lifetimeLamports / 1e9,
      claimableSol: Number(data.totalClaimableLamports) / 1e9,
    };
  }, [data]);

  function exportCsv() {
    if (!data) return;
    const head = ["Referee", "Wallet", "Joined", "Status", "Rate %", "Raise (SOL)", "Earned (SOL)", "Earning status"];
    const lines = data.referred.map((r) =>
      [
        r.handle ?? "",
        r.wallet,
        new Date(r.attributedAt).toISOString(),
        r.ipoStatusLabel,
        String((r.pctBps ?? data.pctBps) / 100),
        r.ipoRaisedLamports ? solStr(r.ipoRaisedLamports) : "",
        r.earningLamports ? solStr(r.earningLamports) : "",
        r.earningStatus ?? "",
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = [head.join(","), ...lines].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "referrals.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading && !data) {
    return (
      <div className="rounded-2xl py-12 text-center font-mono text-sm" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", color: "var(--ink-3)" }}>
        Loading…
      </div>
    );
  }
  if (!data || !derived) {
    return (
      <div className="rounded-2xl py-12 text-center" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", color: "var(--ink-3)" }}>
        Connect your wallet to see referrals.
      </div>
    );
  }

  const ratePctNum = data.pctBps / 100;
  const ratePct = ratePctNum.toFixed(ratePctNum % 1 === 0 ? 0 : 1);
  const claimableUsd = solUsd != null ? derived.claimableSol * solUsd : null;
  const lifetimeUsd = solUsd != null ? derived.lifetimeSol * solUsd : null;
  // While any claim is in flight, disable every claim button (the others stay greyed,
  // only the active one shows "Claiming…"). Backend mutex already prevents double-pay;
  // this just avoids confusing concurrent UI states / redundant no-op requests.
  const anyClaiming = claimingAll || claimingWallet != null;

  const shown = derived.referred.filter((r) => {
    if (filter === "all") return true;
    if (filter === "live") return r.ipoStatusLabel === "IPO Live";
    if (filter === "pending") return r.ipoStatusLabel === "Pending" || r.ipoStatusLabel === "Draft";
    if (filter === "completed") return r.ipoStatusLabel === "Trading";
    return true;
  });

  const FILTERS: { key: FilterKey; label: string }[] = [
    { key: "all", label: "All" },
    { key: "live", label: "Live" },
    { key: "pending", label: "Pending" },
    { key: "completed", label: "Completed" },
  ];

  return (
    <div className="space-y-4">
      {/* ── Top: program card + claimable card ──────────────────────────────── */}
      <div className="grid lg:grid-cols-[1.45fr_1fr] gap-4">
        {/* Program card */}
        <div className="rounded-2xl p-6" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
          <div className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "var(--lime)" }}>
            🎁 Your referral program
          </div>
          <h3 className="text-2xl font-black leading-tight mb-1.5" style={{ color: "var(--ink-0)" }}>
            Earn <span style={{ color: "var(--lime)" }}>{ratePct}%</span> of every IPO raised by creators you bring on.
          </h3>
          <p className="text-[12px] mb-5" style={{ color: "var(--ink-3)" }}>
            Paid in SOL at IPO settlement — straight to your wallet, no signature, no fees, no expiry.
          </p>

          {/* Code */}
          <div className="rounded-xl px-4 py-3 mb-2 flex items-center gap-3" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
            <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Code</span>
            <span className="font-mono text-base font-bold tracking-widest" style={{ color: "var(--ink-0)" }}>{data.code}</span>
            <button onClick={() => copy(data.code, "code")} className="ml-auto text-[10px] font-bold px-2.5 py-1 rounded" style={{ background: "var(--bg-3)", color: "var(--ink-1)" }}>
              {copied === "code" ? "✓ Copied" : "Copy"}
            </button>
          </div>
          {/* Link */}
          <div className="rounded-xl px-4 py-3 flex items-center gap-3" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
            <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Link</span>
            <span className="font-mono text-[11px] truncate" style={{ color: "var(--ink-2)" }}>{data.link.replace(/^https?:\/\//, "")}</span>
            <button onClick={() => copy(data.link, "link")} className="ml-auto text-[10px] font-bold px-2.5 py-1 rounded flex-shrink-0" style={{ background: "var(--bg-3)", color: "var(--ink-1)" }}>
              {copied === "link" ? "✓" : "Copy"}
            </button>
          </div>

          <div className="flex items-center gap-4 mt-4 text-[11px] font-mono" style={{ color: "var(--ink-3)" }}>
            <span>↑ <span style={{ color: "var(--ink-1)" }}>{derived.total}</span> joined</span>
            <span>·</span>
            <span><span style={{ color: "var(--ink-1)" }}>{derived.hosted}</span> IPOs hosted</span>
            <span>·</span>
            <span><span style={{ color: "var(--up)" }}>{derived.done}</span> shipped</span>
          </div>
        </div>

        {/* Claimable now card */}
        <div className="rounded-2xl p-6 flex flex-col" style={{ background: "linear-gradient(180deg, rgba(210,255,58,0.06), rgba(210,255,58,0.02))", border: "1px solid rgba(210,255,58,0.18)" }}>
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>/ Claimable now</span>
            <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>{derived.claimableReferees} of {derived.total} referees</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-4xl font-black tabular-nums" style={{ color: "var(--lime)", textShadow: "0 0 24px rgba(210,255,58,0.35)" }}>
              {derived.claimableSol.toFixed(derived.claimableSol >= 1 ? 2 : 4)}
            </span>
            <span className="text-sm font-bold" style={{ color: "var(--ink-2)" }}>SOL</span>
          </div>
          <div className="text-[12px] font-mono mt-1 mb-4" style={{ color: "var(--ink-3)" }}>≈ {usdShort(claimableUsd)}</div>

          <button
            onClick={() => doClaim()}
            disabled={anyClaiming || derived.claimableSol <= 0}
            className="w-full font-bold text-sm py-3 rounded-xl transition-opacity disabled:opacity-40 mt-auto"
            style={{ background: "var(--lime)", color: "#07080a" }}
          >
            {claimingAll ? "Claiming…" : "Claim All"}
          </button>
          <div className="text-[10px] font-mono mt-2 text-center" style={{ color: "var(--ink-3)" }}>
            ⚡ No signature, no gas — the platform sends it to your wallet
          </div>
          {msg && <p className="text-[11px] font-mono mt-2 text-center" style={{ color: "var(--ink-2)" }}>{msg}</p>}
        </div>
      </div>

      {/* ── Stats grid ──────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Lifetime earned", value: `${derived.lifetimeSol.toFixed(2)} SOL`, sub: usdShort(lifetimeUsd), color: "var(--ink-0)" },
          { label: "Pending claim", value: `${derived.claimableSol.toFixed(2)} SOL`, sub: `${derived.claimableReferees} referees`, color: "var(--lime)" },
          { label: "Total referees", value: String(derived.total), sub: `${derived.live} live · ${derived.done} done`, color: "var(--ink-0)" },
          { label: "IPOs hosted", value: String(derived.hosted).padStart(2, "0"), sub: `${derived.done} shipped`, color: "var(--ink-0)" },
        ].map(({ label, value, sub, color }) => (
          <div key={label} className="rounded-xl px-4 py-3.5" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
            <div className="text-[9px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-3)" }}>{label}</div>
            <div className="text-xl font-black font-mono leading-none tabular-nums" style={{ color }}>{value}</div>
            <div className="text-[10px] font-mono mt-1" style={{ color: "var(--ink-3)" }}>{sub}</div>
          </div>
        ))}
      </div>

      {/* ── Referees table ──────────────────────────────────────────────────── */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
        <div className="flex items-center gap-3 px-5 py-4 border-b flex-wrap" style={{ borderColor: "var(--line-1)" }}>
          <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Referees</span>
          <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>[{derived.total}]</span>
          <div className="ml-auto flex items-center gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className="text-[10px] font-bold px-2.5 py-1 rounded-md transition-all"
                style={filter === f.key ? { background: "var(--bg-3)", color: "var(--ink-0)" } : { color: "var(--ink-3)" }}
              >
                {f.label}
              </button>
            ))}
            <button
              onClick={exportCsv}
              className="text-[10px] font-bold px-2.5 py-1 rounded-md ml-1"
              style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", color: "var(--ink-2)" }}
            >
              ⇪ Export CSV
            </button>
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="py-12 text-center px-5">
            <p className="text-sm mb-1" style={{ color: "var(--ink-2)" }}>{derived.total === 0 ? "No referrals yet" : "Nothing in this filter"}</p>
            {derived.total === 0 && (
              <p className="text-[11px]" style={{ color: "var(--ink-3)" }}>Share your link — earn {ratePct}% of every IPO you bring in.</p>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr className="font-mono text-[9px] uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>
                  {["Referee", "Joined", "Status", "Reward source", "Raise", "Earned", "Claimable"].map((h, i) => (
                    <th key={h} style={{ textAlign: i >= 4 ? "right" : "left", padding: "10px 16px", fontWeight: 400, whiteSpace: "nowrap" }}>{h}</th>
                  ))}
                  <th style={{ padding: "10px 16px" }} />
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const st = STATUS_STYLE[r.ipoStatusLabel] ?? { bg: "rgba(255,255,255,0.05)", color: "var(--ink-2)" };
                  const raiseUsd = solUsd != null && r.ipoRaisedLamports ? (Number(r.ipoRaisedLamports) / 1e9) * solUsd : null;
                  const rate = (r.pctBps ?? data.pctBps) / 100;
                  const isClaimable = r.earningStatus === "CLAIMABLE";
                  const busy = claimingWallet === r.wallet;
                  return (
                    <tr key={r.wallet} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                      <td style={{ padding: "12px 16px" }}>
                        {r.handle ? (
                          <Link href={`/creators/${encodeURIComponent(r.handle)}`} className="hover:underline">
                            <span className="text-[12px] font-semibold" style={{ color: "var(--ink-0)" }}>{r.displayName ?? r.handle}</span>
                            <span className="block font-mono text-[10px]" style={{ color: "var(--lime)" }}>${r.handle.toUpperCase()}</span>
                          </Link>
                        ) : (
                          <span className="font-mono text-[11px]" style={{ color: "var(--ink-2)" }}>{r.wallet.slice(0, 6)}…{r.wallet.slice(-4)}</span>
                        )}
                      </td>
                      <td className="font-mono text-[11px]" style={{ padding: "12px 16px", color: "var(--ink-3)", whiteSpace: "nowrap" }}>
                        {new Date(r.attributedAt).toLocaleDateString("en-CA")}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span className="font-mono text-[10px] px-2 py-0.5 rounded-full whitespace-nowrap" style={{ background: st.bg, color: st.color }}>
                          {r.ipoStatusLabel}
                        </span>
                      </td>
                      <td style={{ padding: "12px 16px", whiteSpace: "nowrap" }}>
                        <span className="text-[11px]" style={{ color: "var(--ink-2)" }}>IPO Raise</span>
                        <span className="block font-mono text-[10px]" style={{ color: "var(--ink-3)" }}>{rate}% of raise</span>
                      </td>
                      <td className="font-mono text-[11px]" style={{ padding: "12px 16px", textAlign: "right", color: "var(--ink-2)", whiteSpace: "nowrap" }}>
                        {r.ipoRaisedLamports ? (raiseUsd != null ? usdShort(raiseUsd) : `${solStr(r.ipoRaisedLamports, 2)} SOL`) : "—"}
                      </td>
                      <td className="font-mono text-[11px]" style={{ padding: "12px 16px", textAlign: "right", color: "var(--ink-1)", whiteSpace: "nowrap" }}>
                        {r.earningLamports ? `${solStr(r.earningLamports)} SOL` : "—"}
                      </td>
                      <td className="font-mono text-[11px]" style={{ padding: "12px 16px", textAlign: "right", color: isClaimable ? "var(--lime)" : "var(--ink-3)", whiteSpace: "nowrap" }}>
                        {isClaimable ? `${solStr(r.earningLamports)} SOL` : r.earningStatus === "CLAIMED" ? "Claimed" : r.earningStatus === "FAILED" ? "Review" : "—"}
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        {isClaimable ? (
                          <button
                            onClick={() => doClaim(r.wallet)}
                            disabled={anyClaiming}
                            className="text-[10px] font-bold px-3 py-1.5 rounded-lg transition-opacity disabled:opacity-50"
                            style={{ background: "var(--lime)", color: "#07080a" }}
                          >
                            {busy ? "Claiming…" : "Claim"}
                          </button>
                        ) : r.handle ? (
                          <Link href={`/creators/${encodeURIComponent(r.handle)}`} className="text-[10px] font-bold px-3 py-1.5 rounded-lg" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", color: "var(--ink-2)" }}>
                            View
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
