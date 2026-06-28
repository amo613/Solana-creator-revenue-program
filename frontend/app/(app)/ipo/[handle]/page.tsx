"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { useCreator, useTradingStats, useCountdown } from "@/lib/hooks";
import { usePrivy } from "@privy-io/react-auth";
import { formatSOL, formatNumber, shortenAddress } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import { solscanTxUrl } from "@/lib/explorer";
import { sendBuyPresaleTx, sendBuyPresaleTxV2, fetchPresaleRemainingV2, sendRefundPresaleTxV2 } from "@/lib/solana/buyPresale";
import { useTradeEffect } from "@/components/TradeSuccessEffect";

function InputWithFocusBorder({ value, onChange, placeholder, min }: {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  min?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <input
      type="number"
      value={value}
      onChange={onChange}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      min={min}
      className="w-full rounded-xl px-4 py-3.5 text-xl font-mono text-white outline-none transition-all"
      style={{
        background: "rgba(0,0,0,0.3)",
        border: focused ? "1px solid rgba(210,255,58,0.4)" : "1px solid rgba(255,255,255,0.08)",
        boxShadow: focused ? "0 0 16px rgba(210,255,58,0.08)" : "none",
      }}
    />
  );
}

interface LiveEntry {
  key: string;
  wallet: string;
  amount: string;
  isBuy: boolean;
  timestamp: Date;
}

