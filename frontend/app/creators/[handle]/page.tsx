"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import {
  useCreator,
  usePrice,
  useHolders,
  useTradeHistory,
  useDividends,
  useWatchlist,
  useAnnouncements,
  usePriceAlerts,
  useAuth,
} from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import { solscanTokenUrl } from "@/lib/explorer";
import { sendBuyPresaleTx } from "@/lib/solana/buyPresale";
import { sendJupiterBuyTx, sendJupiterSellTx } from "@/lib/solana/jupiterSwap";
import { sendRaydiumBuyTx, sendRaydiumSellTx } from "@/lib/solana/raydiumSwap";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { TOKEN_2022_PROGRAM_ID } from "@/lib/solana/constants";
import PriceChart from "@/components/creators/PriceChart";
import TradingPanel from "@/components/creators/TradingPanel";
import CreatorInsightsCard from "@/components/creators/CreatorInsightsCard";
import HoldersList from "@/components/creators/HoldersList";
import TradeHistoryList from "@/components/creators/TradeHistoryList";
import DividendYieldCalculator from "@/components/creators/DividendYieldCalculator";
import SimilarCreators from "@/components/creators/SimilarCreators";
import { useTradeEffect } from "@/components/TradeSuccessEffect";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";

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
  const { data: dividendsData } = useDividends(creator?.id ?? null);
  const chartRef = useRef<HTMLDivElement>(null);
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
  const [tokenDecimals, setTokenDecimals] = useState(0);
  const [slippageBps, setSlippageBps] = useState<number | null>(100); // default 1%
  const { trigger: triggerEffect, portal: tradePortal } = useTradeEffect();
  const prevHolderRankRef = useRef<number | null>(null);
  const { authenticated } = useAuth();
  const { watchedHandles, toggle: toggleWatch } = useWatchlist();
  const isWatched = creator ? watchedHandles.has(creator.handle) : false;
  const { announcements } = useAnnouncements(creator?.handle ?? null);
  const { createAlert } = usePriceAlerts();
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [alertPrice, setAlertPrice] = useState("");
  const [alertDir, setAlertDir] = useState<"ABOVE" | "BELOW">("ABOVE");
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertMsg, setAlertMsg] = useState<string | null>(null);

  // Holder milestone: notify when user enters top 10
  useEffect(() => {
    if (!holdersData?.holders || !wallet.publicKey) return;
    const walletStr = wallet.publicKey.toBase58();
    const idx = holdersData.holders.findIndex((h) => h.wallet === walletStr);
    const currentRank = idx >= 0 ? idx + 1 : null;
    const prev = prevHolderRankRef.current;
    if (
      currentRank !== null &&
      currentRank <= 10 &&
      (prev === null || prev > 10)
    ) {
      triggerEffect(
        "buy",
        `You're now a Top ${currentRank} holder of @${params.handle}!`
      );
    }
    prevHolderRankRef.current = currentRank;
  }, [holdersData, wallet.publicKey]);

  const [solUsdPrice, setSolUsdPrice] = useState<number | null>(null);
  useEffect(() => {
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd")
      .then(r => r.json())
      .then(data => { if (data?.solana?.usd) setSolUsdPrice(data.solana.usd) })
      .catch(() => { });
  }, []);

  // API returns pricePerToken in Lamports. 
  // Formula: (Lamports / 1e9) SOL per share * 1e9 total shares = Market Cap in SOL. 
  // Thus, Market Cap in SOL precisely equals the Lamports per share value.
  const marketCapUsd = price?.pricePerToken && solUsdPrice !== null
    ? parseFloat(price.pricePerToken) * solUsdPrice
    : null;

  let formattedMarketCap = "—";
  if (marketCapUsd !== null && marketCapUsd > 0) {
    if (marketCapUsd >= 1_000_000) {
      formattedMarketCap = `$${(marketCapUsd / 1_000_000).toFixed(2)}M`;
    } else if (marketCapUsd >= 1_000) {
      formattedMarketCap = `$${(marketCapUsd / 1_000).toFixed(2)}k`;
    } else {
      formattedMarketCap = `$${marketCapUsd.toFixed(2)}`;
    }
  }

  async function handleIpoBuy() {
    if (!creator?.tokenMint || !wallet.publicKey || !wallet.signTransaction || !wallet.sendTransaction) return;
    const numShares = parseInt(ipoAmount, 10) || 0;
    if (numShares <= 0) {
      setIpoError("Enter a valid number of shares (minimum 1)");
      return;
    }
    if (creator.offeredShares && numShares > Number(creator.offeredShares)) {
      setIpoError(`Cannot buy more than ${Number(creator.offeredShares).toLocaleString()} offered shares`);
      return;
    }
    setIpoError(null);
    setIpoSuccessSig(null);
    setIpoBuying(true);
    try {
      const sig = await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
      setIpoSuccessSig(sig);
      setIpoAmount("");
      triggerEffect("buy", `✅ +${numShares.toLocaleString()} IPO Shares confirmed`, sig);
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
          solAmount,
          slippageBps
        )
        : await sendJupiterBuyTx(
          connection,
          wallet,
          creator.tokenMint,
          solAmount,
          slippageBps
        );
      setAmmSig(sig);
      setAmmBuyAmount("");
      setBalanceRefreshKey((k) => k + 1);
      triggerEffect("buy", `✅ Buy confirmed · ${solAmount} SOL`, sig);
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
          numShares,
          slippageBps
        )
        : await sendJupiterSellTx(
          connection,
          wallet,
          creator.tokenMint,
          numShares,
          slippageBps
        );
      setAmmSig(sig);
      setAmmSellAmount("");
      setBalanceRefreshKey((k) => k + 1);
      triggerEffect("sell", `✅ Sell confirmed · ${numShares.toLocaleString()} shares`, sig);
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
      const decimals = info.value.decimals;
      setTokenDecimals(decimals);
      const shares = Number(raw) / 10 ** decimals;
      if (shares > 0) {
        // Account for 1% transfer fee: selling "max" means the on-chain
        // transfer deducts 1%, so we reduce by 1% to avoid "insufficient balance" errors
        const sellable = Math.floor(shares * 0.99 * 100) / 100;
        setUserSellBalanceShares(shares);
        setAmmSellAmount(String(sellable));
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
        const decimals = info.value.decimals;
        setTokenDecimals(decimals);
        setUserSellBalanceShares(Number(raw) / 10 ** decimals);
      } catch {
        if (!cancelled) setUserSellBalanceShares(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creator?.tokenMint, wallet.publicKey, connection, balanceRefreshKey]);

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
    <>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Hero Section — Trading Terminal Banner */}
        <div className="rounded-2xl relative overflow-hidden mb-8" style={{ border: "1px solid rgba(139,92,246,0.2)" }}>
          {/* Background layers */}
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute inset-0" style={{ background: "linear-gradient(135deg, rgba(59,130,246,0.14) 0%, rgba(139,92,246,0.22) 45%, rgba(0,242,255,0.08) 100%)" }} />
            <div className="absolute inset-0" style={{ background: "rgba(6,6,16,0.78)", backdropFilter: "blur(24px)" }} />
            <div className="absolute -top-16 -left-16 w-64 h-64 rounded-full" style={{ background: "radial-gradient(circle, rgba(139,92,246,0.18) 0%, transparent 70%)" }} />
            <div className="absolute -bottom-12 -right-12 w-56 h-56 rounded-full" style={{ background: "radial-gradient(circle, rgba(0,242,255,0.12) 0%, transparent 70%)" }} />
            {/* Subtle grid lines */}
            <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)", backgroundSize: "40px 40px" }} />
          </div>

          {/* Main content */}
          <div className="relative z-10 p-6 pb-0">
            <div className="flex flex-col sm:flex-row items-start gap-5">
              {/* Avatar */}
              <div className="flex-shrink-0 relative">
                <div
                  className="h-[72px] w-[72px] rounded-full p-[2.5px]"
                  style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff, #d946ef)", boxShadow: "0 0 28px rgba(139,92,246,0.45)" }}
                >
                  <div className="h-full w-full rounded-full bg-[#08080f] flex items-center justify-center">
                    <span className="text-white font-black text-2xl">{(creator.handle ?? "")[0]?.toUpperCase() || "?"}</span>
                  </div>
                </div>
                <div className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#08080f]"
                  style={{ background: "#00ff88", boxShadow: "0 0 7px #00ff88" }} />
              </div>

              {/* Name + meta */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1 flex-wrap">
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-none">{creator.displayName}</h2>
                  <StatusBadge status={creator.status} />
                  <RevenueVerifiedBadge
                    level={(creator.revenueVerificationLevel as any) ?? "NONE"}
                    totalUsdc={creator.totalVerifiedRevenueUsdc as string | undefined}
                    size="md"
                  />
                </div>
                <p className="text-white/35 text-sm font-mono mb-3">
                  @{creator.handle}
                  {creator.handle && <span className="ml-3 text-white/20">·</span>}
                  <span className="ml-3 text-[10px] font-bold uppercase tracking-widest text-neon-purple/50">
                    {creator.handle ? `$${creator.handle.toUpperCase().slice(0, 8)}` : ""}
                  </span>
                </p>

                {/* Action links */}
                <div className="flex items-center gap-2 flex-wrap">
                  {creator.tokenMint && (
                    <a href={solscanTokenUrl(creator.tokenMint)} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md text-white/40 hover:text-white/70 transition-all font-medium"
                      style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.07)" }}>
                      <span className="material-symbols-outlined text-[12px]" style={{ fontFamily: "Material Symbols Outlined" }}>open_in_new</span>
                      Solscan
                    </a>
                  )}
                  <Link href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                    className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md font-medium transition-all text-neon-cyan/60 hover:text-neon-cyan"
                    style={{ background: "rgba(0,242,255,0.05)", border: "1px solid rgba(0,242,255,0.12)" }}>
                    <span className="material-symbols-outlined text-[12px]" style={{ fontFamily: "Material Symbols Outlined" }}>payments</span>
                    Dividends
                  </Link>
                  {/* Watchlist star */}
                  {authenticated && (
                    <button
                      onClick={() => toggleWatch(creator.handle)}
                      title={isWatched ? "Remove from watchlist" : "Add to watchlist"}
                      className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md font-medium transition-all"
                      style={isWatched
                        ? { background: "rgba(251,191,36,0.12)", border: "1px solid rgba(251,191,36,0.35)", color: "#fbbf24" }
                        : { background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.07)", color: "rgba(255,255,255,0.35)" }
                      }
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill={isWatched ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                      {isWatched ? "Watching" : "Watch"}
                    </button>
                  )}
                  {/* Price Alert bell */}
                  {authenticated && creator.tokenMint && (
                    <button
                      onClick={() => { setShowAlertModal(true); setAlertMsg(null); }}
                      title="Set price alert"
                      className="flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md font-medium transition-all text-violet-400/70 hover:text-violet-300"
                      style={{ background: "rgba(139,92,246,0.07)", border: "1px solid rgba(139,92,246,0.2)" }}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      Alert
                    </button>
                  )}
                </div>
              </div>

              {/* Price (top-right) */}
              <div className="sm:text-right flex-shrink-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/25 mb-0.5">Price / Share</div>
                <div className="text-2xl font-black font-mono text-neon-cyan leading-none" style={{ textShadow: "0 0 20px rgba(0,242,255,0.35)" }}>
                  {price?.pricePerToken
                    ? `${(Number(price.pricePerToken) / 1e9).toFixed(8)}`
                    : creator.ipoPricePerShareLamports
                    ? `${(Number(creator.ipoPricePerShareLamports) / 1e9).toFixed(8)}`
                    : "—"}
                </div>
                {price?.pricePerToken && <div className="text-[10px] text-white/30 mt-0.5">SOL</div>}
              </div>
            </div>
          </div>

          {/* IPO Progress bar (if active) */}
          {creator.status === "IPO_ACTIVE" && (creator as any).presaleProgressPct != null && (
            <div className="relative z-10 px-6 pt-4">
              <div className="flex items-center justify-between text-[10px] mb-1.5">
                <span className="font-bold uppercase tracking-widest text-neon-green/70">IPO Progress</span>
                <span className="font-mono text-white/40">{Math.round((creator as any).presaleProgressPct)}% sold</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, (creator as any).presaleProgressPct)}%`,
                    background: "linear-gradient(90deg, #00ff88, #00c853)",
                    boxShadow: "0 0 8px rgba(0,255,136,0.5)",
                  }}
                />
              </div>
            </div>
          )}

          {/* Stats bar */}
          <div className="relative z-10 mt-5 border-t border-white/[0.06]">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 divide-x divide-white/[0.06]">
              {[
                {
                  label: "Market Cap",
                  value: formattedMarketCap,
                  accent: "#00f2ff",
                },
                {
                  label: "Holders",
                  value: holdersData?.holders?.length ? `${holdersData.holders.length}` : "—",
                  accent: "#8B5CF6",
                },
                {
                  label: "Public Float",
                  value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—",
                  accent: "#d946ef",
                },
                {
                  label: "Subscribers",
                  value: creator.metrics?.[0]?.subscribers
                    ? (Number(creator.metrics[0].subscribers) >= 1_000_000
                      ? `${(Number(creator.metrics[0].subscribers) / 1_000_000).toFixed(1)}M`
                      : Number(creator.metrics[0].subscribers) >= 1_000
                      ? `${(Number(creator.metrics[0].subscribers) / 1_000).toFixed(0)}K`
                      : String(creator.metrics[0].subscribers))
                    : "—",
                  accent: "#00ff88",
                },
                {
                  label: "Engagement",
                  value: creator.metrics?.[0]?.engagementRate
                    ? `${((creator.metrics[0].engagementRate as number) * 100).toFixed(1)}%`
                    : "—",
                  accent: "#fbbf24",
                },
              ].map(({ label, value, accent }) => (
                <div key={label} className="px-5 py-3.5 text-center">
                  <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: `${accent}70` }}>{label}</div>
                  <div className="text-base font-black font-mono text-white">{value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 card">
            <PriceChart
              chartRef={chartRef}
              creator={creator}
              price={price}
              historyData={historyData}
              historyLoading={historyLoading}
            />
          </div>
          <TradingPanel
            creator={creator}
            ipoAmount={ipoAmount}
            setIpoAmount={setIpoAmount}
            ipoBuying={ipoBuying}
            ipoError={ipoError}
            ipoSuccessSig={ipoSuccessSig}
            ammBuyAmount={ammBuyAmount}
            setAmmBuyAmount={setAmmBuyAmount}
            ammSellAmount={ammSellAmount}
            setAmmSellAmount={setAmmSellAmount}
            ammError={ammError}
            ammSig={ammSig}
            ammLoading={ammLoading}
            userSellBalanceShares={userSellBalanceShares}
            maxLoading={maxLoading}
            onIpoBuy={handleIpoBuy}
            onAmmBuy={handleAmmBuy}
            onAmmSell={handleAmmSell}
            onMaxSell={handleMaxSell}
            ammErrorRef={ammErrorRef}
            slippageBps={slippageBps}
            onSlippageChange={setSlippageBps}
          />
        </div>

        {/* Insights + Holders + Transactions */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
          <CreatorInsightsCard creator={creator} />
          <HoldersList holdersData={holdersData} holdersLoading={holdersLoading} />
          <TradeHistoryList historyData={historyData} historyLoading={historyLoading} />
        </div>

        {/* Dividend Yield Calculator */}
        <div className="mt-6">
          <DividendYieldCalculator
            offeredShares={creator.offeredShares}
            dividendRounds={dividendsData?.rounds ?? []}
            pricePerTokenLamports={price?.pricePerToken ?? null}
            solUsdPrice={solUsdPrice}
          />
        </div>

        {/* Updates / Announcements */}
        {announcements.length > 0 && (
          <div className="mt-6 rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(139,92,246,0.2)" }}>
            <div className="flex items-center gap-2 px-5 py-3 border-b border-white/[0.06]">
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }} />
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Creator Updates</span>
              <span className="ml-auto text-[10px] text-violet-400/60 font-mono">{announcements.length} post{announcements.length !== 1 ? "s" : ""}</span>
            </div>
            <div className="divide-y divide-white/[0.04]">
              {announcements.slice(0, 5).map((ann) => {
                const minRequired = ann.minSharesRequired ? Number(ann.minSharesRequired) : 0;
                const userShares = userSellBalanceShares ?? 0;
                const isLocked = minRequired > 0 && userShares < minRequired;
                return (
                  <div key={ann.id} className="px-5 py-4 group hover:bg-white/[0.02] transition-colors">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[13px] font-bold text-white/90 leading-snug">{ann.title}</span>
                          {minRequired > 0 && (
                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: "rgba(139,92,246,0.15)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}>
                              {minRequired.toLocaleString()}+ shares
                            </span>
                          )}
                        </div>
                        {isLocked ? (
                          <div className="flex items-center gap-2 mt-1.5 px-3 py-2 rounded-lg" style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.15)" }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" strokeWidth="2" opacity="0.7">
                              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                            </svg>
                            <span className="text-[11px] text-violet-400/60">
                              Hold {minRequired.toLocaleString()} shares to unlock this update
                            </span>
                          </div>
                        ) : (
                          <p className="text-[12px] text-white/45 leading-relaxed">{ann.body}</p>
                        )}
                      </div>
                      <span className="text-[10px] text-white/20 font-mono flex-shrink-0 mt-0.5">
                        {new Date(ann.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Similar Creators */}
        <SimilarCreators handle={creator.handle} />
      </div>

      {/* Price Alert Modal */}
      {showAlertModal && creator.tokenMint && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(8px)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowAlertModal(false); }}
        >
          <div className="w-full max-w-sm rounded-2xl overflow-hidden" style={{ background: "rgba(8,8,20,0.98)", border: "1px solid rgba(139,92,246,0.35)", boxShadow: "0 0 60px rgba(139,92,246,0.2)" }}>
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
              <div className="flex items-center gap-2">
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }} />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/50">Price Alert</span>
              </div>
              <button onClick={() => setShowAlertModal(false)} className="text-white/30 hover:text-white/60 transition-colors">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Creator</div>
                <div className="text-sm font-bold text-white">@{creator.handle}</div>
              </div>

              {/* Direction toggle */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Condition</div>
                <div className="grid grid-cols-2 gap-2">
                  {(["ABOVE", "BELOW"] as const).map((dir) => (
                    <button
                      key={dir}
                      onClick={() => setAlertDir(dir)}
                      className="py-2 rounded-lg text-[12px] font-bold transition-all"
                      style={alertDir === dir
                        ? { background: dir === "ABOVE" ? "rgba(0,255,136,0.15)" : "rgba(239,68,68,0.15)", border: `1px solid ${dir === "ABOVE" ? "rgba(0,255,136,0.4)" : "rgba(239,68,68,0.4)"}`, color: dir === "ABOVE" ? "#00ff88" : "#f87171" }
                        : { background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.3)" }
                      }
                    >
                      {dir === "ABOVE" ? "▲ Price rises above" : "▼ Price drops below"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target price */}
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Target Price (SOL)</div>
                <input
                  type="number"
                  step="0.000001"
                  min="0"
                  placeholder="e.g. 0.00025"
                  value={alertPrice}
                  onChange={(e) => setAlertPrice(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm font-mono text-white placeholder-white/20 outline-none transition-all"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(139,92,246,0.25)" }}
                />
              </div>

              {alertMsg && (
                <div className={`text-[11px] px-3 py-2 rounded-lg font-medium ${alertMsg.startsWith("✅") ? "text-neon-green" : "text-red-400"}`}
                  style={{ background: alertMsg.startsWith("✅") ? "rgba(0,255,136,0.08)" : "rgba(239,68,68,0.08)", border: `1px solid ${alertMsg.startsWith("✅") ? "rgba(0,255,136,0.2)" : "rgba(239,68,68,0.2)"}` }}>
                  {alertMsg}
                </div>
              )}

              <button
                disabled={alertSaving || !alertPrice || Number(alertPrice) <= 0}
                onClick={async () => {
                  if (!creator.tokenMint || !alertPrice || Number(alertPrice) <= 0) return;
                  setAlertSaving(true);
                  setAlertMsg(null);
                  try {
                    await createAlert({
                      creatorMint: creator.tokenMint,
                      creatorHandle: creator.handle,
                      targetPriceSol: Number(alertPrice),
                      direction: alertDir,
                    });
                    setAlertMsg("✅ Alert set! You'll be notified in real-time.");
                    setAlertPrice("");
                    setTimeout(() => setShowAlertModal(false), 2000);
                  } catch (e: any) {
                    setAlertMsg(e?.message || "Failed to create alert");
                  } finally {
                    setAlertSaving(false);
                  }
                }}
                className="w-full py-3 rounded-xl text-sm font-bold transition-all disabled:opacity-40"
                style={{ background: "linear-gradient(135deg, #8B5CF6, #7c3aed)", boxShadow: "0 0 20px rgba(139,92,246,0.3)", color: "white" }}
              >
                {alertSaving ? "Setting Alert…" : "Set Alert"}
              </button>
            </div>
          </div>
        </div>
      )}

      {tradePortal}
    </>
  );
}
