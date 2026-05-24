"use client";

import Link from "next/link";
import Image from "next/image";
import { shortenAddress } from "@/lib/format";
import { solscanTokenUrl } from "@/lib/explorer";
import { ALLOC_PALETTE } from "@/lib/portfolio";
import type { EnrichedPosition } from "@/lib/portfolio";

interface Props {
  positions: EnrichedPosition[];
  solUsd: number | null;
  totalValueUsd: number | null;
  totalPnlUsd: number | null;
  totalPnlPct: number | null;
  totalShares: number;
  loading: boolean;
}

/** Decorative sparkline (same seeded pattern used on the creators list). */
function sparkPath(seed: string, w = 64, h = 22): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const pts: [number, number][] = [];
  let y = h / 2;
  for (let i = 0; i < 10; i++) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    y = Math.max(2, Math.min(h - 2, y + ((hash & 0xff) / 255 - 0.5) * (h * 0.6)));
    pts.push([(i / 9) * w, y]);
  }
  return pts.map(([x, yy], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");
}

function usd(n: number | null, max = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: max });
}

/** Per-share price: more decimals for sub-cent (devnet) prices. */
function usdPrice(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 1) return usd(n, 2);
  if (n >= 0.01) return usd(n, 4);
  return `$${n.toPrecision(2)}`;
}

