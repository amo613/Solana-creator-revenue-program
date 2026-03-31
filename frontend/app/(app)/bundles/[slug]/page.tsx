"use client";

import { useState, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useBundle } from "@/lib/hooks";
import type { BundleItemDetail } from "@/lib/api";
import { executeBundleBuy, type BundleItemResult } from "@/lib/solana/bundleBuy";

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatSolPrice(lamports: string): string {
  const sol = Number(lamports) / 1e9;
  if (sol === 0) return "—";
  if (sol < 0.0001) return sol.toExponential(2) + " SOL";
  return sol.toFixed(6) + " SOL";
}

function formatMarketCap(lamports: string): string {
  const sol = Number(lamports) / 1e9;
  if (sol === 0) return "—";
  if (sol >= 1_000_000) return (sol / 1_000_000).toFixed(2) + "M SOL";
  if (sol >= 1_000) return (sol / 1_000).toFixed(1) + "K SOL";
  return sol.toFixed(1) + " SOL";
}

function walletGradient(seed: string) {
  const h1 = [...seed].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

function ChangeTag({ pct }: { pct: number }) {
  const isPos = pct >= 0;
  return (
    <span
      className="text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded-full"
      style={{
        background: isPos ? "rgba(0,200,83,0.12)" : "rgba(239,68,68,0.12)",
        color: isPos ? "#00c853" : "#ef4444",
        border: `1px solid ${isPos ? "rgba(0,200,83,0.25)" : "rgba(239,68,68,0.25)"}`,
      }}
    >
      {isPos ? "+" : ""}{pct.toFixed(1)}%
    </span>
  );
}

// ── Creator Row ───────────────────────────────────────────────────────────────

function CreatorRow({ item, index }: { item: BundleItemDetail; index: number }) {
  return (
    <Link
      href={`/creators/${item.creator.handle}`}
      className="group flex items-center gap-4 p-4 rounded-xl transition-all duration-200"
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLElement).style.background = "rgba(0,242,255,0.04)";
        (e.currentTarget as HTMLElement).style.border = "1px solid rgba(0,242,255,0.12)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = "rgba(255,255,255,0.02)";
        (e.currentTarget as HTMLElement).style.border = "1px solid rgba(255,255,255,0.05)";
      }}
    >
      {/* Rank badge */}
      <div
        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
        style={{
          background: index === 0
            ? "rgba(251,191,36,0.15)"
            : index === 1
            ? "rgba(209,213,219,0.1)"
            : index === 2
            ? "rgba(251,146,60,0.1)"
            : "rgba(255,255,255,0.04)",
          color: index === 0 ? "#fbbf24" : index === 1 ? "#d1d5db" : index === 2 ? "#fb923c" : "#ffffff66",
          border: `1px solid ${index === 0 ? "rgba(251,191,36,0.3)" : index === 1 ? "rgba(209,213,219,0.2)" : index === 2 ? "rgba(251,146,60,0.2)" : "rgba(255,255,255,0.08)"}`,
        }}
      >
        {item.rank}
      </div>

      {/* Avatar */}
      <div className="w-10 h-10 rounded-full flex-shrink-0 overflow-hidden">
        {item.creator.avatarUrl ? (
          <Image src={item.creator.avatarUrl} alt={item.creator.handle} width={40} height={40} className="object-cover w-full h-full" />
        ) : (
          <div className="w-full h-full" style={{ background: walletGradient(item.creator.handle) }} />
        )}
      </div>

      {/* Name */}
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white group-hover:text-neon-cyan transition-colors truncate">
          @{item.creator.handle}
        </p>
        <p className="text-[11px] text-white/35 truncate">{item.creator.displayName}</p>
      </div>

      {/* Weight */}
      <div className="hidden sm:flex flex-col items-end gap-0.5 flex-shrink-0">
        <span
          className="text-[10px] font-mono px-1.5 py-0.5 rounded"
          style={{ background: "rgba(139,92,246,0.12)", color: "#a78bfa" }}
        >
          {item.weightPct}%
        </span>
      </div>

      {/* Price */}
      <div className="hidden md:flex flex-col items-end gap-0.5 flex-shrink-0 w-28">
        <span className="text-xs font-mono text-white/70">{formatSolPrice(item.currentPriceLamports)}</span>
        <span className="text-[10px] font-mono text-white/30">per share</span>
      </div>

      {/* Market cap */}
      <div className="hidden lg:flex flex-col items-end gap-0.5 flex-shrink-0 w-24">
        <span className="text-xs font-mono text-white/60">{formatMarketCap(item.marketCapLamports)}</span>
        <span className="text-[10px] text-white/25 font-mono">mkt cap</span>
      </div>

      {/* 24h change */}
      <div className="flex-shrink-0">
        <ChangeTag pct={item.changePct24h} />
      </div>

      {/* Arrow */}
      <span className="material-symbols-outlined text-[16px] text-white/15 group-hover:text-neon-cyan group-hover:translate-x-1 transition-all flex-shrink-0">
        arrow_forward
      </span>
    </Link>
  );
}

