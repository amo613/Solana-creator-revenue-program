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
  const [slippageBps, setSlippageBps] = useState<number | null>(100); // default 1%
  const { trigger: triggerEffect, portal: tradePortal } = useTradeEffect();
  const prevHolderRankRef = useRef<number | null>(null);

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

  const [solUsdPrice, setSolUsdPrice] = useState<number>(145);
  useEffect(() => {
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd")
      .then(r => r.json())
      .then(data => { if (data?.solana?.usd) setSolUsdPrice(data.solana.usd) })
      .catch(() => { });
  }, []);

  // API returns pricePerToken in Lamports. 
  // Formula: (Lamports / 1e9) SOL per share * 1e9 total shares = Market Cap in SOL. 
  // Thus, Market Cap in SOL precisely equals the Lamports per share value.
  const marketCapUsd = price?.pricePerToken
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
      const shares = Number(raw) / 1e6;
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
        setUserSellBalanceShares(Number(raw) / 1e6);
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
        {/* Hero Section */}
        <div className="glass-panel p-6 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between relative overflow-hidden mb-8">
          <div className="absolute right-0 top-0 w-1/3 h-full bg-gradient-to-l from-neon-purple/20 to-transparent pointer-events-none"></div>

          <div className="flex items-center space-x-6 relative z-10">
            <div className="h-20 w-20 flex-shrink-0 rounded-full bg-gradient-to-br from-neon-blue via-accent-cyan to-neon-purple p-1 shadow-glow-purple">
              <div className="h-full w-full rounded-full bg-bg-obsidian flex items-center justify-center overflow-hidden">
                <span className="text-white font-bold text-3xl">{(creator.handle ?? "")[0]?.toUpperCase() || "?"}</span>
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-3 mb-1 flex-wrap">
                <h2 className="text-3xl font-bold text-white">{creator.displayName}</h2>
                <StatusBadge status={creator.status} />
                <RevenueVerifiedBadge
                  level={(creator.revenueVerificationLevel as any) ?? "NONE"}
                  totalUsdc={creator.totalVerifiedRevenueUsdc as string | undefined}
                  size="md"
                />
              </div>
              <div className="flex items-center text-sm text-text-secondary gap-3 mt-2">
                <p>@{creator.handle}</p>
                {creator.tokenMint && (
                  <>
                    <a
                      href={solscanTokenUrl(creator.tokenMint)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1 bg-white/5 hover:bg-white/10 rounded border border-white/10 transition-colors flex items-center text-xs"
                    >
                      <span className="material-symbols-outlined text-[14px] mr-1" style={{ fontFamily: "Material Symbols Outlined" }}>open_in_new</span>
                      Solscan
                    </a>
                  </>
                )}
                <Link
                  href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                  className="px-3 py-1 bg-white/5 hover:bg-white/10 rounded border border-white/10 transition-colors flex items-center text-xs"
                >
                  <span className="material-symbols-outlined text-[14px] mr-1" style={{ fontFamily: "Material Symbols Outlined" }}>payments</span>
                  Dividends
                </Link>
              </div>
            </div>
          </div>

          <div className="relative z-10 text-left sm:text-right mt-6 sm:mt-0">
            <p className="text-sm text-text-secondary mb-1">Market Cap</p>
            <p className="text-2xl font-bold text-white">{formattedMarketCap}</p>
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

        {/* Similar Creators */}
        <SimilarCreators handle={creator.handle} />
      </div>
      {tradePortal}
    </>
  );
}
