"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import * as api from "@/lib/api";
import { useSolPrice } from "@/lib/hooks";
import type { CreatorSummary } from "@/lib/api";

interface Props {
  watchlist: CreatorSummary[];
  onRemove: (handle: string) => void;
  refreshKey?: number;
}

function sparkPath(seed: string, w = 96, h = 36): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const pts: [number, number][] = [];
  let y = h / 2;
  for (let i = 0; i < 12; i++) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    y = Math.max(2, Math.min(h - 2, y + ((hash & 0xff) / 255 - 0.5) * (h * 0.55)));
    pts.push([(i / 11) * w, y]);
  }
  return pts.map(([x, yy], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${yy.toFixed(1)}`).join(" ");
}

interface PriceInfo {
  priceSol: number;
  changePct: number | null;
}

export default function WatchlistCards({ watchlist, onRemove, refreshKey = 0 }: Props) {
  const solUsd = useSolPrice();
  const [prices, setPrices] = useState<Record<string, PriceInfo>>({});

  const mintsKey = watchlist.map((c) => c.tokenMint ?? "").filter(Boolean).sort().join(",");

  useEffect(() => {
    const mints = mintsKey.split(",").filter(Boolean);
    if (mints.length === 0) { setPrices({}); return; }
    let cancelled = false;
    api.getBatchPrices(mints)
      .then(({ prices: p }) => {
        if (cancelled) return;
        const map: Record<string, PriceInfo> = {};
        for (const [mint, info] of Object.entries(p)) {
          map[mint] = { priceSol: Number(info.pricePerToken) / 1e9, changePct: info.changePct24h };
        }
        setPrices(map);
      })
      .catch(() => { if (!cancelled) setPrices({}); });
    return () => { cancelled = true; };
  }, [mintsKey, refreshKey]);

  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {watchlist.map((c) => {
        const info = c.tokenMint ? prices[c.tokenMint] : undefined;
        const priceUsd = info && solUsd != null ? info.priceSol * solUsd : null;
        const up = (info?.changePct ?? 0) >= 0;
        const spark = sparkPath(c.handle);
        return (
          <div
            key={c.handle}
            className="rounded-2xl p-5 flex flex-col gap-4 group"
            style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
          >
            {/* Head */}
            <div className="flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 overflow-hidden"
                style={{ background: "var(--bg-3)", border: "1px solid var(--line-1)" }}
              >
                {c.avatarUrl ? (
                  <Image src={c.avatarUrl} alt={c.displayName} width={40} height={40} className="w-full h-full object-cover" unoptimized />
                ) : (
                  <span style={{ color: "var(--lime)", fontWeight: 700 }}>{c.displayName?.[0]?.toUpperCase() ?? "?"}</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <Link href={`/creators/${encodeURIComponent(c.handle)}`} className="text-sm font-bold text-white truncate block hover:opacity-80 transition-opacity">
                  {c.displayName}
                </Link>
                <span className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                  ${c.handle.toUpperCase()}{c.category ? ` · ${c.category}` : ""}
                </span>
              </div>
              <button
                onClick={() => onRemove(c.handle)}
                title="Remove from watchlist"
                className="transition-opacity opacity-70 hover:opacity-100"
                style={{ color: "var(--lime)" }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </button>
            </div>

            {/* Price + spark */}
            <div className="flex items-end justify-between">
              <div>
                <div className="text-2xl font-black tabular-nums" style={{ color: "var(--ink-0)" }}>
                  {priceUsd != null ? `$${priceUsd < 1 ? priceUsd.toPrecision(2) : priceUsd.toFixed(2)}` : "—"}
                </div>
                {info?.changePct != null && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[11px] font-bold font-mono px-1.5 py-0.5 rounded mt-1"
                    style={{
                      color: up ? "var(--up)" : "var(--down)",
                      background: up ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)",
                    }}
                  >
                    {up ? "▲" : "▼"} {up ? "+" : ""}{info.changePct.toFixed(2)}%
                  </span>
                )}
              </div>
              <svg width="96" height="36" style={{ overflow: "visible" }}>
                <path d={spark} fill="none" stroke={up ? "var(--up)" : "var(--down)"} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" opacity={0.85} />
              </svg>
            </div>

            {/* Action */}
            <Link
              href={c.status === "IPO_ACTIVE" ? `/ipo/${encodeURIComponent(c.handle)}` : `/creators/${encodeURIComponent(c.handle)}`}
              className="text-center text-[12px] font-bold py-2.5 rounded-xl transition-all"
              style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-0)" }}
            >
              {c.status === "IPO_ACTIVE" ? "View IPO" : "Trade"}
            </Link>
          </div>
        );
      })}

      {/* Add-a-creator card */}
      <Link
        href="/creators"
        className="rounded-2xl p-5 flex flex-col items-center justify-center gap-2 min-h-[180px] transition-colors"
        style={{ border: "1px dashed var(--line-2)", color: "var(--ink-3)" }}
      >
        <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: "var(--bg-2)" }}>
          <span className="text-xl" style={{ color: "var(--ink-2)" }}>+</span>
        </div>
        <span className="text-sm font-semibold" style={{ color: "var(--ink-1)" }}>Watch a creator</span>
        <span className="text-[11px]">Track price, dividends, and milestones</span>
      </Link>
    </div>
  );
}