// ── Composition Bar ───────────────────────────────────────────────────────────

const SEGMENT_COLORS = ["#00f2ff", "#8B5CF6", "#00c853", "#fbbf24", "#fb923c"];

function CompositionBar({ items }: { items: BundleItemDetail[] }) {
  if (items.length === 0) return null;
  return (
    <div className="flex h-2 rounded-full overflow-hidden gap-0.5">
      {items.map((item, i) => (
        <div
          key={item.id}
          className="h-full rounded-full transition-all"
          style={{
            width: `${item.weightPct}%`,
            background: SEGMENT_COLORS[i % SEGMENT_COLORS.length],
            opacity: 0.85,
          }}
          title={`@${item.creator.handle}: ${item.weightPct}%`}
        />
      ))}
    </div>
  );
}

// ── Status Icon ───────────────────────────────────────────────────────────────

function StatusIcon({ status }: { status: BundleItemResult["status"] }) {
  if (status === "success") {
    return (
      <span className="material-symbols-outlined text-[18px]" style={{ color: "#00c853" }}>
        check_circle
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="material-symbols-outlined text-[18px]" style={{ color: "#ef4444" }}>
        cancel
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="material-symbols-outlined text-[18px] text-white/20">
        radio_button_unchecked
      </span>
    );
  }
  // signing / sending / confirming
  return (
    <span
      className="material-symbols-outlined text-[18px] animate-spin"
      style={{ color: "#00f2ff", animationDuration: "1s" }}
    >
      progress_activity
    </span>
  );
}

// ── Buy Panel ─────────────────────────────────────────────────────────────────

type BuyPhase = "idle" | "building" | "executing" | "done";

