"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { UTCTimestamp } from "lightweight-charts";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import {
  useCreator,
  usePrice,
  useHolders,
  useTradeHistory,
  useTradingStats,
} from "@/lib/hooks";
import { formatSOL, formatNumber, formatShares, shortenAddress } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import { sendBuyPresaleTx } from "@/lib/solana/buyPresale";
import { sendJupiterBuyTx, sendJupiterSellTx } from "@/lib/solana/jupiterSwap";
import { sendRaydiumBuyTx, sendRaydiumSellTx } from "@/lib/solana/raydiumSwap";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";

export default function CreatorTradingPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading, error } = useCreator(params?.handle ?? "");
  const tokenMint = creator?.tokenMint ?? null;
  const price = usePrice(tokenMint);
  const { data: holdersData, loading: holdersLoading } = useHolders(tokenMint);
  const { data: historyData, loading: historyLoading } = useTradeHistory(tokenMint);
  const { data: statsData } = useTradingStats(tokenMint);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<any>(null);
  const chartRunIdRef = useRef(0);
  const wallet = useWallet();
  const { connection } = useConnection();
  const [ipoAmount, setIpoAmount] = useState("");
  const [ipoBuying, setIpoBuying] = useState(false);
  const [ipoError, setIpoError] = useState<string | null>(null);
  const [ipoSuccessSig, setIpoSuccessSig] = useState<string | null>(null);
  const [ammBuyAmount, setAmmBuyAmount] = useState("");
  const [ammSellAmount, setAmmSellAmount] = useState("");
  const [ammError, setAmmError] = useState<string | null>(null);
  const [ammSig, setAmmSig] = useState<string | null>(null);
  const [ammLoading, setAmmLoading] = useState<"buy" | "sell" | null>(null);
  const ammErrorRef = useRef<HTMLDivElement>(null);
  const [userSellBalanceShares, setUserSellBalanceShares] = useState<number | null>(null);
  const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
  const [maxLoading, setMaxLoading] = useState(false);

  async function handleIpoBuy() {
    if (!creator?.tokenMint || !wallet.publicKey || !wallet.signTransaction || !wallet.sendTransaction) return;
    const numShares = parseInt(ipoAmount, 10) || 0;
    if (numShares <= 0) return;
    setIpoError(null);
    setIpoSuccessSig(null);
    setIpoBuying(true);
    try {
      const sig = await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
      setIpoSuccessSig(sig);
      setIpoAmount("");
    } catch (e: any) {
      setIpoError(e?.message || String(e));
    } finally {
      setIpoBuying(false);
    }
  }

  async function handleAmmBuy() {
    if (!creator?.tokenMint || !wallet.publicKey || !wallet.sendTransaction) return;
    const solAmount = parseFloat(ammBuyAmount);
    if (!Number.isFinite(solAmount) || solAmount <= 0) return;
    setAmmError(null);
    setAmmSig(null);
    setAmmLoading("buy");
    try {
      const sig = creator.raydiumPoolId
        ? await sendRaydiumBuyTx(
            connection,
            wallet,
            creator.tokenMint,
            creator.raydiumPoolId,
            solAmount
          )
        : await sendJupiterBuyTx(
            connection,
            wallet,
            creator.tokenMint,
            solAmount
          );
      setAmmSig(sig);
      setAmmBuyAmount("");
      setBalanceRefreshKey((k) => k + 1);
    } catch (e: any) {
      setAmmError(e?.message || String(e));
    } finally {
      setAmmLoading(null);
    }
  }

  async function handleAmmSell() {
    if (!creator?.tokenMint || !wallet.publicKey || !wallet.sendTransaction) {
      setAmmError("Wallet not connected or cannot send transactions.");
      return;
    }
    let numShares = Math.floor(parseFloat(ammSellAmount) || 0);
    if (numShares <= 0 && userSellBalanceShares != null && userSellBalanceShares > 0) {
      numShares = Math.floor(userSellBalanceShares * 100) / 100;
    }
    if (numShares <= 0) {
      setAmmError("Enter a valid number of shares to sell, or use Max.");
      return;
    }
    setAmmError(null);
    setAmmSig(null);
    setAmmLoading("sell");
    try {
      const sig = creator.raydiumPoolId
        ? await sendRaydiumSellTx(
            connection,
            wallet,
            creator.tokenMint,
            creator.raydiumPoolId,
            numShares
          )
        : await sendJupiterSellTx(
            connection,
            wallet,
            creator.tokenMint,
            numShares
          );
      setAmmSig(sig);
      setAmmSellAmount("");
      setBalanceRefreshKey((k) => k + 1);
    } catch (e: any) {
      const msg = e?.message || String(e);
      setAmmError(msg);
      ammErrorRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } finally {
      setAmmLoading(null);
    }
  }

  async function handleMaxSell() {
    if (!creator?.tokenMint || !wallet.publicKey || !connection) return;
    setMaxLoading(true);
    setAmmError(null);
    try {
      const mintPk = new PublicKey(creator.tokenMint);
      const ata = getAssociatedTokenAddressSync(
        mintPk,
        wallet.publicKey,
        true,
        TOKEN_2022_PROGRAM_ID
      );
      const info = await connection.getTokenAccountBalance(ata);
      const raw = info.value.amount;
      const shares = Number(raw) / 1e6;
      if (shares > 0) {
        setUserSellBalanceShares(shares);
        setAmmSellAmount(String(Math.floor(shares * 100) / 100));
      } else {
        setAmmError("You have no shares to sell.");
      }
    } catch (e: any) {
      setAmmError(e?.message ?? "Could not load balance. Do you hold this token?");
    } finally {
      setMaxLoading(false);
    }
  }

  // User balance for this creator token (for display)
  useEffect(() => {
    if (!creator?.tokenMint || !wallet.publicKey || !connection) {
      setUserSellBalanceShares(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const tokenMint = creator?.tokenMint;
        if (!tokenMint) return;
        const mintPk = new PublicKey(tokenMint);
        const owner = wallet.publicKey;
        if (!owner) return;
        const ata = getAssociatedTokenAddressSync(
          mintPk,
          owner,
          true,
          TOKEN_2022_PROGRAM_ID
        );
        const info = await connection.getTokenAccountBalance(ata);
        if (cancelled) return;
        const raw = info.value.amount;
        setUserSellBalanceShares(Number(raw) / 1e6);
      } catch {
        if (!cancelled) setUserSellBalanceShares(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creator?.tokenMint, wallet.publicKey, connection, balanceRefreshKey]);

  // Chart zeichnen/aktualisieren wenn Creator, Preis oder Trade-History sich ändern (live)
  useEffect(() => {
    if (!chartRef.current || !creator?.tokenMint) return;

    const runId = ++chartRunIdRef.current;
    const LAMPORTS_PER_SOL = 1e9;
    const currentPriceSol =
      creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
        ? Number(creator.ipoPricePerShareLamports) / LAMPORTS_PER_SOL
        : price?.pricePerToken
          ? Number(price.pricePerToken) / LAMPORTS_PER_SOL
          : 0;

    const el = chartRef.current;
    if (chartInstanceRef.current) {
      chartInstanceRef.current.remove();
      chartInstanceRef.current = null;
    }

    const trades = (historyData?.trades ?? []) as Array<{
      pricePerToken: string | number;
      timestamp: string;
    }>;
    const fallbackPriceSol =
      currentPriceSol > 0 ? currentPriceSol : 1 / LAMPORTS_PER_SOL;
    let chartData: { time: number; value: number }[];
    if (trades.length > 0) {
      chartData = trades.map((t) => {
        const raw = t.pricePerToken;
        const priceSol = Number(raw) / LAMPORTS_PER_SOL;
        const value =
          Number.isFinite(priceSol) && priceSol > 0
            ? priceSol
            : fallbackPriceSol;
        return {
          time: Math.floor(new Date(t.timestamp).getTime() / 1000) as number,
          value,
        };
      });
      chartData.sort((a, b) => a.time - b.time);
    } else {
      const now = Math.floor(Date.now() / 1000);
      chartData = [
        { time: now - 86400, value: fallbackPriceSol },
        { time: now, value: fallbackPriceSol },
      ];
    }

    import("lightweight-charts").then((mod) => {
      // Only apply if no newer effect run started (avoid race)
      if (runId !== chartRunIdRef.current) return;
      if (!el) return;
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
      const chart = mod.createChart(el, {
        width: el.clientWidth,
        height: 400,
        layout: {
          background: { color: "transparent" },
          textColor: "rgba(255,255,255,0.5)",
        },
        grid: {
          vertLines: { color: "rgba(255,255,255,0.05)" },
          horzLines: { color: "rgba(255,255,255,0.05)" },
        },
        crosshair: { mode: 0 },
        rightPriceScale: {
          borderColor: "rgba(255,255,255,0.1)",
          scaleMargins: { top: 0.1, bottom: 0.2 },
        },
        timeScale: { borderColor: "rgba(255,255,255,0.1)" },
      });

      const series = chart.addAreaSeries({
        lineColor: "#0ea5e9",
        topColor: "rgba(14,165,233,0.3)",
        bottomColor: "rgba(14,165,233,0.02)",
        lineWidth: 2,
        // Show very small SOL prices (e.g. 0.00000168); otherwise lib shows 0.00
        priceFormat: {
          type: "price",
          precision: 9,
          minMove: 1e-9,
        },
      });

      const points = chartData.map((d) => ({
        time: d.time as UTCTimestamp,
        value: d.value,
      }));
      series.setData(points);
      chart.timeScale().fitContent();
      chartInstanceRef.current = chart;
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
    };
  }, [
    creator?.tokenMint,
    creator?.status,
    creator?.ipoPricePerShareLamports,
    price?.pricePerToken,
    historyData?.trades?.length,
    historyData?.trades?.[historyData.trades.length - 1]?.timestamp,
  ]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="animate-pulse space-y-6">
          <div className="h-8 bg-white/10 rounded w-48" />
          <div className="h-[400px] bg-white/5 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !creator) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card border-red-500/30 text-center py-12">
          <h2 className="text-xl font-semibold text-red-400 mb-2">
            Creator not found
          </h2>
          <Link href="/creators" className="text-primary-400 hover:underline">
            Back to creators
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 mb-8">
        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-2xl font-bold">
          {(creator.handle ?? "")[0]?.toUpperCase() || "?"}
        </div>
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold">{creator.displayName}</h1>
            <StatusBadge status={creator.status} />
          </div>
          <p className="text-white/50">@{creator.handle}</p>
        </div>
        <div className="sm:ml-auto flex gap-3">
          <Link
            href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
            className="btn-secondary text-sm"
          >
            Dividends
          </Link>
          {creator.tokenMint && (
            <a
              href={`https://solscan.io/token/${creator.tokenMint}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary text-sm"
            >
              Solscan
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Chart */}
        <div className="lg:col-span-2 card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg">Price Chart</h2>
            <div className="text-right">
              <div className="text-2xl font-bold">
                {formatSOL(
                  creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
                    ? creator.ipoPricePerShareLamports
                    : price?.pricePerToken ?? 0
                )}{" "}
                SOL
              </div>
              <div className="text-sm text-white/40">per share</div>
            </div>
          </div>
          <div ref={chartRef} className="w-full rounded-lg overflow-hidden min-h-[320px]" />
        </div>

        {/* Buy/Sell Panel */}
        <div className="card">
          <h2 className="font-semibold text-lg mb-4">
            {creator.status === "IPO_ACTIVE" ? "Buy IPO Shares" : "Trade"}
          </h2>

          {creator.status === "IPO_ACTIVE" && (
            <div className="space-y-4">
              <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-3 text-sm text-green-400">
                IPO Active — Fixed Price
              </div>
              {creator.ipoPricePerShareLamports && (
                <div className="text-center py-3">
                  <div className="text-3xl font-bold">
                    {formatSOL(creator.ipoPricePerShareLamports)}
                  </div>
                  <div className="text-sm text-white/40">SOL per share</div>
                </div>
              )}
              {!wallet.connected && (
                <p className="text-white/50 text-sm text-center">Connect wallet to buy</p>
              )}
              {wallet.connected && (
                <>
                  <div>
                    <label className="text-sm text-white/50 mb-1 block">
                      Amount (shares)
                    </label>
                    <input
                      type="number"
                      placeholder="100,000"
                      className="input"
                      value={ipoAmount}
                      onChange={(e) => setIpoAmount(e.target.value)}
                      min={1}
                    />
                  </div>
                  {(() => {
                    const numShares = parseInt(ipoAmount, 10) || 0;
                    const pricePerShare = creator.ipoPricePerShareLamports ? Number(creator.ipoPricePerShareLamports) : 0;
                    const subtotal = numShares * pricePerShare;
                    if (numShares <= 0 || subtotal <= 0) return null;
                    const feeLamports = Math.floor(subtotal * 0.01);
                    const totalLamports = subtotal + feeLamports;
                    return (
                      <div className="bg-white/5 rounded-lg p-3 space-y-1 text-sm">
                        <div className="flex justify-between text-white/70">
                          <span>Subtotal</span>
                          <span>{formatSOL(subtotal)} SOL</span>
                        </div>
                        <div className="flex justify-between text-white/70">
                          <span>Platform fee (1%)</span>
                          <span>{formatSOL(feeLamports)} SOL</span>
                        </div>
                        <div className="flex justify-between font-semibold border-t border-white/10 pt-2">
                          <span>You pay</span>
                          <span>{formatSOL(totalLamports)} SOL</span>
                        </div>
                        <p className="text-xs text-white/40">+ network gas (paid by you at transaction time)</p>
                      </div>
                    );
                  })()}
                  {ipoError && (
                    <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                      {ipoError}
                    </div>
                  )}
                  {ipoSuccessSig && (
                    <div className="p-2 rounded bg-green-500/10 border border-green-500/20 text-green-400 text-sm">
                      Sent!{" "}
                      <a href={`https://solscan.io/tx/${ipoSuccessSig}?cluster=devnet`} target="_blank" rel="noopener noreferrer" className="underline">
                        View on Solscan
                      </a>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={!(parseInt(ipoAmount, 10) > 0) || ipoBuying}
                    onClick={handleIpoBuy}
                    className="btn-primary w-full"
                  >
                    {ipoBuying ? "Processing..." : "Buy Shares"}
                  </button>
                  <p className="text-xs text-white/40 text-center">
                    1% platform fee + network gas (you pay)
                  </p>
                </>
              )}
            </div>
          )}

          {creator.status === "LISTED" && creator.tokenMint && (
            <div className="space-y-4">
              {creator.raydiumPoolId && (
                <a
                  href={`https://raydium.io/swap/?inputMint=sol&outputMint=${creator.tokenMint}&cluster=devnet`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-[#00c853]/20 border border-[#00c853]/40 text-[#00c853] font-medium hover:bg-[#00c853]/30 transition"
                >
                  Trade on Raydium (recommended for Devnet)
                </a>
              )}
              <div className="bg-white/5 rounded-lg p-3 text-sm text-white/70">
                {creator.raydiumPoolId
                  ? "Buy and sell directly via the Raydium pool (same as IPO: on this page)."
                  : "Swap via Jupiter when the pool is linked. Or use the Raydium button above."}
              </div>
              {!wallet.connected ? (
                <div className="text-center py-8">
                  <p className="text-white/40 mb-4">
                    Connect your wallet to trade this creator token.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-white/5 rounded-lg p-4 space-y-3">
                      <h3 className="font-semibold text-sm mb-1">Buy shares (SOL)</h3>
                      <input
                        type="number"
                        value={ammBuyAmount}
                        onChange={(e) => setAmmBuyAmount(e.target.value)}
                        placeholder="SOL amount (e.g. 0.1)"
                        className="input text-sm"
                        min="0"
                        step="any"
                      />
                      <button
                        type="button"
                        disabled={ammLoading === "buy" || !(parseFloat(ammBuyAmount) > 0)}
                        onClick={handleAmmBuy}
                        className="btn-primary w-full text-sm"
                      >
                        {ammLoading === "buy" ? "Buying..." : "Buy"}
                      </button>
                    </div>
                    <div className="bg-white/5 rounded-lg p-4 space-y-3">
                      <h3 className="font-semibold text-sm mb-1">Sell shares</h3>
                      <input
                        type="number"
                        value={ammSellAmount}
                        onChange={(e) => setAmmSellAmount(e.target.value)}
                        placeholder="Amount of shares"
                        className="input text-sm w-full min-w-0"
                        min="1"
                        step="any"
                      />
                      <div className="flex gap-2 items-center">
                        <button
                          type="button"
                          disabled={ammLoading === "sell" || maxLoading}
                          onClick={handleMaxSell}
                          className="btn-secondary text-sm px-4 py-2"
                          title="Set to your full balance"
                        >
                          {maxLoading ? "…" : "Max"}
                        </button>
                        <button
                          type="button"
                          disabled={
                            ammLoading === "sell" ||
                            (!(Math.floor(parseFloat(ammSellAmount) || 0) > 0) &&
                              !(userSellBalanceShares != null && userSellBalanceShares > 0))
                          }
                          onClick={handleAmmSell}
                          className="btn-secondary text-sm flex-1 min-w-0"
                        >
                          {ammLoading === "sell" ? "Selling..." : "Sell"}
                        </button>
                      </div>
                      {userSellBalanceShares != null && userSellBalanceShares > 0 && (
                        <p className="text-xs text-white/40">
                          Balance: {formatShares(userSellBalanceShares)} shares
                        </p>
                      )}
                    </div>
                  </div>

                  {ammError && (
                    <div ref={ammErrorRef} className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                      {ammError}
                    </div>
                  )}
                  {ammSig && (
                    <div className="p-2 rounded bg-green-500/10 border border-green-500/20 text-green-400 text-sm">
                      Trade sent!{" "}
                      <a
                        href={`https://solscan.io/tx/${ammSig}?cluster=devnet`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                      >
                        View on Solscan
                      </a>
                    </div>
                  )}

                  {creator.raydiumPoolId && (
                    <p className="text-xs text-white/40 text-center">
                      Pool:{" "}
                      <a
                        href={`https://raydium.io/pools/${creator.raydiumPoolId}?cluster=devnet`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                      >
                        view on Raydium
                      </a>
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {creator.status !== "IPO_ACTIVE" &&
            creator.status !== "LISTED" && (
              <p className="text-white/40 text-sm text-center py-6">
                Trading not available yet
              </p>
            )}

          {/* Token Info */}
          <div className="mt-6 pt-4 border-t border-white/10 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-white/40">Total Supply</span>
              <span>1,000,000,000</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/40">Offered</span>
              <span>{creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/40">Transfer Fee</span>
              <span>1%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Insights + Holders + Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
        
        {/* Extended Insights / Metrics */}
        <div className="card lg:col-span-1">
          <h2 className="font-semibold text-lg mb-4">Creator Insights</h2>
          {(creator.metrics?.length ?? 0) > 0 ? (
            <div className="space-y-6">
              {creator.metrics?.filter((m: any) => m.platform === "YOUTUBE").map((m: any, i: number) => (
                <div key={`yt-${i}`} className="space-y-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-red-500 font-bold">▶ YouTube</span>
                    <span className="text-xs text-white/40 border border-white/10 px-2 py-0.5 rounded">Verified via API</span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">Subscribers</div>
                      <div className="text-lg font-semibold">{formatNumber(m.subscribers)}</div>
                    </div>
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">Est. Revenue (30d)</div>
                      <div className="text-lg font-semibold text-green-400">
                        ${m.estimatedRevenueUsd ? (m.estimatedRevenueUsd / 3).toLocaleString(undefined, { maximumFractionDigits: 0 }) : "0"}
                      </div>
                    </div>
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">Avg Views (30d)</div>
                      <div className="text-lg font-semibold">{formatNumber(m.avgViews)}</div>
                    </div>
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">Engagement Rate</div>
                      <div className="text-lg font-semibold">{(m.engagementRate * 100).toFixed(2)}%</div>
                    </div>
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">RPM (Est.)</div>
                      <div className="text-lg font-semibold">${m.rpmUsd ? m.rpmUsd.toFixed(2) : "0.00"}</div>
                    </div>
                    <div className="bg-white/5 rounded-lg p-3">
                      <div className="text-xs text-white/40 mb-1">Watchtime (Hours)</div>
                      <div className="text-lg font-semibold">{m.watchTimeHours ? formatNumber(m.watchTimeHours) : "0"}</div>
                    </div>
                  </div>
                </div>
              ))}
              
              {/* Placeholders for future platforms */}
              <div className="opacity-50 pt-4 border-t border-white/10">
                <div className="flex items-center gap-2 mb-2">
                  <span className="font-bold text-pink-500">Instagram</span>
                  <span className="text-xs border border-white/10 px-2 py-0.5 rounded">Coming Soon</span>
                </div>
              </div>
              <div className="opacity-50 pt-2">
                <div className="flex items-center gap-2 mb-2">
                  <span className="font-bold text-cyan-400">TikTok</span>
                  <span className="text-xs border border-white/10 px-2 py-0.5 rounded">Coming Soon</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-white/40">Social metrics will appear here once connected.</p>
              <div className="bg-white/5 rounded-lg p-3 space-y-1">
                <div className="text-white/60">Creator wallet</div>
                <a
                  href={`https://explorer.solana.com/address/${creator.walletAddress}?cluster=devnet`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-sm text-primary break-all hover:underline"
                >
                  {creator.walletAddress}
                </a>
              </div>
              {creator.offeredPct != null && (
                <div className="text-white/60">
                  Offered: <span className="text-white">{creator.offeredPct}%</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Holders */}
        <div className="card">
          <h2 className="font-semibold text-lg mb-4">Top Holders</h2>
          {holdersLoading ? (
            <p className="text-white/40 text-sm">Loading holders…</p>
          ) : holdersData?.holders?.length > 0 ? (
            <div className="space-y-2">
              {holdersData.holders.slice(0, 10).map((h: any, i: number) => (
                <div
                  key={i}
                  className="flex items-center justify-between py-2 border-b border-white/5 last:border-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-white/30 text-sm w-5">
                      {i + 1}
                    </span>
                    <span className="font-mono text-sm">
                      {h.label ?? shortenAddress(h.wallet)}
                    </span>
                    {h.label && (
                      <span className="text-white/40 text-xs font-normal">
                        ({shortenAddress(h.wallet)})
                      </span>
                    )}
                  </div>
                  <span className="text-sm">
                    {formatShares(Number(h.balanceRaw) / 1e6)} shares
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-white/40 text-sm">
              No holders data. Make sure the token is on the same network (e.g.
              Devnet) as the app.
            </p>
          )}
        </div>

        {/* Transactions */}
        <div className="card lg:col-span-1">
          <h2 className="font-semibold text-lg mb-4">Recent Transactions</h2>
          {historyLoading ? (
            <p className="text-white/40 text-sm">Loading trades…</p>
          ) : historyData?.trades?.length > 0 ? (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {historyData.trades
                .slice()
                .sort(
                  (a: any, b: any) =>
                    new Date(b.timestamp).getTime() -
                    new Date(a.timestamp).getTime()
                )
                .slice(0, 30)
                .map((t: any, i: number) => {
                  const isBuy = t.isBuy;
                  const lamportsPerSol = 1e9;
                  const solAmount =
                    typeof t.solAmount === "string"
                      ? Number(t.solAmount) / lamportsPerSol
                      : Number(t.solAmount) / lamportsPerSol;
                  const pricePerTokenSol =
                    typeof t.pricePerToken === "string"
                      ? Number(t.pricePerToken) / lamportsPerSol
                      : Number(t.pricePerToken) / lamportsPerSol;
                  const ts = new Date(t.timestamp);
                  const rowKey = t.txSignature ?? `tx-${t.timestamp}-${i}`;

                  return (
                    <div
                      key={rowKey}
                      className="flex items-center justify-between py-2 border-b border-white/5 last:border-0 text-sm"
                    >
                      <div className="flex flex-col">
                        <span
                          className={
                            isBuy ? "text-emerald-400" : "text-red-400"
                          }
                        >
                          {isBuy ? "Buy" : "Sell"}
                        </span>
                        <span className="text-white/40 text-xs">
                          {ts.toLocaleTimeString(undefined, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <div className="text-right space-y-0.5">
                        <div className="text-xs text-white/60">
                          {formatShares(Number(t.tokenAmount) / 1e6)} shares
                        </div>
                        <div className="text-xs text-white/60">
                          {solAmount.toFixed(4)} SOL
                        </div>
                        <div className="text-[11px] text-white/40">
                          {pricePerTokenSol.toFixed(8)} SOL / share
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          ) : (
            <p className="text-white/40 text-sm">
              No trades recorded yet. As soon as on-chain trades happen and the
              Helius webhook is configured, they will appear here.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
