"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { sendRefundPresaleTxV2 } from "@/lib/solana/buyPresale";
import { solscanTxUrl } from "@/lib/explorer";

export interface FailedIpoItem {
  mint: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  shares: number;
  priceLamports: number;
}

/**
 * Portfolio "Failed IPO" tab (NEW-IPO.md). Lists the holder's positions in creators whose
 * IPO fell short of the 70% soft cap and was cancelled, with a one-click refund per creator
 * (returns the shares, reclaims tokens × presale_price SOL via refund_presale).
 */
export default function FailedIpoRefunds({
  items,
  onClaimed,
}: {
  items: FailedIpoItem[];
  onClaimed: () => void;
}) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Record<string, string>>({}); // mint -> tx signature

  async function handleClaim(item: FailedIpoItem) {
    if (!wallet.publicKey || item.shares <= 0) return;
    setBusy((b) => ({ ...b, [item.mint]: true }));
    setErrors((e) => ({ ...e, [item.mint]: "" }));
    try {
      const sig = await sendRefundPresaleTxV2(connection, wallet, item.mint, item.shares);
      setDone((d) => ({ ...d, [item.mint]: sig }));
      onClaimed();
    } catch (err: any) {
      setErrors((e) => ({ ...e, [item.mint]: err?.message ?? "Refund failed" }));
    } finally {
      setBusy((b) => {
        const n = { ...b };
        delete n[item.mint];
        return n;
      });
    }
  }

  if (items.length === 0) {
    return (
      <div
        className="rounded-2xl px-5 py-12 text-center"
        style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
      >
        <p className="text-sm" style={{ color: "var(--ink-2)" }}>
          No failed IPOs to refund. 🎉
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Explainer banner */}
      <div
        className="rounded-2xl px-5 py-4 flex items-start gap-3"
        style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.18)" }}
      >
        <span className="material-symbols-outlined text-red-400 text-xl mt-0.5">undo</span>
        <div>
          <p className="text-sm font-bold text-white">Reclaim your SOL from cancelled IPOs</p>
          <p className="text-xs leading-relaxed mt-0.5" style={{ color: "var(--ink-2)" }}>
            These presales didn’t reach their 70% minimum and were cancelled. Return your shares to
            get your SOL back (~99%; the 1% token fee from your purchase isn’t recoverable).
          </p>
        </div>
      </div>

      {/* Refund cards */}
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const isBusy = !!busy[item.mint];
          const err = errors[item.mint];
          const sig = done[item.mint];
          return (
            <div
              key={item.mint}
              className="rounded-2xl p-4 flex flex-col gap-3"
              style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
            >
              <div className="flex items-center gap-3">
                {item.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.avatarUrl}
                    alt={item.displayName}
                    className="rounded-full object-cover"
                    style={{ width: 40, height: 40 }}
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-black"
                    style={{ background: "var(--bg-3)", color: "var(--ink-2)" }}
                  >
                    {item.displayName?.[0]?.toUpperCase() ?? "?"}
                  </div>
                )}
                <div className="min-w-0">
                  <Link
                    href={`/creators/${item.handle}`}
                    className="text-sm font-bold text-white truncate hover:underline block"
                  >
                    {item.displayName}
                  </Link>
                  <p className="text-[11px] font-mono truncate" style={{ color: "var(--ink-3)" }}>
                    @{item.handle}
                  </p>
                </div>
              </div>

              <div
                className="flex items-center justify-between rounded-xl px-3 py-2"
                style={{ background: "var(--bg-2)" }}
              >
                <span className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>
                  Refundable
                </span>
                <span className="text-right">
                  <span className="block text-sm font-black font-mono" style={{ color: "var(--lime)" }}>
                    ~{((item.shares * item.priceLamports) / 1e9).toFixed(4)} SOL
                  </span>
                  <span className="block text-[9px] font-mono" style={{ color: "var(--ink-3)" }}>
                    {item.shares.toLocaleString()} shares
                  </span>
                </span>
              </div>

              {sig ? (
                <div className="text-center py-1">
                  <p className="text-xs font-bold" style={{ color: "var(--lime)" }}>Refund claimed ✓</p>
                  <a
                    href={solscanTxUrl(sig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] underline"
                    style={{ color: "var(--ink-3)" }}
                  >
                    View transaction →
                  </a>
                </div>
              ) : (
                <button
                  onClick={() => handleClaim(item)}
                  disabled={isBusy}
                  className="w-full py-2.5 rounded-xl font-bold text-sm transition-all disabled:opacity-50"
                  style={{ background: "var(--lime)", color: "#000" }}
                >
                  {isBusy ? "Claiming…" : "Claim refund"}
                </button>
              )}
              {err && <p className="text-[11px] text-red-400">{err}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