function BuyPanel({ items }: { items: BundleItemDetail[] }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [solInput, setSolInput] = useState("");
  const [phase, setPhase] = useState<BuyPhase>("idle");
  const [results, setResults] = useState<BundleItemResult[]>([]);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const solAmount = parseFloat(solInput) || 0;
  const isValid = solAmount > 0 && items.length > 0;
  const hasV2Items = items.some((i) => i.creator.tokenMint);

  // Per-creator allocation
  const allocations = items.map((item) => ({
    ...item,
    allocatedSol: (solAmount * item.weightPct) / 100,
  }));

  const handleBuy = useCallback(async () => {
    if (!wallet.connected || !wallet.publicKey) {
      setGlobalError("Connect your wallet first.");
      return;
    }
    if (!isValid) return;

    setGlobalError(null);
    setPhase("building");

    const buyItems = allocations
      .filter((a) => a.creator.tokenMint)
      .map((a) => ({
        handle: a.creator.handle,
        creatorMint: a.creator.tokenMint!,
        poolStateAddress: null, // derived on-chain from mint
        solAmount: a.allocatedSol,
      }));

    if (buyItems.length === 0) {
      setGlobalError("No tradeable creators in this bundle.");
      setPhase("idle");
      return;
    }

    try {
      setPhase("executing");
      await executeBundleBuy(connection, wallet, buyItems, (r) => setResults([...r]));
      setPhase("done");
    } catch (err: any) {
      setGlobalError(err?.message ?? "Something went wrong");
      setPhase("idle");
    }
  }, [wallet, connection, allocations, isValid]);

  const reset = () => {
    setPhase("idle");
    setResults([]);
    setGlobalError(null);
    setSolInput("");
  };

  const successCount = results.filter((r) => r.status === "success").length;
  const failCount = results.filter((r) => r.status === "failed").length;
  const isRunning = results.some((r) =>
    ["signing", "sending", "confirming"].includes(r.status)
  );

  const supportsSignAll = typeof wallet.signAllTransactions === "function";

  return (
    <div
      className="rounded-2xl p-5 mb-6"
      style={{
        background: "rgba(0,242,255,0.02)",
        border: "1px solid rgba(0,242,255,0.12)",
        boxShadow: "0 0 32px rgba(0,242,255,0.04)",
      }}
    >
      {/* Header */}
      <div className="flex items-center gap-2 mb-4">
        <span className="material-symbols-outlined text-[18px]" style={{ color: "#00f2ff" }}>
          shopping_bag
        </span>
        <span className="text-sm font-bold text-white">Buy This Bundle</span>
        {supportsSignAll && phase === "idle" && (
          <span
            className="ml-auto text-[10px] font-mono px-2 py-0.5 rounded-full"
            style={{ background: "rgba(0,200,83,0.1)", color: "#00c853", border: "1px solid rgba(0,200,83,0.2)" }}
          >
            1 approval for all
          </span>
        )}
      </div>

      {/* ── Idle / Building phase: show input form ── */}
      {(phase === "idle" || phase === "building") && (
        <>
          {/* SOL Input */}
          <div className="mb-4">
            <label className="text-[10px] text-white/30 font-mono uppercase tracking-[0.14em] block mb-1.5">
              Total SOL to invest
            </label>
            <div className="flex items-center gap-2">
              <div
                className="flex-1 flex items-center gap-2 rounded-xl px-3 py-2.5"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              >
                <span className="text-white/30 text-sm font-mono">◎</span>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  placeholder="0.00"
                  value={solInput}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === "" || parseFloat(v) >= 0) setSolInput(v);
                  }}
                  className="flex-1 bg-transparent text-white text-sm font-mono outline-none placeholder:text-white/20"
                  disabled={phase === "building"}
                />
                <span className="text-white/30 text-xs font-mono">SOL</span>
              </div>
              {/* Quick presets */}
              {[0.1, 0.5, 1, 2].map((preset) => (
                <button
                  key={preset}
                  onClick={() => setSolInput(String(preset))}
                  disabled={phase === "building"}
                  className="text-[11px] font-mono px-2.5 py-1.5 rounded-lg transition-colors"
                  style={{
                    background: solAmount === preset ? "rgba(0,242,255,0.12)" : "rgba(255,255,255,0.04)",
                    color: solAmount === preset ? "#00f2ff" : "#ffffff50",
                    border: `1px solid ${solAmount === preset ? "rgba(0,242,255,0.3)" : "rgba(255,255,255,0.06)"}`,
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Allocation breakdown */}
          {isValid && (
            <div className="mb-4 space-y-1.5">
              <p className="text-[10px] text-white/25 font-mono uppercase tracking-[0.14em] mb-2">
                Allocation breakdown
              </p>
              {allocations.map((a, i) => (
                <div key={a.id} className="flex items-center gap-3">
                  {/* Color dot */}
                  <div
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ background: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }}
                  />
                  {/* Avatar */}
                  <div className="w-5 h-5 rounded-full overflow-hidden flex-shrink-0">
                    {a.creator.avatarUrl ? (
                      <Image src={a.creator.avatarUrl} alt={a.creator.handle} width={20} height={20} className="object-cover w-full h-full" />
                    ) : (
                      <div className="w-full h-full" style={{ background: walletGradient(a.creator.handle) }} />
                    )}
                  </div>
                  <span className="text-xs text-white/60 font-mono flex-1 truncate">
                    @{a.creator.handle}
                  </span>
                  <span className="text-[10px] text-white/30 font-mono">{a.weightPct}%</span>
                  <span className="text-xs text-white font-mono tabular-nums w-20 text-right">
                    {a.allocatedSol.toFixed(4)} SOL
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Error */}
          {globalError && (
            <p className="text-xs text-red-400/70 mb-3">{globalError}</p>
          )}

          {/* Buy button */}
          <button
            onClick={handleBuy}
            disabled={!isValid || phase === "building" || !wallet.connected}
            className="w-full py-3 rounded-xl text-sm font-bold transition-all duration-200 flex items-center justify-center gap-2"
            style={{
              background: isValid && wallet.connected
                ? "rgba(0,242,255,0.12)"
                : "rgba(255,255,255,0.04)",
              color: isValid && wallet.connected ? "#00f2ff" : "#ffffff30",
              border: `1px solid ${isValid && wallet.connected ? "rgba(0,242,255,0.3)" : "rgba(255,255,255,0.06)"}`,
              boxShadow: isValid && wallet.connected ? "0 0 20px rgba(0,242,255,0.1)" : "none",
              cursor: isValid && wallet.connected ? "pointer" : "not-allowed",
            }}
          >
            {phase === "building" ? (
              <>
                <span className="material-symbols-outlined text-[16px] animate-spin" style={{ animationDuration: "1s" }}>
                  progress_activity
                </span>
                Building transactions…
              </>
            ) : !wallet.connected ? (
              <>
                <span className="material-symbols-outlined text-[16px]">account_balance_wallet</span>
                Connect wallet to buy
              </>
            ) : !isValid ? (
              <>
                <span className="material-symbols-outlined text-[16px]">shopping_bag</span>
                Enter an amount
              </>
            ) : (
              <>
                <span className="material-symbols-outlined text-[16px]">bolt</span>
                Buy Bundle — {items.length} creators
                {supportsSignAll ? " · 1 approval" : ` · ${items.length} approvals`}
              </>
            )}
          </button>

          {!wallet.connected && (
            <p className="text-[10px] text-white/25 text-center mt-2">
              Use the connect button in the top bar
            </p>
          )}
        </>
      )}

      {/* ── Executing / Done phase: show progress ── */}
      {(phase === "executing" || phase === "done") && (
        <>
          {/* Sign-all info */}
          {supportsSignAll && results.length > 0 && (
            <div
              className="flex items-center gap-2 mb-3 px-3 py-2 rounded-lg"
              style={{
                background: results.every((r) => r.status !== "pending" && r.status !== "signing")
                  ? "rgba(0,200,83,0.08)"
                  : "rgba(0,242,255,0.06)",
                border: `1px solid ${
                  results.every((r) => r.status !== "pending" && r.status !== "signing")
                    ? "rgba(0,200,83,0.2)"
                    : "rgba(0,242,255,0.15)"
                }`,
              }}
            >
              {results.some((r) => r.status === "signing") ? (
                <>
                  <span className="material-symbols-outlined text-[16px] animate-spin" style={{ color: "#00f2ff", animationDuration: "1s" }}>
                    progress_activity
                  </span>
                  <span className="text-[11px] font-mono" style={{ color: "#00f2ff" }}>
                    Waiting for wallet approval…
                  </span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[16px]" style={{ color: "#00c853" }}>
                    check_circle
                  </span>
                  <span className="text-[11px] font-mono" style={{ color: "#00c853" }}>
                    All transactions signed
                  </span>
                </>
              )}
            </div>
          )}

          {/* Per-creator status rows */}
          <div className="space-y-2 mb-4">
            {results.map((r, i) => (
              <div
                key={r.handle}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all"
                style={{
                  background: r.status === "success"
                    ? "rgba(0,200,83,0.06)"
                    : r.status === "failed"
                    ? "rgba(239,68,68,0.06)"
                    : "rgba(255,255,255,0.03)",
                  border: `1px solid ${
                    r.status === "success"
                      ? "rgba(0,200,83,0.2)"
                      : r.status === "failed"
                      ? "rgba(239,68,68,0.2)"
                      : "rgba(255,255,255,0.06)"
                  }`,
                }}
              >
                {/* Color dot */}
                <div
                  className="w-2 h-2 rounded-full flex-shrink-0"
                  style={{ background: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }}
                />
                {/* Status icon */}
                <StatusIcon status={r.status} />
                {/* Handle */}
                <span className="text-sm font-mono text-white/70 flex-1 truncate">
                  @{r.handle}
                </span>
                {/* SOL amount */}
                <span className="text-xs font-mono text-white/40 tabular-nums">
                  {r.solAmount.toFixed(4)} SOL
                </span>
                {/* Status label */}
                <span
                  className="text-[10px] font-mono w-20 text-right"
                  style={{
                    color:
                      r.status === "success" ? "#00c853" :
                      r.status === "failed" ? "#ef4444" :
                      r.status === "pending" ? "#ffffff30" :
                      "#00f2ff",
                  }}
                >
                  {r.status === "success" ? "Confirmed" :
                   r.status === "failed" ? "Failed" :
                   r.status === "pending" ? "Waiting" :
                   r.status === "signing" ? "Signing…" :
                   r.status === "sending" ? "Sending…" :
                   "Confirming…"}
                </span>
                {/* TX link */}
                {r.signature && (
                  <a
                    href={`https://solscan.io/tx/${r.signature}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-shrink-0"
                    title="View on Solscan"
                  >
                    <span className="material-symbols-outlined text-[14px] text-white/20 hover:text-neon-cyan transition-colors">
                      open_in_new
                    </span>
                  </a>
                )}
              </div>
            ))}
          </div>

          {/* Summary & action */}
          {phase === "done" && (
            <div
              className="flex items-center justify-between gap-4 px-3 py-2.5 rounded-xl mb-3"
              style={{
                background: failCount === 0
                  ? "rgba(0,200,83,0.06)"
                  : successCount === 0
                  ? "rgba(239,68,68,0.06)"
                  : "rgba(251,191,36,0.06)",
                border: `1px solid ${
                  failCount === 0
                    ? "rgba(0,200,83,0.2)"
                    : successCount === 0
                    ? "rgba(239,68,68,0.2)"
                    : "rgba(251,191,36,0.2)"
                }`,
              }}
            >
              <div>
                <p
                  className="text-sm font-bold"
                  style={{
                    color: failCount === 0 ? "#00c853" : successCount === 0 ? "#ef4444" : "#fbbf24",
                  }}
                >
                  {failCount === 0
                    ? `Bundle purchased! ${successCount} / ${results.length} confirmed`
                    : successCount === 0
                    ? "All transactions failed"
                    : `Partial: ${successCount} / ${results.length} confirmed`}
                </p>
                {failCount > 0 && successCount > 0 && (
                  <p className="text-[11px] text-white/35 mt-0.5">
                    {failCount} creator{failCount > 1 ? "s" : ""} failed — try buying individually
                  </p>
                )}
              </div>
              <button
                onClick={reset}
                className="text-[11px] font-mono px-3 py-1.5 rounded-lg transition-colors"
                style={{
                  background: "rgba(255,255,255,0.06)",
                  color: "#ffffff70",
                  border: "1px solid rgba(255,255,255,0.1)",
                }}
              >
                Buy again
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function BundleDetailPage({ params }: { params: { slug: string } }) {
  const { slug } = params;
  const { bundle, loading, error } = useBundle(slug);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-4">
        {[80, 56, 200].map((h, i) => (
          <div
            key={i}
            className="rounded-2xl animate-pulse"
            style={{ height: h, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)" }}
          />
        ))}
      </div>
    );
  }

  if (error || !bundle) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-10">
        <div
          className="rounded-2xl p-8 text-center"
          style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)" }}
        >
          <p className="text-red-400/70 text-sm">{error ?? "Bundle not found"}</p>
          <Link href="/bundles" className="text-neon-cyan text-sm mt-4 inline-block hover:underline">
            ← Back to Bundles
          </Link>
        </div>
      </div>
    );
  }

  const isPos = bundle.performance24h >= 0;
  const typeMeta = bundle.type === "PERFORMANCE"
    ? { color: "#00f2ff", label: "Performance Bundle" }
    : { color: "#8B5CF6", label: "Category Bundle" };

  // Only include creators that have a token mint (tradeable on v2 AMM)
  const buyableItems = bundle.items.filter((i) => i.creator.tokenMint);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

      {/* Back link */}
      <Link
        href="/bundles"
        className="inline-flex items-center gap-1.5 text-white/35 hover:text-white/70 text-sm mb-6 transition-colors"
      >
        <span className="material-symbols-outlined text-[14px]">arrow_back</span>
        All Bundles
      </Link>

      {/* Hero card */}
      <div
        className="relative rounded-2xl p-6 mb-6 overflow-hidden"
        style={{
          background: "rgba(11,14,20,0.95)",
          border: `1px solid ${typeMeta.color}28`,
          boxShadow: `0 0 40px ${typeMeta.color}0c, 0 0 0 1px ${typeMeta.color}15`,
        }}
      >
        {/* Background glow */}
        <div
          className="absolute -top-16 -right-16 w-48 h-48 rounded-full blur-3xl pointer-events-none"
          style={{ background: `${typeMeta.color}10` }}
        />
        <div
          className="absolute -bottom-12 -left-12 w-36 h-36 rounded-full blur-3xl pointer-events-none"
          style={{ background: "rgba(139,92,246,0.08)" }}
        />

        <div className="relative z-10">
          {/* Type badge */}
          <span
            className="inline-block text-[9px] font-bold uppercase tracking-[0.18em] px-2.5 py-1 rounded-full font-mono mb-3"
            style={{
              color: typeMeta.color,
              background: `${typeMeta.color}15`,
              border: `1px solid ${typeMeta.color}30`,
            }}
          >
            {typeMeta.label}
          </span>

          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h1 className="text-2xl font-black text-white mb-1">{bundle.name}</h1>
              <p className="text-sm text-white/40 max-w-sm leading-relaxed">{bundle.description}</p>
            </div>

            {/* Big performance stat */}
            <div
              className="rounded-xl px-5 py-3 text-center flex-shrink-0"
              style={{
                background: isPos ? "rgba(0,200,83,0.06)" : "rgba(239,68,68,0.06)",
                border: `1px solid ${isPos ? "rgba(0,200,83,0.2)" : "rgba(239,68,68,0.2)"}`,
              }}
            >
              <p
                className="text-2xl font-black font-mono tabular-nums"
                style={{ color: isPos ? "#00c853" : "#ef4444" }}
              >
                {isPos ? "+" : ""}{bundle.performance24h.toFixed(1)}%
              </p>
              <p className="text-[10px] text-white/30 font-mono uppercase tracking-wider mt-0.5">24h avg</p>
            </div>
          </div>

          {/* Composition bar */}
          {bundle.items.length > 0 && (
            <div className="mt-5">
              <p className="text-[10px] text-white/25 font-mono uppercase tracking-[0.14em] mb-2">
                Equal Weight Composition
              </p>
              <CompositionBar items={bundle.items} />
              <div className="flex items-center gap-4 mt-2 flex-wrap">
                {bundle.items.map((item, i) => (
                  <div key={item.id} className="flex items-center gap-1.5">
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ background: SEGMENT_COLORS[i % SEGMENT_COLORS.length] }}
                    />
                    <span className="text-[10px] text-white/35 font-mono">@{item.creator.handle}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Meta row */}
          <div className="flex items-center gap-4 mt-4 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[14px] text-white/25">people</span>
              <span className="text-[11px] text-white/35 font-mono">{bundle.items.length} creators</span>
            </div>
            {bundle.refreshedAt && (
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[14px] text-white/25">refresh</span>
                <span className="text-[11px] text-white/35 font-mono">
                  Updated {new Date(bundle.refreshedAt).toLocaleDateString()}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Buy Panel — only if there are tradeable creators */}
      {buyableItems.length > 0 && <BuyPanel items={buyableItems} />}

      {/* Non-tradeable warning */}
      {buyableItems.length < bundle.items.length && bundle.items.length > 0 && (
        <div
          className="rounded-xl px-4 py-3 mb-6 flex items-center gap-2"
          style={{ background: "rgba(251,191,36,0.05)", border: "1px solid rgba(251,191,36,0.15)" }}
        >
          <span className="material-symbols-outlined text-[16px] text-amber-400/60">info</span>
          <p className="text-[11px] text-amber-400/60">
            {bundle.items.length - buyableItems.length} creator{bundle.items.length - buyableItems.length > 1 ? "s" : ""} in this bundle
            {bundle.items.length - buyableItems.length > 1 ? " are" : " is"} not yet tradeable and will be skipped.
          </p>
        </div>
      )}

      {/* Column headers */}
      {bundle.items.length > 0 && (
        <>
          <div className="grid grid-cols-[28px_40px_1fr_auto] sm:grid-cols-[28px_40px_1fr_auto_auto_auto_auto] gap-4 px-4 mb-2">
            <span />
            <span />
            <span className="text-[10px] text-white/25 font-mono uppercase tracking-[0.12em]">Creator</span>
            <span className="text-[10px] text-white/25 font-mono uppercase tracking-[0.12em] hidden sm:block text-right">Weight</span>
            <span className="text-[10px] text-white/25 font-mono uppercase tracking-[0.12em] hidden md:block text-right">Price</span>
            <span className="text-[10px] text-white/25 font-mono uppercase tracking-[0.12em] hidden lg:block text-right">Mkt Cap</span>
            <span className="text-[10px] text-white/25 font-mono uppercase tracking-[0.12em] text-right">24h</span>
          </div>

          {/* Creator rows */}
          <div className="space-y-2">
            {bundle.items.map((item, i) => (
              <CreatorRow key={item.id} item={item} index={i} />
            ))}
          </div>
        </>
      )}

      {bundle.items.length === 0 && (
        <div
          className="rounded-2xl p-10 text-center"
          style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}
        >
          <span className="material-symbols-outlined text-3xl text-white/15 block mb-2">hourglass_empty</span>
          <p className="text-white/25 text-sm">No creators in this bundle yet.</p>
          <p className="text-white/15 text-xs mt-1">Bundles populate automatically as more creators get listed.</p>
        </div>
      )}
    </div>
  );
}
