"use client";

import Link from "next/link";
import { formatSOL, shortenAddress, timeAgo } from "@/lib/format";
import { solscanTxUrl } from "@/lib/explorer";
import type { PublicProfileTrade } from "@/lib/api";

interface CreatorMini {
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
}

interface Props {
  trades: PublicProfileTrade[];
  creatorByMint: Record<string, CreatorMini | null | undefined>;
}

export default function ActivityList({ trades, creatorByMint }: Props) {
  return (
    <div className="rounded-2xl overflow-hidden" style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}>
      <div className="flex items-center gap-2 px-5 py-4 border-b" style={{ borderColor: "var(--line-1)" }}>
        <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Recent Activity</span>
        <span className="ml-auto text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>{trades.length} trade{trades.length !== 1 ? "s" : ""}</span>
      </div>

      {trades.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm mb-1" style={{ color: "var(--ink-2)" }}>No trades yet</p>
          <Link href="/creators" className="text-[11px] font-bold transition-opacity opacity-60 hover:opacity-100" style={{ color: "var(--lime)" }}>
            Browse creators →
          </Link>
        </div>
      ) : (
        <div>
          {trades.map((t, i) => {
            const c = creatorByMint[t.creatorMint];
            const buy = t.isBuy;
            return (
              <div
                key={`${t.txSignature}-${i}`}
                className="flex items-center gap-3 px-5 py-3.5 border-t transition-colors"
                style={{ borderColor: "var(--line-1)" }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
              >
                <span
                  className="text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded font-mono flex-shrink-0"
                  style={{
                    color: buy ? "var(--up)" : "var(--down)",
                    background: buy ? "rgba(61,220,151,0.1)" : "rgba(255,90,106,0.1)",
                    border: `1px solid ${buy ? "rgba(61,220,151,0.2)" : "rgba(255,90,106,0.2)"}`,
                  }}
                >
                  {buy ? "Buy" : "Sell"}
                </span>

                <div className="flex-1 min-w-0">
                  {c ? (
                    <Link href={`/creators/${encodeURIComponent(c.handle)}`} className="text-sm font-semibold text-white truncate hover:opacity-80 transition-opacity">
                      {c.displayName}
                    </Link>
                  ) : (
                    <span className="font-mono text-sm" style={{ color: "var(--ink-1)" }}>{shortenAddress(t.creatorMint, 5)}</span>
                  )}
                  <div className="text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                    {Number(t.tokenAmount).toLocaleString()} shares · {timeAgo(t.timestamp)}
                  </div>
                </div>

                <div className="text-right flex-shrink-0">
                  <a
                    href={solscanTxUrl(t.txSignature)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-sm tabular-nums hover:opacity-80 transition-opacity"
                    style={{ color: buy ? "var(--down)" : "var(--up)" }}
                  >
                    {buy ? "−" : "+"}{formatSOL(t.solAmount)} SOL
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
