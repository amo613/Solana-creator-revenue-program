"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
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
  useMilestones,
  useComments,
  useSolPrice,
} from "@/lib/hooks";
import { voteMilestone } from "@/lib/api";
import StatusBadge from "@/components/StatusBadge";
import { shortenAddress } from "@/lib/format";
import { solscanTokenUrl } from "@/lib/explorer";
import { sendBuyPresaleTx, sendBuyPresaleTxV2 } from "@/lib/solana/buyPresale";
import { sendJupiterBuyTx, sendJupiterSellTx } from "@/lib/solana/jupiterSwap";
import { sendRaydiumBuyTx, sendRaydiumSellTx } from "@/lib/solana/raydiumSwap";
import { sendAmmBuyTx, sendAmmSellTx } from "@/lib/solana/ammSwap";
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
  const [realSolReserves, setRealSolReserves] = useState<bigint | null>(null);
  const [lastTradeTs, setLastTradeTs] = useState(0);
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
  const prevPriceRef = useRef<string | null>(null);
  const [priceFlash, setPriceFlash] = useState<"up" | "down" | null>(null);
  const { authenticated } = useAuth();
  const { watchedHandles, toggle: toggleWatch } = useWatchlist();
  const isWatched = creator ? watchedHandles.has(creator.handle) : false;
  const { announcements } = useAnnouncements(creator?.handle ?? null);
  const { data: milestonesData, refetch: refetchMilestones } = useMilestones(creator?.handle ?? null);
  const [votingId, setVotingId] = useState<string | null>(null);
  const [voteError, setVoteError] = useState<{ milestoneId: string; message: string } | null>(null);
  const { createAlert } = usePriceAlerts();
  const {
    comments,
    totalCount: commentCount,
    discussionMinShares,
    creatorWallet: commentCreatorWallet,
    loading: commentsLoading,
    hasMore: hasMoreComments,
    loadMore: loadMoreComments,
    postComment,
    deleteComment: removeComment,
  } = useComments(creator?.handle ?? null);
  const [commentBody, setCommentBody] = useState("");
  const [commentPosting, setCommentPosting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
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

  const solUsdPrice = useSolPrice();

  // Listen to activity feed — update lastTradeTs on every BUY/SELL for this creator
  useEffect(() => {
    if (!params.handle) return;
    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");
    let destroyed = false;
    let ws: WebSocket | null = null;
    let reconnectAttempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const MAX_RECONNECT = 10;
    function connect() {
      if (destroyed) return;
      ws = new WebSocket(`${WS_BASE}/api/activity/ws`);
      ws.onopen = () => { reconnectAttempts = 0; };
      ws.onmessage = (e) => {
        try {
          const ev = JSON.parse(e.data);
          if ((ev.type === "BUY" || ev.type === "SELL") && ev.handle === params.handle) {
            if (!destroyed) setLastTradeTs(Date.now());
          }
        } catch { }
      };
      ws.onclose = () => {
        if (!destroyed && reconnectAttempts < MAX_RECONNECT) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempts) + Math.random() * 500, 30_000);
          reconnectAttempts++;
          reconnectTimer = setTimeout(connect, delay);
        }
      };
      ws.onerror = () => ws?.close();
    }
    connect();
    return () => { destroyed = true; if (reconnectTimer) clearTimeout(reconnectTimer); ws?.close(); };
  }, [params.handle]);

  // Fetch realSolReserves on-chain on initial load and whenever a trade is detected
  useEffect(() => {
    if (creator?.marketProgramVersion !== "v2" || !creator?.poolStatePda) {
      setRealSolReserves(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { AnchorProvider, Program } = await import("@coral-xyz/anchor");
        const idl = (await import("@/lib/idl/creator_market_v2.json")).default;
        const dummyWallet = {
          publicKey: PublicKey.default,
          signTransaction: async (tx: any) => tx,
          signAllTransactions: async (txs: any) => txs,
        };
        const provider = new AnchorProvider(connection, dummyWallet as any, {});
        const program = new Program(idl as any, provider) as any;
        const ps = await program.account.poolState.fetch(new PublicKey(creator.poolStatePda!));
        if (!cancelled) setRealSolReserves(BigInt(ps.realSolReserves.toString()));
      } catch {
        if (!cancelled) setRealSolReserves(null);
      }
    })();
    return () => { cancelled = true; };
  }, [creator?.poolStatePda, creator?.marketProgramVersion, lastTradeTs, connection]);

  // Price flash on live update
  useEffect(() => {
    if (!price?.pricePerToken) return;
    const prev = prevPriceRef.current;
    prevPriceRef.current = price.pricePerToken; // always update ref first
    if (prev !== null && prev !== price.pricePerToken) {
      const direction = parseFloat(price.pricePerToken) > parseFloat(prev) ? "up" : "down";
      setPriceFlash(direction);
      const t = setTimeout(() => setPriceFlash(null), 600);
      return () => clearTimeout(t);
    }
  }, [price?.pricePerToken]);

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

  const liquidityUsd = realSolReserves !== null && solUsdPrice !== null
    ? (Number(realSolReserves) / 1e9) * solUsdPrice
    : null;
  let formattedLiquidity = "—";
  if (liquidityUsd !== null && liquidityUsd > 0) {
    if (liquidityUsd >= 1_000_000) {
      formattedLiquidity = `$${(liquidityUsd / 1_000_000).toFixed(2)}M`;
    } else if (liquidityUsd >= 1_000) {
      formattedLiquidity = `$${(liquidityUsd / 1_000).toFixed(2)}k`;
    } else {
      formattedLiquidity = `$${liquidityUsd.toFixed(2)}`;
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
      const isV2 = creator.marketProgramVersion === "v2";
      const sig = isV2
        ? await sendBuyPresaleTxV2(connection, wallet, creator.tokenMint, numShares)
        : await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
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
      const sig = creator.marketProgramVersion === "v2"
        ? await sendAmmBuyTx(
          connection,
          wallet,
          creator.tokenMint,
          creator.poolStatePda ?? null,
          solAmount,
          slippageBps ?? undefined
        )
        : creator.raydiumPoolId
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
    const numShares = Math.floor(parseFloat(ammSellAmount) || 0);
    if (numShares <= 0) {
      setAmmError("Enter a valid number of shares to sell, or use Max.");
      return;
    }
    setAmmError(null);
    setAmmSig(null);
    setAmmLoading("sell");
    try {
      const sig = creator.marketProgramVersion === "v2"
        ? await sendAmmSellTx(
          connection,
          wallet,
          creator.tokenMint,
          creator.poolStatePda ?? null,
          numShares,
          slippageBps ?? undefined
        )
        : creator.raydiumPoolId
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
      if (shares <= 0) {
        setAmmError("You have no shares to sell.");
        return;
      }
      setUserSellBalanceShares(shares);

      // For V2 AMM: cap sell by real_sol_reserves to avoid on-chain overflow
      let sellable = Math.floor(shares * 0.99);
      if (creator.marketProgramVersion === "v2" && creator.poolStatePda) {
        try {
          const { AnchorProvider, Program } = await import("@coral-xyz/anchor");
          const idl = (await import("@/lib/idl/creator_market_v2.json")).default;
          const V2_PROGRAM_ID = new PublicKey("5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED");
          const adapted = { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction!, signAllTransactions: wallet.signAllTransactions! } as any;
          const provider = new AnchorProvider(connection, adapted, {});
          const program = new Program(idl as any, provider) as any;
          const ps = await program.account.poolState.fetch(new PublicKey(creator.poolStatePda));
          const vSol = BigInt(ps.virtualSolReserves.toString());
          const vTok = BigInt(ps.virtualTokenReserves.toString());
          const rSol = BigInt(ps.realSolReserves.toString());
          if (vSol > rSol) {
            const maxByLiquidity = Number((rSol * vTok) / (vSol - rSol));
            sellable = Math.min(sellable, Math.floor(maxByLiquidity * 0.99));
          } else {
            sellable = 0;
          }
        } catch (_) { /* fallback to balance-based max */ }
      }

      if (sellable > 0) {
        setAmmSellAmount(String(sellable));
      } else {
        setAmmError("Pool has insufficient SOL liquidity to buy back tokens right now.");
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
                <div className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#08080f]"
                  style={{ background: "#00ff88", boxShadow: "0 0 7px #00ff88" }} />
              </div>

              {/* Name + meta */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 mb-1 flex-wrap">
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-none">{creator.displayName}</h2>
                  {creator.category && (
                    <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full"
                      style={{ background: "rgba(139,92,246,0.12)", border: "1px solid rgba(139,92,246,0.25)", color: "#8B5CF6" }}>
                      {creator.category}
                    </span>
                  )}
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
                <div
                  className="text-2xl font-black font-mono leading-none transition-colors duration-300"
                  style={{
                    color: priceFlash === "up" ? "#00ff88" : priceFlash === "down" ? "#ef4444" : "#00f2ff",
                    textShadow: priceFlash === "up"
                      ? "0 0 20px rgba(0,255,136,0.6)"
                      : priceFlash === "down"
                      ? "0 0 20px rgba(239,68,68,0.6)"
                      : "0 0 20px rgba(0,242,255,0.35)",
                  }}
                >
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
          {creator.status === "IPO_ACTIVE" && creator.presaleProgressPct != null && (
            <div className="relative z-10 px-6 pt-4">
              <div className="flex items-center justify-between text-[10px] mb-1.5">
                <span className="font-bold uppercase tracking-widest text-neon-green/70">IPO Progress</span>
                <span className="font-mono text-white/40">{Math.round(creator.presaleProgressPct)}% sold</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, creator.presaleProgressPct)}%`,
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
                  value: (() => {
                    if (!creator.metrics?.length) return "—";
                    // Deduplicate by platform, take latest per platform, sum all
                    const seen = new Set<string>();
                    let total = 0;
                    for (const m of creator.metrics) {
                      if (m.platform && !seen.has(m.platform)) {
                        seen.add(m.platform);
                        total += Number(m.subscribers ?? 0);
                      }
                    }
                    if (total === 0) return "—";
                    if (total >= 1_000_000) return `${(total / 1_000_000).toFixed(1)}M`;
                    if (total >= 1_000) return `${(total / 1_000).toFixed(0)}K`;
                    return String(total);
                  })(),
                  accent: "#00ff88",
                },
                {
                  label: "Liquidity",
                  value: formattedLiquidity,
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

        {/* Dividend Yield Calculator + Community Links — side by side */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-6 items-start">
          {/* Left: Dividend Calculator */}
          <DividendYieldCalculator
            offeredShares={creator.offeredShares}
            dividendRounds={dividendsData?.rounds ?? []}
            pricePerTokenLamports={price?.pricePerToken ?? null}
            solUsdPrice={solUsdPrice}
          />

          {/* Right: Community Links (only if present, otherwise col collapses) */}
          {(creator.discordLink || creator.telegramLink) && (
            <div className="rounded-2xl overflow-hidden h-full" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(0,242,255,0.15)" }}>
              <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#00f2ff", boxShadow: "0 0 8px #00f2ff", display: "inline-block", flexShrink: 0 }} />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Community</span>
              </div>
              <div className="p-4 space-y-2">
                {[
                  creator.discordLink && { href: creator.discordLink, label: "Join Discord", color: "#5865F2", icon: (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057.099 18.08.112 18.102.13 18.115a19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03z"/></svg>
                  )},
                  creator.telegramLink && { href: creator.telegramLink, label: "Join Telegram", color: "#0088cc", icon: (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.96 6.504-1.356 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>
                  )},
                ].filter(Boolean).map((item: any) => {
                  const minShares = creator.communityMinShares ? Number(creator.communityMinShares) : 0;
                  const userShares = userSellBalanceShares ?? 0;
                  const isLocked = minShares > 0 && userShares < minShares;
                  return (
                    <div key={item.label} className="flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all"
                      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <span style={{ color: item.color }}>{item.icon}</span>
                      <span className="flex-1 text-sm font-medium text-white/70">{item.label}</span>
                      {isLocked ? (
                        <div className="flex items-center gap-1.5 text-[10px] text-white/30">
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                          {minShares.toLocaleString()}+ shares
                        </div>
                      ) : (
                        <a href={item.href} target="_blank" rel="noopener noreferrer"
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg transition-all"
                          style={{ background: `${item.color}18`, border: `1px solid ${item.color}40`, color: item.color }}>
                          Join →
                        </a>
                      )}
                    </div>
                  );
                })}
                {(creator.communityMinShares ? Number(creator.communityMinShares) : 0) > 0 && (
                  <p className="text-[10px] text-white/20 text-center pt-1">
                    Hold {Number(creator.communityMinShares).toLocaleString()} shares to unlock community access
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Updates / Announcements — full width */}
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

        {/* Discussion */}
        {creator.tokenMint && (() => {
          const minShares = Number(discussionMinShares ?? 1);
          const userShares = userSellBalanceShares ?? 0;
          const canAccess = userShares >= minShares;
          const walletStr = wallet.publicKey?.toBase58() ?? "";
          const isPageCreator = walletStr === commentCreatorWallet;

          function walletGrad(w: string): string {
            const h1 = [...w.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
            const h2 = (h1 + 60) % 360;
            return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
          }

          function holdDuration(since: string | null): string | null {
            if (!since) return null;
            const days = Math.floor((Date.now() - new Date(since).getTime()) / 86400000);
            if (days < 1) return "<1 day";
            if (days === 1) return "1 day";
            if (days < 30) return `${days} days`;
            if (days < 365) return `${Math.floor(days / 30)} months`;
            return `${Math.floor(days / 365)} years`;
          }

          return (
            <div className="mt-6 rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(0,242,255,0.15)" }}>
              <div className="flex items-center gap-2 px-5 py-3 border-b border-white/[0.06]">
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#00f2ff", boxShadow: "0 0 8px #00f2ff", display: "inline-block" }} />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Discussion</span>
                <span className="ml-auto text-[10px] text-cyan-400/50 font-mono">{commentCount} comment{commentCount !== 1 ? "s" : ""}</span>
              </div>

              {!canAccess ? (
                /* Locked state */
                <div className="px-5 py-8 text-center">
                  <div className="flex items-center justify-center gap-2 mb-3">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#00f2ff" strokeWidth="2" opacity="0.5">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                    </svg>
                    <span className="text-sm text-white/50">Holder-Gated Discussion</span>
                  </div>
                  <p className="text-[12px] text-white/30 mb-4">
                    Hold at least <strong className="text-neon-cyan">{minShares.toLocaleString()}</strong> shares to join the discussion
                  </p>
                  {!wallet.publicKey && (
                    <p className="text-[11px] text-white/20">Connect your wallet to check access</p>
                  )}
                </div>
              ) : (
                <div>
                  {/* Comment input */}
                  {authenticated && (
                    <div className="px-5 py-4 border-b border-white/[0.04]">
                      <textarea
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Share your thoughts..."
                        maxLength={1000}
                        rows={2}
                        className="w-full bg-white/[0.03] border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-white/80 placeholder-white/20 resize-none focus:outline-none focus:border-neon-cyan/30 transition-colors"
                      />
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-[10px] text-white/20">{commentBody.length}/1000</span>
                        <button
                          disabled={!commentBody.trim() || commentPosting}
                          onClick={async () => {
                            setCommentPosting(true);
                            setCommentError(null);
                            try {
                              await postComment(commentBody.trim());
                              setCommentBody("");
                            } catch (e: any) {
                              setCommentError(e?.message || "Failed to post");
                            } finally {
                              setCommentPosting(false);
                            }
                          }}
                          className="text-[11px] font-bold px-4 py-1.5 rounded-lg transition-all disabled:opacity-30"
                          style={{ background: "rgba(0,242,255,0.1)", border: "1px solid rgba(0,242,255,0.3)", color: "#00f2ff" }}
                        >
                          {commentPosting ? "Posting..." : "Post"}
                        </button>
                      </div>
                      {commentError && (
                        <p className="text-[11px] text-red-400 mt-1">{commentError}</p>
                      )}
                    </div>
                  )}

                  {/* Comment list */}
                  {commentsLoading && comments.length === 0 ? (
                    <div className="px-5 py-6 text-center">
                      <span className="text-[11px] text-white/20 animate-pulse">Loading comments...</span>
                    </div>
                  ) : comments.length === 0 ? (
                    <div className="px-5 py-6 text-center">
                      <span className="text-[11px] text-white/20">No comments yet. Be the first to share your thoughts!</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-white/[0.04]">
                      {comments.map((c) => {
                        const isAuthor = walletStr === c.walletAddress;
                        const isCreatorComment = c.walletAddress === commentCreatorWallet;
                        const shares = Number(c.sharesAtPost);
                        const dur = holdDuration(c.holdingSince);

                        return (
                          <div key={c.id} className="px-5 py-3 group hover:bg-white/[0.015] transition-colors">
                            <div className="flex items-start gap-2.5">
                              {/* Avatar */}
                              {c.commenterAvatarUrl ? (
                                <Image src={c.commenterAvatarUrl} alt="" width={24} height={24} className="w-6 h-6 rounded-full flex-shrink-0 mt-0.5 object-cover" unoptimized />
                              ) : (
                                <div className="w-6 h-6 rounded-full flex-shrink-0 mt-0.5" style={{ background: walletGrad(c.walletAddress) }} />
                              )}

                              <div className="flex-1 min-w-0">
                                {/* Header row */}
                                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                                  <Link href={c.commenterHandle ? `/creators/${c.commenterHandle}` : `/user/${c.walletAddress}`} className="text-[11px] font-mono text-white/50 hover:text-neon-cyan transition-colors">
                                    {c.commenterHandle ? `@${c.commenterHandle}` : shortenAddress(c.walletAddress)}
                                  </Link>
                                  {isCreatorComment && (
                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: "rgba(139,92,246,0.15)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}>
                                      Creator
                                    </span>
                                  )}
                                  <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ background: "rgba(0,242,255,0.06)", color: "rgba(0,242,255,0.6)" }}>
                                    {shares.toLocaleString()} shares
                                  </span>
                                  {dur && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded" style={{ background: "rgba(139,92,246,0.06)", color: "rgba(139,92,246,0.6)" }}>
                                      Holding {dur}
                                    </span>
                                  )}
                                  <span className="text-[9px] text-white/15 ml-auto flex-shrink-0">
                                    {new Date(c.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                  </span>
                                </div>

                                {/* Body */}
                                <p className="text-[12px] text-white/55 leading-relaxed break-words">{c.body}</p>
                              </div>

                              {/* Delete button */}
                              {(isAuthor || isPageCreator) && (
                                <button
                                  onClick={() => removeComment(c.id)}
                                  className="opacity-0 group-hover:opacity-100 text-white/20 hover:text-red-400 transition-all flex-shrink-0 mt-0.5"
                                  title="Delete comment"
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                                  </svg>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Load more */}
                  {hasMoreComments && (
                    <div className="px-5 py-3 border-t border-white/[0.04] text-center">
                      <button
                        onClick={loadMoreComments}
                        disabled={commentsLoading}
                        className="text-[11px] text-neon-cyan/60 hover:text-neon-cyan transition-colors disabled:opacity-30"
                      >
                        {commentsLoading ? "Loading..." : "Load more comments"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Milestones & Goals */}
        {milestonesData && milestonesData.milestones.length > 0 && (
          <div className="mt-6 rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(251,191,36,0.15)" }}>
            <div className="flex items-center gap-2 px-5 py-3 border-b border-white/[0.06]">
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fbbf24", boxShadow: "0 0 8px #fbbf24", display: "inline-block" }} />
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Milestones & Goals</span>
              <span className="ml-auto text-[10px] text-amber-400/50 font-mono">{milestonesData.milestones.length}</span>
            </div>
            <div className="divide-y divide-white/[0.04]">
              {milestonesData.milestones.map((m) => {
                const yesShares = Number(m.yesShares);
                const circulating = Number(milestonesData.circulatingSupply ?? 0);
                const threshold51 = circulating > 0 ? circulating * 0.51 : 1;
                const progressPct = Math.min(100, (yesShares / threshold51) * 100);
                const deadlineDate = new Date(m.deadline);
                const isPast = deadlineDate < new Date();
                const statusColor: Record<string, string> = {
                  VOTING: "#fbbf24",
                  ACCEPTED: "#00ff88",
                  REJECTED: "#f87171",
                  COMPLETED: "#00f2ff",
                  FAILED: "#6b7280",
                };
                const metricLabel: Record<string, string> = {
                  SUBSCRIBERS: "subscribers",
                  AVG_VIEWS: "avg views",
                  WATCH_TIME_HOURS: "watch hours",
                  REVENUE_USD: "revenue USD",
                };
                return (
                  <div key={m.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="text-[13px] font-bold text-white/90">{m.title}</span>
                          <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded"
                            style={{ background: `${statusColor[m.status]}18`, border: `1px solid ${statusColor[m.status]}40`, color: statusColor[m.status] }}>
                            {m.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-white/35">
                          Target: <strong className="text-white/60">{Number(m.targetValue).toLocaleString()} {metricLabel[m.metricType] ?? m.metricType}</strong>
                          {" · "}
                          {isPast ? "Ended" : `Deadline: ${deadlineDate.toLocaleDateString()}`}
                        </p>
                        {m.description && (
                          <p className="text-[11px] text-white/45 mt-1 leading-relaxed">{m.description}</p>
                        )}
                      </div>
                    </div>

                    {/* Progress bar (YES votes) */}
                    {m.status === "VOTING" && (
                      <div className="mb-3">
                        <div className="h-1.5 rounded-full overflow-hidden mb-1.5" style={{ background: "rgba(255,255,255,0.05)" }}>
                          <div className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${progressPct}%`, background: "linear-gradient(90deg, #00ff88, #00c853)", boxShadow: "0 0 8px rgba(0,255,136,0.4)" }} />
                        </div>
                        <div className="flex justify-between text-[9px] text-white/25 font-mono">
                          <span>YES: {Number(m.yesShares).toLocaleString()} shares</span>
                          <span>NO: {Number(m.noShares).toLocaleString()} shares</span>
                        </div>
                      </div>
                    )}

                    {/* Vote buttons */}
                    {m.status === "VOTING" && !isPast && (userSellBalanceShares ?? 0) > 0 && (
                      <div className="flex items-center gap-2">
                        {m.userVote === true && (
                          <span className="text-[10px] text-neon-green font-bold">You voted YES</span>
                        )}
                        {m.userVote === false && (
                          <span className="text-[10px] text-red-400 font-bold">You voted NO</span>
                        )}
                        {m.userVote === null && (
                          <>
                            <button
                              disabled={votingId === m.id}
                              onClick={async () => {
                                setVotingId(m.id);
                                setVoteError(null);
                                try {
                                  await voteMilestone(m.id, true);
                                  await refetchMilestones();
                                } catch (e: any) {
                                  setVoteError({ milestoneId: m.id, message: e?.message || "Vote failed. Please try again." });
                                } finally {
                                  setVotingId(null);
                                }
                              }}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                              style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }}
                            >
                              ✓ YES
                            </button>
                            <button
                              disabled={votingId === m.id}
                              onClick={async () => {
                                setVotingId(m.id);
                                setVoteError(null);
                                try {
                                  await voteMilestone(m.id, false);
                                  await refetchMilestones();
                                } catch (e: any) {
                                  setVoteError({ milestoneId: m.id, message: e?.message || "Vote failed. Please try again." });
                                } finally {
                                  setVotingId(null);
                                }
                              }}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                              style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }}
                            >
                              ✗ NO
                            </button>
                            {voteError?.milestoneId === m.id && votingId === null && (
                              <span className="text-[10px] text-red-400 font-medium ml-1">{voteError.message}</span>
                            )}
                          </>
                        )}
                      </div>
                    )}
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