function pct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n >= 0 ? "+" : ""}${(n * 100).toFixed(2)}%`;
}

const TH = "text-[9px] font-bold uppercase tracking-widest font-mono";

export default function HoldingsTable({
  positions,
  solUsd,
  totalValueUsd,
  totalPnlUsd,
  totalPnlPct,
  totalShares,
  loading,
}: Props) {
  if (loading && positions.length === 0) {
    return (
      <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
        {[...Array(4)].map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4 border-t" style={{ borderColor: "var(--line-1)" }}>
            <div className="w-9 h-9 rounded-full animate-pulse" style={{ background: "var(--bg-3)" }} />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-32 rounded animate-pulse" style={{ background: "var(--bg-3)" }} />
              <div className="h-2.5 w-20 rounded animate-pulse" style={{ background: "var(--bg-3)" }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (positions.length === 0) {
    return (
      <div
        className="rounded-2xl px-5 py-14 text-center"
        style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
      >
        <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>No shares found</p>
        <Link href="/ipo" className="text-[11px] font-bold transition-opacity opacity-60 hover:opacity-100" style={{ color: "var(--lime)" }}>
          Browse IPOs →
        </Link>
      </div>
    );
  }

  const totalColor = totalPnlPct == null ? "var(--ink-2)" : totalPnlPct >= 0 ? "var(--up)" : "var(--down)";

  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
      <div className="overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
          <thead>
            <tr style={{ color: "var(--ink-3)" }}>
              <th className={TH} style={{ textAlign: "left", padding: "14px 20px", fontWeight: 400 }}>Creator</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>Shares</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>Avg Cost</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>Price</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>Value</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>PnL</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>PnL %</th>
              <th className={TH} style={{ textAlign: "right", padding: "14px 12px", fontWeight: 400 }}>Alloc</th>
              <th className={TH} style={{ textAlign: "center", padding: "14px 12px", fontWeight: 400 }}>Chart</th>
              <th style={{ padding: "14px 20px" }} />
            </tr>
          </thead>
          <tbody>
            {positions.map((p, i) => {
              const up = (p.unrealizedPnlSol ?? 0) >= 0;
              const pnlColor = p.unrealizedPnlSol == null ? "var(--ink-2)" : up ? "var(--up)" : "var(--down)";
              const allocColor = ALLOC_PALETTE[i % ALLOC_PALETTE.length];
              const valueUsd = p.valueSol != null && solUsd != null ? p.valueSol * solUsd : null;
              const pnlUsd = p.unrealizedPnlSol != null && solUsd != null ? p.unrealizedPnlSol * solUsd : null;
              const priceUsd = p.priceSol != null && solUsd != null ? p.priceSol * solUsd : null;
              const avgUsd = p.avgCostSol != null && solUsd != null ? p.avgCostSol * solUsd : null;
              const spark = sparkPath(p.mint);
              const handle = p.creator?.handle;

              return (
                <tr
                  key={p.mint}
                  className="transition-colors"
                  style={{ borderTop: "1px solid var(--line-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  {/* Creator */}
                  <td style={{ padding: "12px 20px" }}>
                    <div className="flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 overflow-hidden"
                        style={{ background: "var(--bg-3)", border: "1px solid var(--line-1)" }}
                      >
                        {p.creator?.avatarUrl ? (
                          <Image src={p.creator.avatarUrl} alt={p.creator.displayName} width={36} height={36} className="w-full h-full object-cover" unoptimized />
                        ) : (
                          <span style={{ color: "var(--lime)", fontSize: 13, fontWeight: 700 }}>
                            {p.creator?.displayName?.[0]?.toUpperCase() ?? "?"}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        {handle ? (
                          <Link href={`/creators/${encodeURIComponent(handle)}`} className="text-sm font-bold text-white block truncate hover:opacity-80 transition-opacity">
                            {p.creator!.displayName}
                          </Link>
                        ) : (
                          <a href={solscanTokenUrl(p.mint)} target="_blank" rel="noopener noreferrer" className="font-mono text-sm" style={{ color: "var(--ink-1)" }}>
                            {shortenAddress(p.mint, 6)}
                          </a>
                        )}
                        <div className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                          {handle ? `$${handle.toUpperCase()}` : "Unknown"}
                          {p.creator?.category ? ` · ${p.creator.category}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Shares */}
                  <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "12px 12px", color: "var(--ink-0)" }}>
                    {p.shares.toLocaleString()}
                  </td>
                  {/* Avg cost */}
                  <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "12px 12px", color: "var(--ink-2)" }}>
                    {usdPrice(avgUsd)}
                  </td>
                  {/* Price */}
                  <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "12px 12px", color: "var(--ink-0)" }}>
                    {usdPrice(priceUsd)}
                  </td>
                  {/* Value */}
                  <td className="font-mono text-sm font-semibold tabular-nums" style={{ textAlign: "right", padding: "12px 12px", color: "var(--ink-0)" }}>
                    {usd(valueUsd, 0)}
                  </td>
                  {/* PnL */}
                  <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "12px 12px", color: pnlColor }}>
                    {pnlUsd == null ? "—" : `${pnlUsd >= 0 ? "+" : ""}${usd(pnlUsd, 0)}`}
                  </td>
                  {/* PnL % */}
                  <td style={{ textAlign: "right", padding: "12px 12px" }}>
                    {p.unrealizedPnlPct == null ? (
                      <span className="font-mono text-sm" style={{ color: "var(--ink-3)" }}>—</span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-0.5 font-mono text-[11px] font-bold px-1.5 py-0.5 rounded"
                        style={{
                          color: pnlColor,
                          background: up ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)",
                          border: `1px solid ${up ? "rgba(61,220,151,0.2)" : "rgba(255,90,106,0.2)"}`,
                        }}
                      >
                        {up ? "▲" : "▼"} {pct(p.unrealizedPnlPct)}
                      </span>
                    )}
                  </td>
                  {/* Alloc */}
                  <td style={{ textAlign: "right", padding: "12px 12px" }}>
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-12 h-1 rounded-full overflow-hidden" style={{ background: "var(--bg-3)" }}>
                        <div className="h-full rounded-full" style={{ width: `${(p.allocationPct ?? 0) * 100}%`, background: allocColor }} />
                      </div>
                      <span className="font-mono text-[11px] tabular-nums w-10" style={{ color: "var(--ink-2)" }}>
                        {p.allocationPct != null ? `${(p.allocationPct * 100).toFixed(1)}%` : "—"}
                      </span>
                    </div>
                  </td>
                  {/* Chart */}
                  <td style={{ textAlign: "center", padding: "12px 12px" }}>
                    <svg width="64" height="22" style={{ overflow: "visible", opacity: 0.8, display: "inline-block" }}>
                      <path d={spark} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </td>
                  {/* Action */}
                  <td style={{ padding: "12px 20px", textAlign: "right" }}>
                    {handle && (
                      <Link
                        href={
                          p.creator?.status === "IPO_ACTIVE"
                            ? `/ipo/${encodeURIComponent(handle)}`
                            : `/creators/${encodeURIComponent(handle)}`
                        }
                        className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all inline-block"
                        style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-0)" }}
                      >
                        Trade
                      </Link>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "1px solid var(--line-2)" }}>
              <td className="text-[10px] font-bold uppercase tracking-widest font-mono" style={{ padding: "14px 20px", color: "var(--ink-3)" }}>
                Total · {positions.length} position{positions.length !== 1 ? "s" : ""}
              </td>
              <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "14px 12px", color: "var(--ink-1)" }}>
                {totalShares.toLocaleString()}
              </td>
              <td />
              <td />
              <td className="font-mono text-sm font-semibold tabular-nums" style={{ textAlign: "right", padding: "14px 12px", color: "var(--ink-0)" }}>
                {usd(totalValueUsd, 0)}
              </td>
              <td className="font-mono text-sm tabular-nums" style={{ textAlign: "right", padding: "14px 12px", color: totalColor }}>
                {totalPnlUsd == null ? "—" : `${totalPnlUsd >= 0 ? "+" : ""}${usd(totalPnlUsd, 0)}`}
              </td>
              <td style={{ textAlign: "right", padding: "14px 12px" }}>
                <span className="font-mono text-[11px] font-bold" style={{ color: totalColor }}>
                  {pct(totalPnlPct)}
                </span>
              </td>
              <td className="font-mono text-[11px]" style={{ textAlign: "right", padding: "14px 12px", color: "var(--ink-3)" }}>100%</td>
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
