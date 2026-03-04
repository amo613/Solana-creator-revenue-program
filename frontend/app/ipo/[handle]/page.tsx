"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useCreator, useTradingStats, useCountdown } from "@/lib/hooks";
import { useAuth } from "@/lib/hooks";
import { formatSOL, formatNumber } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import { solscanTxUrl } from "@/lib/explorer";
import { sendBuyPresaleTx } from "@/lib/solana/buyPresale";
import { useTradeEffect } from "@/components/TradeSuccessEffect";

export default function IpoParticipationPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading, error } = useCreator(params?.handle ?? "");
  const { data: stats } = useTradingStats(creator?.tokenMint ?? null);
  const wallet = useWallet();
  const { publicKey, connected } = wallet;
  const { connection } = useConnection();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [amount, setAmount] = useState("");
  const [buying, setBuying] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txSig, setTxSig] = useState<string | null>(null);
  const countdownText = useCountdown(creator?.ipoEndAt);
  const { trigger: triggerEffect, portal: tradePortal } = useTradeEffect();

  async function handleBuy() {
    if (!creator?.tokenMint || !connected || !wallet.publicKey || !wallet.signTransaction || !wallet.sendTransaction) return;
    const numShares = parseInt(amount, 10) || 0;
    if (numShares <= 0) {
      setTxError("Enter a valid number of shares (minimum 1)");
      return;
    }
    if (creator.offeredShares && numShares > Number(creator.offeredShares)) {
      setTxError(`Cannot buy more than ${Number(creator.offeredShares).toLocaleString()} offered shares`);
      return;
    }
    setTxError(null);
    setTxSig(null);
    setBuying(true);
    try {
      const sig = await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
      setTxSig(sig);
      setAmount("");
      // 🎉 Visual + sound effect on confirmed buy
      triggerEffect(
        "buy",
        `✅ +${formatNumber(numShares)} Shares confirmed`,
        sig
      );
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
          <div className="h-8 bg-white/10 rounded w-48" />
          <div className="h-64 bg-white/5 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!creator) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <p className="text-red-400 mb-2">Creator not found</p>
          <Link href="/ipo" className="text-primary-400 hover:underline">
            Back to IPOs
          </Link>
        </div>
      </div>
    );
  }

  const pricePerShare = creator.ipoPricePerShareLamports
    ? Number(creator.ipoPricePerShareLamports)
    : 0;
  const shares = parseInt(amount) || 0;
  const costLamports = shares * pricePerShare;

  return (
    <>
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <Link
          href="/ipo"
          className="text-white/50 hover:text-white text-sm mb-4 inline-block"
        >
          &larr; Back to IPOs
        </Link>

        <div className="card mb-6">
          <div className="flex items-center gap-4 mb-6">
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-green-500 to-primary-500 flex items-center justify-center text-2xl font-bold">
              {(creator.handle ?? "")[0]?.toUpperCase() || "?"}
            </div>
            <div>
              <h1 className="text-2xl font-bold">{creator.displayName}</h1>
              <p className="text-white/50">@{creator.handle}</p>
            </div>
            <div className="ml-auto">
              <StatusBadge status={creator.status} />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-lg font-bold">
                {pricePerShare > 0 ? formatSOL(pricePerShare) : "—"}
              </div>
              <div className="text-xs text-white/40">SOL / Share</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-lg font-bold">
                {creator.offeredShares
                  ? formatNumber(creator.offeredShares)
                  : "—"}
              </div>
              <div className="text-xs text-white/40">Total Shares</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-lg font-bold">{creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}</div>
              <div className="text-xs text-white/40">Offered</div>
            </div>
            <div className="bg-white/5 rounded-lg p-3">
              <div className="text-lg font-bold">
                {countdownText}
              </div>
              <div className="text-xs text-white/40">Remaining</div>
            </div>
          </div>

          {/* Progress bar: real sales data (share of offered shares sold) */}
          <div className="mt-6">
            <div className="flex justify-between text-sm text-white/40 mb-1">
              <span>IPO Progress</span>
              <span>
                {stats?.presaleSharesSold != null &&
                  creator?.offeredShares != null &&
                  Number(creator.offeredShares) > 0
                  ? `${Math.round(
                    (Number(stats.presaleSharesSold) / Number(creator.offeredShares)) * 100
                  )}% sold`
                  : "—"}
              </span>
            </div>
            <div className="bg-white/5 rounded-full h-3 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-green-500 to-primary-500 rounded-full transition-all"
                style={{
                  width: `${stats?.presaleSharesSold != null &&
                      creator?.offeredShares != null &&
                      Number(creator.offeredShares) > 0
                      ? Math.min(
                        100,
                        (Number(stats.presaleSharesSold) / Number(creator.offeredShares)) * 100
                      )
                      : 0
                    }%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Buy Form */}
        <div className="card">
          <h2 className="text-xl font-semibold mb-6">Buy IPO Shares</h2>

          {creator.status !== "IPO_ACTIVE" ? (
            <div className="text-center py-8 text-white/40">
              IPO is not currently active
            </div>
          ) : !connected ? (
            <div className="text-center py-8">
              <p className="text-white/40 mb-4">
                Connect your wallet to participate
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="text-sm text-white/50 mb-1 block">
                  Number of shares
                </label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 100000"
                  className="input text-lg"
                  min="1"
                />
              </div>

              {shares > 0 && (
                <div className="bg-white/5 rounded-lg p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-white/50">Shares</span>
                    <span>{formatNumber(shares)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/50">Price per share</span>
                    <span>{formatSOL(pricePerShare)} SOL</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/50">Subtotal</span>
                    <span>{formatSOL(costLamports)} SOL</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-white/50">Platform fee (1%)</span>
                    <span>{formatSOL(Math.floor(Number(costLamports) * 0.01))} SOL</span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2 text-base font-semibold">
                    <span>You pay</span>
                    <span>{formatSOL(costLamports + Math.floor(costLamports * 0.01))} SOL</span>
                  </div>
                  <p className="text-xs text-white/40 pt-1">
                    + network gas fees (paid by you when you submit the transaction)
                  </p>
                </div>
              )}

              {txError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                  {txError}
                </div>
              )}
              {txSig && (
                <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/20 text-green-400 text-sm">
                  Transaction sent!{" "}
                  <a
                    href={solscanTxUrl(txSig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    View on Solscan
                  </a>
                </div>
              )}
              <button
                type="button"
                disabled={shares <= 0 || buying}
                onClick={handleBuy}
                className="btn-primary w-full text-lg py-3"
              >
                {buying ? "Processing..." : `Buy ${formatNumber(shares)} Shares`}
              </button>

              <p className="text-xs text-white/30 text-center">
                1% platform fee + network gas (you pay). Shares are SPL Token-2022 tokens.
              </p>
            </div>
          )}
        </div>
      </div>
      {tradePortal}
    </>
  );
}
