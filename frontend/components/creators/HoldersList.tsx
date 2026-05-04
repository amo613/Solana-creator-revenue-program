"use client";

import { shortenAddress } from "@/lib/format";

interface Holder {
  wallet: string;
  balanceRaw: string;
  label: string | null;
}

interface HoldersListProps {
  holdersData: { holders?: Holder[]; totalHolders?: number } | null;
  holdersLoading: boolean;
}

const TOTAL_SUPPLY = 1_000_000_000;

export default function HoldersList({ holdersData, holdersLoading }: HoldersListProps) {
  const holders = holdersData?.holders ?? [];

  return (
    <div className="panel overflow-hidden">
      <div
        className="flex items-center justify-between"
        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
          / Holders
        </span>
        {holdersData?.totalHolders != null && holdersData.totalHolders > 0 && (
          <span className="font-mono text-[11px]" style={{ color: "var(--ink-2)" }}>
            {holdersData.totalHolders.toLocaleString()} total
          </span>
        )}
      </div>

      {holdersLoading ? (
        <div className="px-5 py-12 text-center">
          <p className="font-mono text-[12px] animate-pulse" style={{ color: "var(--ink-3)" }}>Loading…</p>
        </div>
      ) : holders.length > 0 ? (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr className="font-mono text-[10px] uppercase" style={{ color: "var(--ink-3)" }}>
              <th style={{ textAlign: "left",  padding: "9px 18px", fontWeight: 400 }}>#</th>
              <th style={{ textAlign: "left",  padding: "9px 8px",  fontWeight: 400 }}>Address</th>
              <th style={{ textAlign: "right", padding: "9px 8px",  fontWeight: 400 }}>Amount</th>
              <th style={{ textAlign: "right", padding: "9px 18px", fontWeight: 400 }}>%</th>
            </tr>
          </thead>
          <tbody>
            {holders.map((h, i) => {
              const bal = Number(h.balanceRaw);
              const pct = ((bal / TOTAL_SUPPLY) * 100).toFixed(2);
              const fmtAmt = bal >= 1_000_000
                ? `${(bal / 1_000_000).toFixed(2)}M`
                : bal >= 1_000
                ? `${(bal / 1_000).toFixed(1)}K`
                : String(bal);

              return (
                <tr key={h.wallet} style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}>
                  <td className="font-mono" style={{ padding: "9px 18px", color: "var(--ink-3)", fontSize: 11 }}>
                    {String(i + 1).padStart(2, "0")}
                  </td>
                  <td style={{ padding: "9px 8px" }}>
                    <span className="font-mono" style={{ fontSize: 11, color: "var(--ink-1)" }}>
                      {shortenAddress(h.wallet)}
                    </span>
                    {h.label && (
                      <span
                        className="ml-2 font-mono text-[10px] uppercase tracking-[0.04em] px-1.5 py-0.5 rounded"
                        style={{ background: "rgba(210,255,58,0.08)", color: "var(--lime)" }}
                      >
                        {h.label}
                      </span>
                    )}
                  </td>
                  <td className="font-mono tabular" style={{ padding: "9px 8px", textAlign: "right", fontSize: 11 }}>{fmtAmt}</td>
                  <td className="font-mono tabular" style={{ padding: "9px 18px", textAlign: "right", fontSize: 11, color: "var(--ink-2)" }}>
                    {pct}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <div className="px-5 py-12 text-center">
          <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No holders yet</p>
        </div>
      )}
    </div>
  );
}