export default function IpoParticipationPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading } = useCreator(params?.handle ?? "");
  const { data: stats } = useTradingStats(creator?.tokenMint ?? null);
  const wallet = useWallet();
  const { connected } = wallet;
  const { connection } = useConnection();
  const { login: privyLogin } = usePrivy();
  const [amount, setAmount] = useState("");
  const [buying, setBuying] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSig, setTxSig] = useState<string | null>(null);
  const countdownText = useCountdown(creator?.ipoEndAt);
  const { trigger: triggerEffect, portal: tradePortal } = useTradeEffect();
  const [livePresaleSold, setLivePresaleSold] = useState<number | null>(null);
  const [liveEntries, setLiveEntries] = useState<LiveEntry[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  // ── Failed-IPO refund (NEW-IPO.md) ─────────────────────────────────────────
  const [refundBalance, setRefundBalance] = useState<number>(0);
  const [refunding, setRefunding] = useState(false);

  useEffect(() => {
    if (creator?.status !== "IPO_FAILED" || !creator.tokenMint || !wallet.publicKey) return;
    let cancelled = false;
    (async () => {
      try {
        const ata = getAssociatedTokenAddressSync(
          new PublicKey(creator.tokenMint!),
          wallet.publicKey!,
          true,
          TOKEN_2022_PROGRAM_ID
        );
        const bal = await connection.getTokenAccountBalance(ata);
        if (!cancelled) setRefundBalance(Number(bal.value.amount));
      } catch {
        if (!cancelled) setRefundBalance(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creator?.status, creator?.tokenMint, wallet.publicKey, connection]);

  async function handleClaimRefund() {
    if (!creator?.tokenMint || refundBalance <= 0) return;
    setRefunding(true);
    setTxError(null);
    try {
      const sig = await sendRefundPresaleTxV2(connection, wallet, creator.tokenMint, refundBalance);
      setTxSig(sig);
      setRefundBalance(0);
    } catch (e: any) {
      setTxError(e?.message ?? "Refund failed");
    } finally {
      setRefunding(false);
    }
  }

  useEffect(() => {
    if (!creator?.tokenMint) return;
    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");
    let destroyed = false;

    function connect() {
      if (destroyed) return;
      const ws = new WebSocket(`${WS_BASE}/api/trading/ws/${creator!.tokenMint}`);
      wsRef.current = ws;
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.presaleSharesSold != null) {
            setLivePresaleSold(Number(msg.presaleSharesSold));
          }
          if (msg.lastTrade) {
            const entry: LiveEntry = {
              key: `${msg.lastTrade.wallet}-${msg.lastTrade.timestamp}`,
              wallet: msg.lastTrade.wallet,
              amount: msg.lastTrade.amount,
              isBuy: msg.lastTrade.isBuy,
              timestamp: new Date(msg.lastTrade.timestamp),
            };
            setLiveEntries((prev) => {
              if (prev.length > 0 && prev[0].key === entry.key) return prev;
              return [entry, ...prev].slice(0, 8);
            });
          }
        } catch { /* ignore */ }
      };
      ws.onclose = () => { if (!destroyed) setTimeout(connect, 5000); };
      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      destroyed = true;
      wsRef.current?.close();
    };
  }, [creator?.tokenMint]);

  async function handleBuy() {
    if (!creator?.tokenMint || !connected || !wallet.publicKey || !wallet.signTransaction || !wallet.sendTransaction) return;
    const numShares = parseInt(amount, 10) || 0;
    if (numShares <= 0) { setTxError("Enter a valid number of shares (minimum 1)"); return; }
    setTxError(null); setTxSig(null); setBuying(true);
    try {
      // Fetch on-chain remaining to avoid stale-DB errors
      if (creator.marketProgramVersion === "v2") {
        const { remaining: onChainRemaining } = await fetchPresaleRemainingV2(connection, creator.tokenMint);
        if (numShares > onChainRemaining) {
          setTxError(`Only ${onChainRemaining.toLocaleString()} shares available on-chain. Enter a lower amount.`);
          setBuying(false);
          // Also update the displayed remaining so MAX button is correct next time
          setLivePresaleSold(Number(creator.offeredShares ?? 0) - onChainRemaining);
          return;
        }
      } else if (remainingShares > 0 && numShares > remainingShares) {
        setTxError(`Only ${remainingShares.toLocaleString()} shares remaining. Enter a lower amount.`);
        setBuying(false);
        return;
      }
      const sig = creator.marketProgramVersion === "v2"
        ? await sendBuyPresaleTxV2(connection, wallet, creator.tokenMint, numShares)
        : await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
      setTxSig(sig);
      setAmount("");
      triggerEffect("buy", `✅ +${formatNumber(numShares)} Shares confirmed`, sig);
    } catch (e: any) {
      setTxError(e?.message || String(e));
    } finally {
      setBuying(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="animate-pulse space-y-4">
          <div className="h-6 rounded w-32 mb-6" style={{ background: "var(--bg-2)" }} />
          <div className="h-56 rounded-2xl" style={{ background: "var(--bg-2)" }} />
          <div className="h-72 rounded-2xl" style={{ background: "var(--bg-2)" }} />
        </div>
      </div>
    );
  }

  if (!creator) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="panel rounded-2xl text-center py-12 border-red-500/20">
          <p className="text-red-400 mb-4">Creator not found</p>
          <Link href="/ipo" className="text-sm transition-colors" style={{ color: "var(--lime)" }}>← Back to IPOs</Link>
        </div>
      </div>
    );
  }

  const pricePerShare = creator.ipoPricePerShareLamports ? Number(creator.ipoPricePerShareLamports) : 0;
  const shares = parseInt(amount) || 0;
  const costLamports = shares * pricePerShare;
  const feeLamports = Math.floor(costLamports * 0.01);

  const soldCount = livePresaleSold ?? stats?.presaleSharesSold ?? 0;
  const remainingShares = creator?.offeredShares != null
    ? Math.max(0, Number(creator.offeredShares) - soldCount)
    : 0;
  const progressPct = creator?.offeredShares != null && Number(creator.offeredShares) > 0
    ? Math.min(100, (soldCount / Number(creator.offeredShares)) * 100)
    : 0;

  return (
    <>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Back */}
        <Link
          href="/ipo"
          className="inline-flex items-center gap-1.5 text-sm mb-6 transition-colors"
          style={{ color: "var(--ink-2)" }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink-0)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-2)")}
        >
          ← Back to IPO Launchpad
        </Link>

        {/* Hero banner */}
        <div
          className="rounded-2xl relative overflow-hidden mb-5"
          style={{ border: "1px solid rgba(210,255,58,0.2)" }}
        >
          {/* Background layers */}
          <div className="absolute inset-0 pointer-events-none">
            <div
              className="absolute inset-0"
              style={{ background: "linear-gradient(135deg, rgba(210,255,58,0.07) 0%, rgba(210,255,58,0.03) 50%, transparent 100%)" }}
            />
            <div
              className="absolute inset-0"
              style={{ background: "rgba(7,8,10,0.80)", backdropFilter: "blur(24px)" }}
            />
            <div
              className="absolute -top-16 -left-16 w-56 h-56 rounded-full"
              style={{ background: "radial-gradient(circle, rgba(210,255,58,0.10) 0%, transparent 70%)" }}
            />
            <div
              className="absolute -bottom-10 -right-10 w-48 h-48 rounded-full"
              style={{ background: "radial-gradient(circle, rgba(210,255,58,0.05) 0%, transparent 70%)" }}
            />
          </div>

          {/* Top accent line */}
          <div
            className="h-[2px] w-full"
            style={{ background: "linear-gradient(90deg, var(--lime), rgba(210,255,58,0.4), transparent)" }}
          />

          <div className="relative z-10 p-6">
            <div className="flex flex-col sm:flex-row items-start gap-5">
              {/* Avatar */}
              <div className="flex-shrink-0">
                <div
                  className="h-[72px] w-[72px] rounded-full p-[2.5px]"
                  style={{ background: "linear-gradient(135deg, var(--lime), rgba(210,255,58,0.5))", boxShadow: "0 0 28px rgba(210,255,58,0.25)" }}
                >
                  <div className="h-full w-full rounded-full bg-[#07080a] flex items-center justify-center">
                    {creator.avatarUrl ? (
                      <Image
                        src={creator.avatarUrl}
                        alt={creator.displayName}
                        width={72} height={72}
                        className="h-full w-full rounded-full object-cover"
                        unoptimized
                      />
                    ) : (
                      <span className="text-white font-black text-2xl">
                        {(creator.handle ?? "")[0]?.toUpperCase() || "?"}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Name + handle */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">{creator.displayName}</h1>
                  <StatusBadge status={creator.status} />
                </div>
                <p className="text-sm font-mono mb-1" style={{ color: "var(--ink-2)" }}>@{creator.handle}</p>
                <p
                  className="text-[10px] font-bold uppercase tracking-widest"
                  style={{ color: "rgba(210,255,58,0.6)" }}
                >
                  Fixed Price — IPO Sale
                </p>
              </div>

              {/* Price */}
              <div className="sm:text-right flex-shrink-0">
                <div className="text-[10px] font-bold uppercase tracking-widest mb-0.5" style={{ color: "var(--ink-3)" }}>Price / Share</div>
                <div
                  className="text-2xl font-black font-mono leading-none"
                  style={{ color: "var(--lime)", textShadow: "0 0 20px rgba(210,255,58,0.3)" }}
                >
                  {pricePerShare > 0 ? formatSOL(pricePerShare) : "—"}
                </div>
                <div className="text-[10px] mt-0.5" style={{ color: "var(--ink-3)" }}>SOL</div>
              </div>
            </div>
          </div>

          {/* Stats bar */}
          <div className="relative z-10 border-t" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-x" style={{ borderColor: "rgba(255,255,255,0.06)" }}>
              {[
                { label: "Total Shares", value: creator.offeredShares ? formatNumber(creator.offeredShares) : "—" },
                { label: "Float", value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—" },
                { label: "Ends In", value: countdownText || "—" },
                { label: "Sold", value: `${Math.round(progressPct)}%` },
              ].map(({ label, value }, i) => (
                <div key={label} className="px-5 py-3.5 text-center" style={i > 0 ? { borderLeft: "1px solid rgba(255,255,255,0.06)" } : {}}>
                  <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>{label}</div>
                  <div className="text-sm font-black font-mono text-white">{value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Progress bar with 70% soft-cap marker */}
          <div className="relative z-10 px-6 pb-6 pt-3">
            <div className="relative">
              <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--bg-3)" }}>
                <div
                  className="h-full rounded-full transition-all duration-700"
                  style={{
                    width: `${progressPct}%`,
                    background: "var(--lime)",
                    boxShadow: "0 0 10px rgba(210,255,58,0.4)",
                  }}
                />
              </div>
              {/* Soft-cap tick at 70% — the line a presale must cross to list */}
              <div
                className="absolute top-0 h-2 w-0.5 -translate-x-1/2 rounded-full"
                style={{ left: "70%", background: progressPct >= 70 ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.55)" }}
              />
              <div
                className="absolute -translate-x-1/2 text-[8px] font-bold uppercase tracking-wider whitespace-nowrap"
                style={{ left: "70%", top: "10px", color: progressPct >= 70 ? "var(--lime)" : "var(--ink-3)" }}
              >
                soft cap
              </div>
            </div>
          </div>
        </div>

        {/* Buy panel */}
        <div className="panel rounded-2xl overflow-hidden">
          <div
            className="px-6 py-4 border-b flex items-center justify-between"
            style={{ background: "rgba(0,0,0,0.25)", borderColor: "rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center gap-2">
              <div
                className="w-1.5 h-4 rounded-full"
                style={{ background: "var(--lime)", boxShadow: "0 0 8px rgba(210,255,58,0.5)" }}
              />
              <h2 className="font-bold text-base text-white tracking-tight">Buy IPO Shares</h2>
            </div>
            <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>
              {creator.handle ? `$${creator.handle.toUpperCase().slice(0, 6)}` : "TOKEN"}
            </span>
          </div>

          <div className="p-6">
            {creator.status === "IPO_FAILED" ? (
              <div className="text-center py-8 space-y-4">
                <div
                  className="w-12 h-12 rounded-full mx-auto flex items-center justify-center"
                  style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}
                >
                  <span className="material-symbols-outlined text-xl text-red-400">undo</span>
                </div>
                <div>
                  <p className="text-sm font-bold text-white mb-1">IPO didn’t reach its minimum</p>
                  <p className="text-xs leading-relaxed" style={{ color: "var(--ink-2)" }}>
                    This presale fell short of the 70% soft cap and was cancelled — no payout, no
                    listing. You can claim your invested SOL back (~99%; the 1% token fee from your
                    purchase isn’t recoverable).
                  </p>
                </div>
                {!connected ? (
                  <div>
                    <p className="text-xs font-semibold mb-2" style={{ color: "var(--ink-3)" }}>
                      Connect your wallet to claim your refund.
                    </p>
                    <button
                      onClick={() => privyLogin()}
                      className="px-4 py-2 rounded-lg text-xs font-bold transition-all"
                      style={{ background: "var(--lime)", color: "#07080a" }}
                    >
                      Connect Wallet
                    </button>
                  </div>
                ) : refundBalance <= 0 ? (
                  <p className="text-xs font-semibold" style={{ color: "var(--ink-3)" }}>
                    No refundable shares found for this wallet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <button
                      onClick={handleClaimRefund}
                      disabled={refunding}
                      className="w-full py-3 rounded-xl font-bold transition-all disabled:opacity-50"
                      style={{ background: "var(--lime)", color: "#000" }}
                    >
                      {refunding
                        ? "Claiming…"
                        : `Claim refund · ~${((refundBalance * Number(creator?.ipoPricePerShareLamports ?? 0)) / 1e9).toFixed(4)} SOL`}
                    </button>
                    <p className="text-[10px]" style={{ color: "var(--ink-3)" }}>
                      Returns {refundBalance.toLocaleString()} shares
                    </p>
                  </div>
                )}
                {txError && <p className="text-xs text-red-400">{txError}</p>}
                {txSig && (
                  <a
                    href={solscanTxUrl(txSig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block text-xs underline"
                    style={{ color: "var(--lime)" }}
                  >
                    View transaction →
                  </a>
                )}
              </div>
            ) : creator.status !== "IPO_ACTIVE" ? (
              <div className="text-center py-10">
                <div
                  className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
                  style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}
                >
                  <span className="material-symbols-outlined text-xl" style={{ color: "var(--ink-2)" }}>schedule</span>
                </div>
                <p className="text-sm" style={{ color: "var(--ink-2)" }}>IPO is not currently active</p>
              </div>
            ) : !connected ? (
              <div className="text-center py-10">
                <div
                  className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
                  style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}
                >
                  <span className="material-symbols-outlined text-xl" style={{ color: "var(--lime)" }}>account_balance_wallet</span>
                </div>
                <p className="text-sm mb-3" style={{ color: "var(--ink-2)" }}>Connect your wallet to participate</p>
                <button
                  onClick={() => privyLogin()}
                  className="px-5 py-2.5 rounded-lg text-sm font-bold transition-all"
                  style={{ background: "var(--lime)", color: "#07080a" }}
                >
                  Connect Wallet
                </button>
              </div>
            ) : remainingShares === 0 ? (
              <div className="text-center py-10">
                <div
                  className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
                  style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}
                >
                  <span className="material-symbols-outlined text-xl text-red-400">sell</span>
                </div>
                <p className="text-sm font-bold text-white mb-1">Sold Out</p>
                <p className="text-xs" style={{ color: "var(--ink-2)" }}>All shares have been allocated. Trading begins shortly on the AMM.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      className="block text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: "var(--ink-2)" }}
                    >
                      Number of Shares
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono" style={{ color: "var(--lime)" }}>
                        {remainingShares.toLocaleString()} remaining
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          if (creator?.marketProgramVersion === "v2" && creator?.tokenMint) {
                            try {
                              const { remaining } = await fetchPresaleRemainingV2(connection, creator.tokenMint);
                              setLivePresaleSold(Number(creator.offeredShares ?? 0) - remaining);
                              setAmount(String(remaining));
                            } catch {
                              setAmount(String(remainingShares));
                            }
                          } else {
                            setAmount(String(remainingShares));
                          }
                        }}
                        className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded transition-all"
                        style={{
                          background: "rgba(210,255,58,0.1)",
                          border: "1px solid rgba(210,255,58,0.25)",
                          color: "var(--lime)",
                        }}
                      >
                        MAX
                      </button>
                    </div>
                  </div>
                  <div className="relative">
                    <InputWithFocusBorder
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="e.g. 100,000"
                      min="1"
                    />
                    <span
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold uppercase tracking-wider"
                      style={{ color: "var(--ink-3)" }}
                    >
                      SHARES
                    </span>
                  </div>
                  {shares > remainingShares && (
                    <p className="text-[11px] mt-1.5 text-red-400">
                      Exceeds available supply — max {remainingShares.toLocaleString()} shares
                    </p>
                  )}
                </div>

                {shares > 0 && (
                  <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--line-1)" }}>
                    <div
                      className="px-4 py-2 border-b"
                      style={{ background: "rgba(0,0,0,0.2)", borderColor: "rgba(255,255,255,0.05)" }}
                    >
                      <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Order Summary</span>
                    </div>
                    <div className="px-4 py-3 space-y-2">
                      {[
                        { label: "Shares", value: formatNumber(shares) },
                        { label: "Price per share", value: `${formatSOL(pricePerShare)} SOL` },
                        { label: "Subtotal", value: `${formatSOL(costLamports)} SOL` },
                        { label: "Platform fee (1%)", value: `${formatSOL(feeLamports)} SOL` },
                      ].map(({ label, value }) => (
                        <div key={label} className="flex items-center justify-between text-sm">
                          <span style={{ color: "var(--ink-2)" }}>{label}</span>
                          <span className="font-mono" style={{ color: "var(--ink-1)" }}>{value}</span>
                        </div>
                      ))}
                      <div
                        className="flex items-center justify-between pt-2 border-t"
                        style={{ borderColor: "rgba(255,255,255,0.08)" }}
                      >
                        <span className="font-bold text-white text-sm">You pay</span>
                        <span
                          className="font-black font-mono text-lg"
                          style={{ color: "var(--lime)", textShadow: "0 0 12px rgba(210,255,58,0.25)" }}
                        >
                          {formatSOL(costLamports + feeLamports)} SOL
                        </span>
                      </div>
                      <p className="text-[10px]" style={{ color: "var(--ink-3)" }}>+ network gas fees (paid at tx time)</p>
                    </div>
                  </div>
                )}

                {txError && (
                  <div
                    className="rounded-xl p-3 text-sm text-red-400"
                    style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}
                  >
                    {txError}
                  </div>
                )}
                {txSig && (
                  <div
                    className="rounded-xl p-3 text-sm"
                    style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime)" }}
                  >
                    Transaction sent!{" "}
                    <a
                      href={solscanTxUrl(txSig)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline opacity-70 hover:opacity-100"
                    >
                      View on Solscan
                    </a>
                  </div>
                )}

                <button
                  type="button"
                  disabled={shares <= 0 || buying}
                  onClick={handleBuy}
                  className="w-full py-4 rounded-xl font-black text-base tracking-wide transition-all disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.94] active:transition-none"
                  style={{
                    background: "var(--lime)",
                    color: "#07080a",
                    boxShadow: shares > 0 && !buying ? "0 0 24px rgba(210,255,58,0.35)" : "none",
                  }}
                >
                  {buying ? "Processing…" : shares > 0 ? `Buy ${formatNumber(shares)} Shares` : "Enter share amount"}
                </button>

                <p className="text-[10px] text-center" style={{ color: "var(--ink-3)" }}>
                  1% platform fee + network gas. Shares are SPL Token-2022 tokens on Solana.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Live Activity Feed */}
        {liveEntries.length > 0 && (
          <div className="rounded-2xl overflow-hidden mt-5" style={{ border: "1px solid var(--line-1)" }}>
            <div
              className="px-5 py-3 border-b flex items-center gap-2"
              style={{ background: "rgba(0,0,0,0.25)", borderColor: "rgba(255,255,255,0.06)" }}
            >
              <span className="relative flex h-2 w-2">
                <span
                  className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                  style={{ background: "var(--lime)" }}
                />
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{ background: "var(--lime)" }}
                />
              </span>
              <span className="text-[11px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-2)" }}>Live Activity</span>
            </div>
            <div className="divide-y" style={{ borderColor: "rgba(255,255,255,0.04)" }}>
              {liveEntries.map((entry, i) => (
                <div
                  key={entry.key}
                  className="flex items-center gap-3 px-5 py-2.5"
                  style={{
                    background: i === 0 ? "rgba(210,255,58,0.03)" : "transparent",
                    opacity: 1 - i * 0.06,
                    borderTop: i > 0 ? "1px solid rgba(255,255,255,0.04)" : "none",
                  }}
                >
                  <span
                    className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded flex-shrink-0"
                    style={{
                      background: "rgba(210,255,58,0.10)",
                      border: "1px solid rgba(210,255,58,0.25)",
                      color: "var(--lime)",
                    }}
                  >
                    BUY
                  </span>
                  <span className="font-mono text-[11px] flex-shrink-0" style={{ color: "var(--ink-2)" }}>
                    {shortenAddress(entry.wallet, 4)}
                  </span>
                  <span className="font-mono text-sm font-bold text-white flex-1">
                    +{formatNumber(Number(entry.amount))}
                    <span className="font-normal text-[10px] ml-1" style={{ color: "var(--ink-2)" }}>shares</span>
                  </span>
                  <span className="text-[10px] flex-shrink-0 font-mono" style={{ color: "var(--ink-3)" }}>
                    {entry.timestamp.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {tradePortal}
    </>
  );
}
