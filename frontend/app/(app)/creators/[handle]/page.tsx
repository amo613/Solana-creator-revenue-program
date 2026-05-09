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
import SimilarCreators from "@/components/creators/SimilarCreators";
import LiquidityPoolPanel from "@/components/creators/LiquidityPoolPanel";
import { useTradeEffect } from "@/components/TradeSuccessEffect";
import RevenueVerifiedBadge from "@/components/RevenueVerifiedBadge";

type Tab = "overview" | "trades" | "holders" | "dividends" | "milestones" | "social" | "about";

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
  const { data: historyData, loading: historyLoading } = useTradeHistory(tokenMint, lastTradeTs);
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
  const [, setTokenDecimals] = useState(0);
  const [slippageBps, setSlippageBps] = useState<number | null>(100);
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
  const [activeTab, setActiveTab] = useState<Tab>("overview");

  useEffect(() => {
    if (!holdersData?.holders || !wallet.publicKey) return;
    const walletStr = wallet.publicKey.toBase58();
    const idx = holdersData.holders.findIndex((h) => h.wallet === walletStr);
    const currentRank = idx >= 0 ? idx + 1 : null;
    const prev = prevHolderRankRef.current;
    if (currentRank !== null && currentRank <= 10 && (prev === null || prev > 10)) {
      triggerEffect("buy", `You're now a Top ${currentRank} holder of @${params.handle}!`);
    }
    prevHolderRankRef.current = currentRank;
  }, [holdersData, wallet.publicKey]);

  const solUsdPrice = useSolPrice();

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

  useEffect(() => {
    if (!price?.pricePerToken) return;
    const prev = prevPriceRef.current;
    prevPriceRef.current = price.pricePerToken;
    if (prev !== null && prev !== price.pricePerToken) {
      const direction = parseFloat(price.pricePerToken) > parseFloat(prev) ? "up" : "down";
      setPriceFlash(direction);
      const t = setTimeout(() => setPriceFlash(null), 600);
      return () => clearTimeout(t);
    }
  }, [price?.pricePerToken]);

  const marketCapUsd = price?.pricePerToken && solUsdPrice !== null
    ? parseFloat(price.pricePerToken) * solUsdPrice
    : null;

  let formattedMarketCap = "—";
  if (marketCapUsd !== null && marketCapUsd > 0) {
    if (marketCapUsd >= 1_000_000) formattedMarketCap = `$${(marketCapUsd / 1_000_000).toFixed(2)}M`;
    else if (marketCapUsd >= 1_000) formattedMarketCap = `$${(marketCapUsd / 1_000).toFixed(2)}k`;
    else formattedMarketCap = `$${marketCapUsd.toFixed(2)}`;
  }

  const liquidityUsd = realSolReserves !== null && solUsdPrice !== null
    ? (Number(realSolReserves) / 1e9) * solUsdPrice
    : null;
  let formattedLiquidity = "—";
  if (liquidityUsd !== null && liquidityUsd > 0) {
    if (liquidityUsd >= 1_000_000) formattedLiquidity = `$${(liquidityUsd / 1_000_000).toFixed(2)}M`;
    else if (liquidityUsd >= 1_000) formattedLiquidity = `$${(liquidityUsd / 1_000).toFixed(2)}k`;
    else formattedLiquidity = `$${liquidityUsd.toFixed(2)}`;
  }

  const positionValueSol = userSellBalanceShares !== null && price?.pricePerToken
    ? (userSellBalanceShares * Number(price.pricePerToken)) / 1e9
    : null;

  // Dividend yield: rounds that actually fall within the trailing 12 months
  const divYieldPct = (() => {
    if (!dividendsData?.rounds?.length || !price?.pricePerToken || solUsdPrice === null || !creator?.offeredShares) return null;
    const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    const validRounds = dividendsData.rounds.filter(
      r => r.totalPayoutUsdc && Number(r.totalPayoutUsdc) > 0 && new Date(r.createdAt) >= cutoff
    );
    if (!validRounds.length) return null;
    const totalPayoutUsd = validRounds.reduce((s, r) => s + Number(r.totalPayoutUsdc), 0) / 1e6;
    const pricePerShareUsd = Number(price.pricePerToken) / 1e9 * solUsdPrice;
    if (pricePerShareUsd <= 0) return null;
    const marketCapOffered = Number(creator.offeredShares) * pricePerShareUsd;
    if (marketCapOffered <= 0) return null;
    return (totalPayoutUsd / marketCapOffered) * 100;
  })();
  const formattedDivYield = divYieldPct !== null ? `${divYieldPct.toFixed(2)}%` : "—";

  async function handleIpoBuy() {
    if (!creator?.tokenMint || !wallet.publicKey || !wallet.signTransaction || !wallet.sendTransaction) return;
    const numShares = parseInt(ipoAmount, 10) || 0;
    if (numShares <= 0) { setIpoError("Enter a valid number of shares (minimum 1)"); return; }
    if (creator.offeredShares && numShares > Number(creator.offeredShares)) {
      setIpoError(`Cannot buy more than ${Number(creator.offeredShares).toLocaleString()} offered shares`);
      return;
    }
    setIpoError(null); setIpoSuccessSig(null); setIpoBuying(true);
    try {
      const isV2 = creator.marketProgramVersion === "v2";
      const sig = isV2
        ? await sendBuyPresaleTxV2(connection, wallet, creator.tokenMint, numShares)
        : await sendBuyPresaleTx(connection, wallet, creator.tokenMint, numShares);
      setIpoSuccessSig(sig);
      setIpoAmount("");
      setBalanceRefreshKey((k) => k + 1);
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
    setAmmError(null); setAmmSig(null); setAmmLoading("buy");
    try {
      const sig = creator.marketProgramVersion === "v2"
        ? await sendAmmBuyTx(connection, wallet, creator.tokenMint, creator.poolStatePda ?? null, solAmount, slippageBps ?? undefined)
        : creator.raydiumPoolId
        ? await sendRaydiumBuyTx(connection, wallet, creator.tokenMint, creator.raydiumPoolId, solAmount, slippageBps)
        : await sendJupiterBuyTx(connection, wallet, creator.tokenMint, solAmount, slippageBps);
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
    if (numShares <= 0) { setAmmError("Enter a valid number of shares to sell, or use Max."); return; }
    setAmmError(null); setAmmSig(null); setAmmLoading("sell");
    try {
      const sig = creator.marketProgramVersion === "v2"
        ? await sendAmmSellTx(connection, wallet, creator.tokenMint, creator.poolStatePda ?? null, numShares, slippageBps ?? undefined)
        : creator.raydiumPoolId
        ? await sendRaydiumSellTx(connection, wallet, creator.tokenMint, creator.raydiumPoolId, numShares, slippageBps)
        : await sendJupiterSellTx(connection, wallet, creator.tokenMint, numShares, slippageBps);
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
    setMaxLoading(true); setAmmError(null);
    try {
      const mintPk = new PublicKey(creator.tokenMint);
      const ata = getAssociatedTokenAddressSync(mintPk, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID);
      const info = await connection.getTokenAccountBalance(ata);
      const raw = info.value.amount;
      const decimals = info.value.decimals;
      setTokenDecimals(decimals);
      const shares = Number(raw) / 10 ** decimals;
      if (shares <= 0) { setAmmError("You have no shares to sell."); return; }
      setUserSellBalanceShares(shares);
      let sellable = Math.floor(shares * 0.99);
      if (creator.marketProgramVersion === "v2" && creator.poolStatePda) {
        try {
          const { AnchorProvider, Program } = await import("@coral-xyz/anchor");
          const idl = (await import("@/lib/idl/creator_market_v2.json")).default;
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
        } catch (_) { }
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

  useEffect(() => {
    if (!creator?.tokenMint || !wallet.publicKey || !connection) {
      setUserSellBalanceShares(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const tokenMintLocal = creator?.tokenMint;
        if (!tokenMintLocal) return;
        const mintPk = new PublicKey(tokenMintLocal);
        const owner = wallet.publicKey;
        if (!owner) return;
        const ata = getAssociatedTokenAddressSync(mintPk, owner, true, TOKEN_2022_PROGRAM_ID);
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
    return () => { cancelled = true; };
  }, [creator?.tokenMint, wallet.publicKey, connection, balanceRefreshKey]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="animate-pulse space-y-4">
          <div className="h-40 rounded-2xl" style={{ background: "rgba(255,255,255,0.04)" }} />
          <div className="h-8 rounded-xl w-64" style={{ background: "rgba(255,255,255,0.04)" }} />
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
            <div className="h-96 rounded-2xl" style={{ background: "rgba(255,255,255,0.04)" }} />
            <div className="h-96 rounded-2xl" style={{ background: "rgba(255,255,255,0.04)" }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !creator) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="panel text-center py-12">
          <h2 className="text-xl font-semibold text-red-400 mb-2">Creator not found</h2>
          <Link href="/creators" style={{ color: "var(--lime)" }} className="text-sm hover:underline">
            ← Back to creators
          </Link>
        </div>
      </div>
    );
  }

  const platformCounts = (() => {
    if (!creator?.metrics?.length) return [];
    const seen = new Set<string>();
    const result: { platform: string; count: number }[] = [];
    for (const m of creator.metrics) {
      if (m.platform && !seen.has(m.platform)) {
        seen.add(m.platform);
        const n = Number((m as any).subscribers ?? 0);
        if (n > 0) result.push({ platform: m.platform, count: n });
      }
    }
    return result;
  })();

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview",   label: "Overview"   },
    { id: "trades",     label: "Trades"     },
    { id: "holders",    label: "Holders"    },
    { id: "dividends",  label: "Dividends"  },
    { id: "milestones", label: "Milestones" },
    { id: "social",     label: "Social"     },
    { id: "about",      label: "About"      },
  ];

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
    <>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* ── Creator Header ───────────────────────────────────────── */}
        <section style={{ borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(210,255,58,0.03)" }}>
          <div className="px-0 pt-6 pb-6">
            {/* Breadcrumb */}
            <div className="flex items-center gap-2 text-[12px] font-mono mb-5" style={{ color: "var(--ink-3)" }}>
              <Link href="/creators" style={{ color: "var(--ink-3)" }} className="hover:text-white transition-colors">Creators</Link>
              <span style={{ color: "var(--ink-4)" }}>/</span>
              <span style={{ color: "var(--ink-1)" }}>${creator.handle?.toUpperCase().slice(0, 8)}</span>
            </div>

            <div className="flex items-start gap-6">
              {/* Avatar */}
              <div className="flex-shrink-0 relative">
                <div
                  className="w-[88px] h-[88px] rounded-full overflow-hidden flex items-center justify-center font-mono font-semibold text-[38px]"
                  style={{
                    background: "linear-gradient(135deg, rgba(210,255,58,0.22), rgba(210,255,58,0.44))",
                    border: "1px solid rgba(255,255,255,0.1)",
                    color: "var(--lime)",
                  }}
                >
                  {creator.avatarUrl ? (
                    <Image src={creator.avatarUrl} alt={creator.displayName} width={88} height={88}
                      className="w-full h-full object-cover" unoptimized />
                  ) : (
                    <span>{(creator.handle ?? "")[0]?.toUpperCase() ?? "?"}</span>
                  )}
                </div>
                <div
                  className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 rounded-full border-2"
                  style={{ background: "#3ddc97", borderColor: "var(--bg-0)" }}
                />
              </div>

              {/* Name + meta */}
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-3 flex-wrap mb-2">
                  <h1 className="text-[32px] font-medium leading-none tracking-tight" style={{ letterSpacing: "-0.025em" }}>
                    {creator.displayName}
                  </h1>
                  <span className="font-mono text-[15px]" style={{ color: "var(--ink-3)" }}>
                    ${creator.handle?.toUpperCase().slice(0, 8)}
                  </span>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap mb-2.5">
                  {creator.category && (
                    <span
                      className="chip font-mono text-[11px] uppercase tracking-[0.04em] px-2.5 py-1"
                      style={{ borderColor: "rgba(210,255,58,0.25)", color: "var(--lime)", background: "rgba(210,255,58,0.08)" }}
                    >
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

                <div
                  className="flex gap-5 text-[12px] font-mono flex-wrap"
                  style={{ color: "var(--ink-2)" }}
                >
                  {platformCounts.map(({ platform, count }) => {
                    const fmt = count >= 1_000_000 ? `${(count/1_000_000).toFixed(1)}M` : count >= 1_000 ? `${(count/1_000).toFixed(0)}K` : String(count);
                    const icons: Record<string, React.ReactNode> = {
                      YOUTUBE: <svg viewBox="0 0 24 24" width="11" height="11" fill="#ff5a6a"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8z"/></svg>,
                      TWITTER: <svg viewBox="0 0 24 24" width="11" height="11" fill="rgba(231,233,234,0.7)"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>,
                      TIKTOK: <svg viewBox="0 0 24 24" width="11" height="11" fill="white"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34l-.01-8.83a8.25 8.25 0 0 0 4.84 1.55V4.58a4.85 4.85 0 0 1-1.06-.11z"/></svg>,
                      INSTAGRAM: <svg viewBox="0 0 24 24" width="11" height="11" fill="url(#ig)"><defs><linearGradient id="ig" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stopColor="#f09433"/><stop offset="25%" stopColor="#e6683c"/><stop offset="50%" stopColor="#dc2743"/><stop offset="75%" stopColor="#cc2366"/><stop offset="100%" stopColor="#bc1888"/></linearGradient></defs><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z"/></svg>,
                    };
                    return (
                      <span key={platform} className="flex items-center gap-1">
                        {icons[platform] || null}
                        {fmt}
                      </span>
                    );
                  })}
                  {(creator as any).createdAt && (
                    <>
                      <span style={{ color: "var(--ink-4)" }}>·</span>
                      <span>Listed {new Date(String((creator as any).createdAt)).toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" })}</span>
                    </>
                  )}
                  {creator.tokenMint && (
                    <>
                      <span style={{ color: "var(--ink-4)" }}>·</span>
                      <a
                        href={solscanTokenUrl(creator.tokenMint)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-white transition-colors"
                      >
                        Contract {creator.tokenMint.slice(0, 4)}…{creator.tokenMint.slice(-4)} ↗
                      </a>
                    </>
                  )}
                </div>
              </div>

              {/* Price (top right) */}
              <div className="hidden sm:flex flex-col items-end flex-shrink-0">
                <div
                  className="font-mono text-[10px] uppercase tracking-[0.08em] mb-1"
                  style={{ color: "var(--ink-3)" }}
                >
                  Last Price
                </div>
                <div
                  className="font-mono tabular leading-none transition-colors duration-300"
                  style={{
                    fontSize: 44,
                    fontWeight: 500,
                    letterSpacing: "-0.035em",
                    color: priceFlash === "up" ? "var(--up)" : priceFlash === "down" ? "var(--down)" : "var(--ink-0)",
                  }}
                >
                  {(() => {
                    const priceLamports = price?.pricePerToken ? Number(price.pricePerToken) : null;
                    if (priceLamports === null) return "—";
                    const priceSol = priceLamports / 1e9;
                    return `${priceSol.toFixed(9)} SOL`;
                  })()}
                </div>
                <div className="flex items-center gap-2 mt-2 justify-end">
                  {(() => {
                    const pct = price?.changePct24h;
                    if (pct == null) return (
                      <span className="font-mono text-[11px] px-2.5 py-1 rounded" style={{ background: "var(--bg-2)", color: "var(--ink-3)" }}>—</span>
                    );
                    const isUp = pct >= 0;
                    return (
                      <span
                        className="font-mono text-[11px] px-2.5 py-1 rounded"
                        style={{
                          background: isUp ? "rgba(61,220,151,0.12)" : "rgba(255,90,106,0.1)",
                          border: `1px solid ${isUp ? "rgba(61,220,151,0.25)" : "rgba(255,90,106,0.25)"}`,
                          color: isUp ? "var(--up)" : "var(--down)",
                        }}
                      >
                        {isUp ? "+" : ""}{pct.toFixed(2)}%
                      </span>
                    );
                  })()}
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>24H</span>
                </div>
                <div className="flex gap-1.5 mt-3 flex-wrap justify-end">
                  {creator.tokenMint && (
                    <a
                      href={solscanTokenUrl(creator.tokenMint)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost flex items-center gap-1.5 text-[12px]"
                      style={{ padding: "7px 11px" }}
                    >
                      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 2h6v6M10 2L4 8M3 3v7h7"/></svg>
                      Solscan
                    </a>
                  )}
                  <Link
                    href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                    className="btn btn-ghost flex items-center gap-1.5 text-[12px]"
                    style={{ padding: "7px 11px" }}
                  >
                    <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="7" cy="7" r="5.5"/><path d="M7 4v6M5 5.5c0 .8.7 1.2 2 1.5s2 .7 2 1.5-.7 1.2-2 1.2-2-.4-2-1.2"/></svg>
                    Dividends
                  </Link>
                  {authenticated && (
                    <button
                      onClick={() => toggleWatch(creator.handle)}
                      className="btn btn-ghost flex items-center gap-1.5 text-[12px]"
                      style={isWatched
                        ? { padding: "7px 11px", color: "#fbbf24", borderColor: "rgba(251,191,36,0.3)" }
                        : { padding: "7px 11px" }
                      }
                    >
                      <svg width="10" height="10" viewBox="0 0 12 12" fill={isWatched ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8"><path d="M6 1l1.5 3.2 3.5.5-2.5 2.4.6 3.4L6 8.9 2.9 10.5l.6-3.4L1 4.7l3.5-.5L6 1z"/></svg>
                      {isWatched ? "Watching" : "Watch"}
                    </button>
                  )}
                  {authenticated && creator.tokenMint && (
                    <button
                      onClick={() => { setShowAlertModal(true); setAlertMsg(null); }}
                      className="btn btn-ghost flex items-center gap-1.5 text-[12px]"
                      style={{ padding: "7px 11px" }}
                    >
                      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 5a3 3 0 016 0v2l1 2H2l1-2V5z"/><path d="M5 10a1 1 0 002 0"/></svg>
                      Alert
                    </button>
                  )}
                  <a
                    href="https://faucet.solana.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary flex items-center gap-1.5 text-[12px]"
                    style={{ padding: "7px 14px" }}
                  >
                    Get Airdrop
                  </a>
                </div>
              </div>
            </div>

            {/* IPO progress bar */}
            {creator.status === "IPO_ACTIVE" && creator.presaleProgressPct != null && (
              <div className="mt-5">
                <div className="flex items-center justify-between text-[10px] font-mono mb-1.5">
                  <span style={{ color: "rgba(61,220,151,0.7)" }}>IPO Progress</span>
                  <span style={{ color: "var(--ink-3)" }}>{Math.round(creator.presaleProgressPct)}% sold</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, creator.presaleProgressPct)}%`, background: "var(--up)" }}
                  />
                </div>
              </div>
            )}

            {/* Stats strip */}
            <div
              className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-7 mt-6"
              style={{
                background: "var(--bg-1)",
                border: "1px solid rgba(255,255,255,0.06)",
                borderRadius: 8,
              }}
            >
              {[
                { label: "Market Cap",    value: formattedMarketCap,                                                                          sub: undefined },
                { label: "Circ. Supply",  value: creator.offeredShares ? `${(Number(creator.offeredShares) / 1_000_000).toFixed(0)}M` : "—",   sub: undefined },
                { label: "Total Supply",  value: "1B",                                                                                         sub: "Fixed"   },
                { label: "Liquidity",     value: formattedLiquidity,                                                                           sub: undefined },
                { label: "Holders",       value: holdersData?.holders?.length ? holdersData.holders.length.toLocaleString() : "—",             sub: undefined },
                { label: "Div. Yield",    value: formattedDivYield,                                                                            sub: "Trailing 12mo" },
                { label: "Float",         value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—",                                  sub: undefined },
              ].map(({ label, value, sub }, i) => (
                <div
                  key={label}
                  className="px-4 py-3.5"
                  style={{ borderRight: i < 6 ? "1px solid rgba(255,255,255,0.06)" : "none" }}
                >
                  <div
                    className="font-mono text-[10px] uppercase tracking-[0.06em] mb-1"
                    style={{ color: "var(--ink-3)" }}
                  >
                    {label}
                  </div>
                  <div
                    className="font-mono tabular text-[17px] font-medium"
                    style={{ letterSpacing: "-0.015em" }}
                  >
                    {value}
                  </div>
                  {sub && (
                    <div className="text-[10px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                      {sub}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Sticky Tab Bar ───────────────────────────────────────── */}
        <div
          className="sticky z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8"
          style={{
            top: "94px",
            background: "var(--bg-0)",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <div className="flex items-center overflow-x-auto scrollbar-none max-w-7xl mx-auto" style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as any}>
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className="flex-shrink-0 px-[18px] py-[14px] text-[13px] transition-all relative"
                  style={{
                    color: active ? "var(--ink-0)" : "var(--ink-2)",
                    fontWeight: active ? 500 : 400,
                    borderBottom: active ? "2px solid var(--lime)" : "2px solid transparent",
                    marginBottom: -1,
                    textTransform: "capitalize",
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Main Two-Column Layout ───────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 mt-5 pb-10">

          {/* Left column — tab-controlled content */}
          <div className="min-w-0 space-y-5">

            {activeTab === "overview" && (
              <>
                {/* Price Chart */}
                <div className="panel overflow-hidden">
                  <PriceChart
                    chartRef={chartRef}
                    creator={creator}
                    price={price}
                    historyData={historyData}
                    historyLoading={historyLoading}
                  />
                </div>

                {/* Creator Activity + Top Holders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Creator Activity */}
                  <div className="panel overflow-hidden">
                    <div
                      className="flex items-center justify-between"
                      style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
                    >
                      <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
                        / Creator Activity
                      </span>
                      <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>live</span>
                    </div>
                    {announcements.length > 0 ? announcements.slice(0, 4).map((ann, i) => (
                      <div
                        key={ann.id}
                        className="flex gap-2.5"
                        style={{ padding: "12px 18px", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}
                      >
                        <div
                          className="w-6 h-6 rounded flex-shrink-0 flex items-center justify-center text-[10px]"
                          style={{ background: "var(--bg-2)", color: "var(--ink-2)" }}
                        >
                          ◆
                        </div>
                        <div className="flex-1 min-w-0">
                          <div
                            className="text-[12px] leading-snug"
                            style={{ color: "var(--ink-1)", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" } as any}
                          >
                            {ann.title}
                          </div>
                          <div className="flex gap-2.5 mt-0.5 text-[10px] font-mono" style={{ color: "var(--ink-3)" }}>
                            <span>{new Date(ann.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                          </div>
                        </div>
                      </div>
                    )) : (
                      <div className="px-5 py-8 text-center">
                        <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No recent activity</p>
                      </div>
                    )}
                  </div>

                  {/* Top Holders */}
                  <div className="panel overflow-hidden">
                    <div
                      className="flex items-center justify-between"
                      style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
                    >
                      <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
                        / Top Holders
                      </span>
                      <button
                        onClick={() => setActiveTab("holders")}
                        className="font-mono text-[11px] hover:text-white transition-colors"
                        style={{ color: "var(--ink-2)" }}
                      >
                        View all {holdersData?.holders?.length ? holdersData.holders.length.toLocaleString() : ""} →
                      </button>
                    </div>
                    {holdersData?.holders?.length ? (
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr className="font-mono text-[10px] uppercase" style={{ color: "var(--ink-3)" }}>
                            <th style={{ textAlign: "left", padding: "8px 18px", fontWeight: 400 }}>#</th>
                            <th style={{ textAlign: "left", padding: "8px 8px", fontWeight: 400 }}>Address</th>
                            <th style={{ textAlign: "right", padding: "8px 8px", fontWeight: 400 }}>Amount</th>
                            <th style={{ textAlign: "right", padding: "8px 18px", fontWeight: 400 }}>%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {holdersData.holders.slice(0, 6).map((h, i) => {
                            const rawBal = (h as any).balanceRaw ?? (h as any).balance ?? "0";
                            const pct = creator.offeredShares
                              ? ((Number(rawBal) / Number(creator.offeredShares)) * 100).toFixed(1)
                              : "—";
                            const amt = Number(rawBal);
                            const fmtAmt = amt >= 1_000_000
                              ? `${(amt / 1_000_000).toFixed(2)}M`
                              : amt >= 1_000
                              ? `${(amt / 1_000).toFixed(1)}K`
                              : String(amt);
                            return (
                              <tr key={h.wallet} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                                <td className="font-mono" style={{ padding: "9px 18px", color: "var(--ink-3)", fontSize: 11 }}>
                                  {String(i + 1).padStart(2, "0")}
                                </td>
                                <td className="font-mono" style={{ padding: "9px 8px", color: "var(--ink-1)", fontSize: 11 }}>
                                  {h.wallet.slice(0, 4)}…{h.wallet.slice(-4)}
                                </td>
                                <td className="font-mono tabular" style={{ padding: "9px 8px", textAlign: "right" }}>
                                  {fmtAmt}
                                </td>
                                <td className="font-mono tabular" style={{ padding: "9px 18px", textAlign: "right", color: "var(--ink-2)" }}>
                                  {pct}%
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    ) : (
                      <div className="px-5 py-8 text-center">
                        <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No holders yet</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Milestones + Dividends */}
                {(milestonesData?.milestones?.length || dividendsData?.rounds?.length) ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Milestones */}
                    <div className="panel overflow-hidden">
                      <div
                        className="flex items-center justify-between"
                        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
                      >
                        <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
                          / Milestones · Unlocks
                        </span>
                        {milestonesData?.milestones && (
                          <span className="font-mono text-[11px]" style={{ color: "var(--ink-2)" }}>
                            {milestonesData.milestones.filter(m => m.status === "COMPLETED" || m.status === "ACCEPTED").length} / {milestonesData.milestones.length} hit
                          </span>
                        )}
                      </div>
                      {milestonesData?.milestones?.slice(0, 4).map((m, i) => {
                        const done = m.status === "COMPLETED" || m.status === "ACCEPTED";
                        const inProgress = m.status === "VOTING";
                        const rejected = m.status === "REJECTED" || m.status === "FAILED";
                        const statusColor = done ? "var(--up)" : inProgress ? "var(--lime)" : rejected ? "var(--down)" : "var(--ink-3)";
                        const statusLabel = done ? "DONE" : inProgress ? "VOTING" : rejected ? m.status : "PENDING";
                        return (
                          <div
                            key={m.id}
                            className="flex items-center gap-3"
                            style={{ padding: "12px 18px", borderTop: i ? "1px solid rgba(255,255,255,0.06)" : "none" }}
                          >
                            <div
                              className="w-[22px] h-[22px] rounded-full flex-shrink-0 flex items-center justify-center text-[10px] font-bold"
                              style={{
                                background: done ? "rgba(61,220,151,0.12)" : inProgress ? "rgba(210,255,58,0.08)" : rejected ? "rgba(255,90,106,0.08)" : "var(--bg-3)",
                                border: `1px solid ${statusColor}40`,
                                color: statusColor,
                              }}
                            >
                              {done ? "✓" : inProgress ? "●" : rejected ? "✗" : "○"}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-[13px]" style={{ color: done ? "var(--ink-0)" : "var(--ink-2)" }}>
                                {m.title}
                              </div>
                            </div>
                            <span
                              className="font-mono text-[10px] uppercase tracking-[0.04em] px-2 py-0.5 rounded flex-shrink-0"
                              style={{
                                background: done ? "rgba(61,220,151,0.08)" : inProgress ? "rgba(210,255,58,0.08)" : rejected ? "rgba(255,90,106,0.08)" : "rgba(255,255,255,0.04)",
                                border: `1px solid ${statusColor}40`,
                                color: statusColor,
                              }}
                            >
                              {statusLabel}
                            </span>
                          </div>
                        );
                      })}
                      {!milestonesData?.milestones?.length && (
                        <div className="px-5 py-8 text-center">
                          <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No milestones yet</p>
                        </div>
                      )}
                    </div>

                    {/* Dividends */}
                    <div className="panel overflow-hidden">
                      <div
                        className="flex items-center justify-between"
                        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
                      >
                        <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
                          / Dividends
                        </span>
                        <Link
                          href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                          className="font-mono text-[11px] hover:text-white transition-colors"
                          style={{ color: "var(--ink-2)" }}
                        >
                          View all rounds →
                        </Link>
                      </div>
                      <div style={{ padding: 18, background: "linear-gradient(180deg, rgba(210,255,58,0.06), transparent)" }}>
                        <div className="font-mono text-[11px] uppercase tracking-[0.06em]" style={{ color: "var(--ink-3)" }}>
                          Your pending claim
                        </div>
                        <div className="font-mono tabular mt-1.5" style={{ fontSize: 32, fontWeight: 500, letterSpacing: "-0.03em", color: "var(--lime)" }}>
                          —
                        </div>
                        <div className="text-[11px] mt-0.5" style={{ color: "var(--ink-2)" }}>
                          {dividendsData?.rounds?.length
                            ? `${dividendsData.rounds.length} round${dividendsData.rounds.length !== 1 ? "s" : ""}`
                            : "No rounds yet"}
                        </div>
                        <Link
                          href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                          className="btn btn-primary flex items-center justify-center w-full mt-3.5"
                          style={{ fontSize: 13 }}
                        >
                          Claim Dividends
                        </Link>
                      </div>
                      {dividendsData?.rounds?.slice(0, 3).map((r: any) => (
                        <div
                          key={r.id}
                          className="flex justify-between items-center"
                          style={{ padding: "7px 18px", borderTop: "1px solid rgba(255,255,255,0.06)", fontSize: 12 }}
                        >
                          <span className="font-mono" style={{ color: "var(--ink-1)" }}>
                            Q{r.quarter} {r.year}
                          </span>
                          <span
                            className="font-mono text-[11px]"
                            style={{ color: r.status === "FUNDED" ? "var(--lime)" : "var(--ink-3)" }}
                          >
                            {r.status === "FUNDED" ? "Claimable now" : r.status === "SNAPSHOT_DONE" ? "Pending" : "Claimed"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}

            {activeTab === "trades" && (
              <TradeHistoryList historyData={historyData} historyLoading={historyLoading} />
            )}

            {activeTab === "holders" && (
              <HoldersList holdersData={holdersData} holdersLoading={holdersLoading} />
            )}

            {activeTab === "milestones" && (
              <div>
                {milestonesData && milestonesData.milestones.length > 0 ? (
                  <div className="panel overflow-hidden">
                    <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
                      <span className="w-2 h-2 rounded-full" style={{ background: "#fbbf24", boxShadow: "0 0 8px #fbbf24" }} />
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
                          VOTING: "#fbbf24", ACCEPTED: "#3ddc97", REJECTED: "#ff5a6a",
                          COMPLETED: "var(--lime)", FAILED: "#6b7280",
                        };
                        const metricLabel: Record<string, string> = {
                          SUBSCRIBERS: "subscribers", AVG_VIEWS: "avg views",
                          WATCH_TIME_HOURS: "watch hours", REVENUE_USD: "revenue USD",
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
                                  {" · "}{isPast ? "Ended" : `Deadline: ${deadlineDate.toLocaleDateString()}`}
                                </p>
                                {m.description && (
                                  <p className="text-[11px] text-white/45 mt-1 leading-relaxed">{m.description}</p>
                                )}
                              </div>
                            </div>
                            {m.status === "VOTING" && (
                              <div className="mb-3">
                                <div className="h-1.5 rounded-full overflow-hidden mb-1.5" style={{ background: "rgba(255,255,255,0.05)" }}>
                                  <div className="h-full rounded-full transition-all duration-700"
                                    style={{ width: `${progressPct}%`, background: "linear-gradient(90deg, #3ddc97, #00c853)", boxShadow: "0 0 8px rgba(61,220,151,0.4)" }} />
                                </div>
                                <div className="flex justify-between text-[9px] text-white/25 font-mono">
                                  <span>YES: {Number(m.yesShares).toLocaleString()} shares</span>
                                  <span>NO: {Number(m.noShares).toLocaleString()} shares</span>
                                </div>
                              </div>
                            )}
                            {m.status === "VOTING" && !isPast && (userSellBalanceShares ?? 0) > 0 && (
                              <div className="flex items-center gap-2">
                                {m.userVote === true && <span className="text-[10px] font-bold" style={{ color: "var(--up)" }}>You voted YES</span>}
                                {m.userVote === false && <span className="text-[10px] font-bold" style={{ color: "var(--down)" }}>You voted NO</span>}
                                {m.userVote === null && (
                                  <>
                                    <button
                                      disabled={votingId === m.id}
                                      onClick={async () => {
                                        setVotingId(m.id); setVoteError(null);
                                        try { await voteMilestone(m.id, true); await refetchMilestones(); }
                                        catch (e: any) { setVoteError({ milestoneId: m.id, message: e?.message || "Vote failed." }); }
                                        finally { setVotingId(null); }
                                      }}
                                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                                      style={{ background: "rgba(61,220,151,0.1)", border: "1px solid rgba(61,220,151,0.3)", color: "#3ddc97" }}
                                    >✓ YES</button>
                                    <button
                                      disabled={votingId === m.id}
                                      onClick={async () => {
                                        setVotingId(m.id); setVoteError(null);
                                        try { await voteMilestone(m.id, false); await refetchMilestones(); }
                                        catch (e: any) { setVoteError({ milestoneId: m.id, message: e?.message || "Vote failed." }); }
                                        finally { setVotingId(null); }
                                      }}
                                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                                      style={{ background: "rgba(255,90,106,0.1)", border: "1px solid rgba(255,90,106,0.3)", color: "#ff5a6a" }}
                                    >✗ NO</button>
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
                ) : (
                  <div className="panel px-5 py-10 text-center">
                    <p className="text-sm text-white/30">No milestones posted yet.</p>
                  </div>
                )}
              </div>
            )}

            {activeTab === "dividends" && (
              <div className="panel overflow-hidden">
                <div className="px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>/ Dividend Rounds</span>
                </div>
                {dividendsData?.rounds?.length ? (
                  <div className="divide-y divide-white/[0.04]">
                    {dividendsData.rounds.map((r: any) => (
                      <div key={r.id} className="px-5 py-4 flex items-center justify-between">
                        <div>
                          <div className="text-[13px]" style={{ color: "var(--ink-0)" }}>Q{r.quarter} {r.year}</div>
                          <div className="font-mono text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                            {r.periodStart ? new Date(r.periodStart).toLocaleDateString() : "—"}
                          </div>
                        </div>
                        <span
                          className="font-mono text-[11px] px-2.5 py-1 rounded"
                          style={{ background: r.status === "FUNDED" ? "rgba(210,255,58,0.08)" : "var(--bg-3)", color: r.status === "FUNDED" ? "var(--lime)" : "var(--ink-3)" }}
                        >
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="px-5 py-10 text-center">
                    <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No dividend rounds yet</p>
                  </div>
                )}
                <div className="px-5 py-4 border-t border-white/[0.06]">
                  <Link
                    href={`/creators/${encodeURIComponent(creator.handle)}/dividends`}
                    className="btn btn-primary w-full flex items-center justify-center text-[13px]"
                  >
                    View Full Dividend History
                  </Link>
                </div>
              </div>
            )}

            {activeTab === "social" && (
              <CreatorInsightsCard creator={creator} />
            )}

            {activeTab === "about" && (
              <div className="space-y-5">
                {/* Creator Updates / Announcements */}
                {announcements.length > 0 && (
                  <div className="panel overflow-hidden">
                    <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
                      <span className="w-2 h-2 rounded-full" style={{ background: "rgba(210,255,58,0.8)", boxShadow: "0 0 8px var(--lime)" }} />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Creator Updates</span>
                      <span className="ml-auto text-[10px] text-white/25 font-mono">{announcements.length} post{announcements.length !== 1 ? "s" : ""}</span>
                    </div>
                    <div className="divide-y divide-white/[0.04]">
                      {announcements.slice(0, 5).map((ann) => {
                        const minRequired = ann.minSharesRequired ? Number(ann.minSharesRequired) : 0;
                        const userShares = userSellBalanceShares ?? 0;
                        const isLocked = minRequired > 0 && userShares < minRequired;
                        return (
                          <div key={ann.id} className="px-5 py-4 hover:bg-white/[0.02] transition-colors">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-[13px] font-bold text-white/90">{ann.title}</span>
                                  {minRequired > 0 && (
                                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                                      style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "rgba(210,255,58,0.6)" }}>
                                      {minRequired.toLocaleString()}+ shares
                                    </span>
                                  )}
                                </div>
                                {isLocked ? (
                                  <div className="flex items-center gap-2 mt-1.5 px-3 py-2 rounded-lg"
                                    style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.1)" }}>
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: "rgba(210,255,58,0.5)" }}>
                                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                    </svg>
                                    <span className="text-[11px] text-white/35">Hold {minRequired.toLocaleString()} shares to unlock</span>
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

                {/* Community Links */}
                {(creator.discordLink || creator.telegramLink) && (
                  <div className="panel overflow-hidden">
                    <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
                      <span className="w-2 h-2 rounded-full" style={{ background: "rgba(210,255,58,0.8)", boxShadow: "0 0 8px var(--lime)" }} />
                      <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Community</span>
                    </div>
                    <div className="p-4 space-y-2">
                      {[
                        creator.discordLink && { href: creator.discordLink, label: "Join Discord", color: "#5865F2" },
                        creator.telegramLink && { href: creator.telegramLink, label: "Join Telegram", color: "#0088cc" },
                      ].filter(Boolean).map((item: any) => {
                        const minShares = creator.communityMinShares ? Number(creator.communityMinShares) : 0;
                        const userShares = userSellBalanceShares ?? 0;
                        const isLocked = minShares > 0 && userShares < minShares;
                        return (
                          <div key={item.label} className="flex items-center gap-3 px-3 py-2.5 rounded-xl"
                            style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                            <span className="flex-1 text-sm font-medium text-white/70">{item.label}</span>
                            {isLocked ? (
                              <span className="text-[10px] text-white/30">{minShares.toLocaleString()}+ shares</span>
                            ) : (
                              <a href={item.href} target="_blank" rel="noopener noreferrer"
                                className="text-[11px] font-bold px-2.5 py-1 rounded-lg"
                                style={{ background: `${item.color}18`, border: `1px solid ${item.color}40`, color: item.color }}>
                                Join →
                              </a>
                            )}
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

                  return (
                    <div className="panel overflow-hidden">
                      <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
                        <span className="w-2 h-2 rounded-full" style={{ background: "rgba(210,255,58,0.8)", boxShadow: "0 0 8px var(--lime)" }} />
                        <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Discussion</span>
                        <span className="ml-auto text-[10px] text-white/25 font-mono">{commentCount} comment{commentCount !== 1 ? "s" : ""}</span>
                      </div>

                      {!canAccess ? (
                        <div className="px-5 py-10 text-center">
                          <p className="text-sm text-white/40 mb-1">Holder-Gated Discussion</p>
                          <p className="text-[12px] text-white/25">
                            Hold at least <strong style={{ color: "var(--lime)" }}>{minShares.toLocaleString()}</strong> shares to join
                          </p>
                        </div>
                      ) : (
                        <div>
                          {authenticated && (
                            <div className="px-5 py-4 border-b border-white/[0.04]">
                              <textarea
                                value={commentBody}
                                onChange={(e) => setCommentBody(e.target.value)}
                                placeholder="Share your thoughts..."
                                maxLength={1000}
                                rows={2}
                                className="w-full rounded-lg px-3 py-2 text-sm text-white/80 placeholder-white/20 resize-none outline-none transition-colors"
                                style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)" }}
                                onFocus={(e) => e.currentTarget.style.borderColor = "rgba(210,255,58,0.25)"}
                                onBlur={(e) => e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)"}
                              />
                              <div className="flex items-center justify-between mt-2">
                                <span className="text-[10px] text-white/20">{commentBody.length}/1000</span>
                                <button
                                  disabled={!commentBody.trim() || commentPosting}
                                  onClick={async () => {
                                    setCommentPosting(true); setCommentError(null);
                                    try { await postComment(commentBody.trim()); setCommentBody(""); }
                                    catch (e: any) { setCommentError(e?.message || "Failed to post"); }
                                    finally { setCommentPosting(false); }
                                  }}
                                  className="text-[11px] font-bold px-4 py-1.5 rounded-lg transition-all disabled:opacity-30"
                                  style={{ background: "rgba(210,255,58,0.1)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime)" }}
                                >
                                  {commentPosting ? "Posting..." : "Post"}
                                </button>
                              </div>
                              {commentError && <p className="text-[11px] text-red-400 mt-1">{commentError}</p>}
                            </div>
                          )}

                          {commentsLoading && comments.length === 0 ? (
                            <div className="px-5 py-8 text-center">
                              <span className="text-[11px] text-white/20 animate-pulse">Loading comments...</span>
                            </div>
                          ) : comments.length === 0 ? (
                            <div className="px-5 py-8 text-center">
                              <span className="text-[11px] text-white/20">No comments yet. Be the first!</span>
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
                                      {c.commenterAvatarUrl ? (
                                        <Image src={c.commenterAvatarUrl} alt="" width={24} height={24}
                                          className="w-6 h-6 rounded-full flex-shrink-0 mt-0.5 object-cover" unoptimized />
                                      ) : (
                                        <div className="w-6 h-6 rounded-full flex-shrink-0 mt-0.5" style={{ background: walletGrad(c.walletAddress) }} />
                                      )}
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                                          <Link href={c.commenterHandle ? `/creators/${c.commenterHandle}` : `/user/${c.walletAddress}`}
                                            className="text-[11px] font-mono text-white/50 hover:text-white/80 transition-colors">
                                            {c.commenterHandle ? `@${c.commenterHandle}` : shortenAddress(c.walletAddress)}
                                          </Link>
                                          {isCreatorComment && (
                                            <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                                              style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "rgba(210,255,58,0.7)" }}>
                                              Creator
                                            </span>
                                          )}
                                          <span className="text-[9px] px-1.5 py-0.5 rounded"
                                            style={{ background: "rgba(210,255,58,0.05)", color: "rgba(210,255,58,0.5)" }}>
                                            {shares.toLocaleString()} shares
                                          </span>
                                          {dur && (
                                            <span className="text-[9px] px-1.5 py-0.5 rounded text-white/30"
                                              style={{ background: "rgba(255,255,255,0.04)" }}>
                                              Holding {dur}
                                            </span>
                                          )}
                                          <span className="text-[9px] text-white/15 ml-auto flex-shrink-0">
                                            {new Date(c.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                                          </span>
                                        </div>
                                        <p className="text-[12px] text-white/55 leading-relaxed break-words">{c.body}</p>
                                      </div>
                                      {(isAuthor || isPageCreator) && (
                                        <button onClick={() => removeComment(c.id)}
                                          className="opacity-0 group-hover:opacity-100 text-white/20 hover:text-red-400 transition-all flex-shrink-0 mt-0.5">
                                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <polyline points="3 6 5 6 21 6" />
                                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                          </svg>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {hasMoreComments && (
                            <div className="px-5 py-3 border-t border-white/[0.04] text-center">
                              <button onClick={loadMoreComments} disabled={commentsLoading}
                                className="text-[11px] transition-colors disabled:opacity-30"
                                style={{ color: "rgba(210,255,58,0.6)" }}>
                                {commentsLoading ? "Loading..." : "Load more comments"}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Right column — always visible */}
          <div className="space-y-4 lg:sticky lg:top-[94px] lg:self-start">

            {/* Your Position card */}
            {wallet.publicKey && userSellBalanceShares !== null && userSellBalanceShares > 0 && (
              <div
                className="panel overflow-hidden"
                style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.18)" }}
              >
                <div
                  className="flex items-center gap-2"
                  style={{ padding: "12px 16px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ background: "var(--lime)" }}
                  />
                  <span
                    className="font-mono text-[11px] uppercase tracking-[0.08em]"
                    style={{ color: "var(--ink-3)" }}
                  >
                    Your Position
                  </span>
                </div>
                <div className="grid grid-cols-2" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
                  <div className="px-4 py-3.5" style={{ borderRight: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="font-mono text-[9px] uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>
                      Shares Held
                    </div>
                    <div className="font-mono tabular text-[17px] font-medium" style={{ color: "var(--lime)" }}>
                      {userSellBalanceShares.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                    </div>
                  </div>
                  <div className="px-4 py-3.5">
                    <div className="font-mono text-[9px] uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>
                      Current Value
                    </div>
                    <div className="font-mono tabular text-[17px] font-medium" style={{ color: "var(--ink-0)" }}>
                      {positionValueSol !== null ? `${positionValueSol.toFixed(4)} SOL` : "—"}
                    </div>
                    {positionValueSol !== null && solUsdPrice !== null && (
                      <div className="font-mono text-[10px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                        ≈ ${(positionValueSol * solUsdPrice).toFixed(2)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Order Ticket */}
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
              price={price}
              solUsdPrice={solUsdPrice}
            />

            {/* LP Provider Panel — V2 AMM-live pools only */}
            {creator.marketProgramVersion === "v2" && creator.status === "LISTED" && creator.tokenMint && (
              <LiquidityPoolPanel
                creatorMint={creator.tokenMint}
                creatorHandle={creator.handle}
                poolStateAddress={creator.poolStatePda ?? null}
                realSolReserves={realSolReserves ?? BigInt(0)}
              />
            )}

            {/* Similar Creators */}
            <SimilarCreators handle={creator.handle} />
          </div>
        </div>
      </div>

      {/* Price Alert Modal */}
      {showAlertModal && creator.tokenMint && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.8)", backdropFilter: "blur(12px)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowAlertModal(false); }}
        >
          <div
            className="w-full max-w-sm rounded-2xl overflow-hidden"
            style={{ background: "rgba(12,14,18,0.99)", border: "1px solid rgba(210,255,58,0.2)", boxShadow: "0 0 60px rgba(210,255,58,0.08)" }}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full" style={{ background: "var(--lime)", boxShadow: "0 0 8px var(--lime)" }} />
                <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Price Alert</span>
              </div>
              <button onClick={() => setShowAlertModal(false)} className="text-white/30 hover:text-white/60 transition-colors">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Creator</div>
                <div className="text-sm font-bold text-white/80">@{creator.handle}</div>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Condition</div>
                <div className="grid grid-cols-2 gap-2">
                  {(["ABOVE", "BELOW"] as const).map((dir) => (
                    <button key={dir} onClick={() => setAlertDir(dir)}
                      className="py-2.5 rounded-lg text-[12px] font-bold transition-all"
                      style={alertDir === dir
                        ? dir === "ABOVE"
                          ? { background: "rgba(61,220,151,0.12)", border: "1px solid rgba(61,220,151,0.35)", color: "#3ddc97" }
                          : { background: "rgba(255,90,106,0.12)", border: "1px solid rgba(255,90,106,0.35)", color: "#ff5a6a" }
                        : { background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.3)" }
                      }
                    >
                      {dir === "ABOVE" ? "▲ Rises above" : "▼ Drops below"}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">Target Price (SOL)</div>
                <input
                  type="number" step="0.000001" min="0" placeholder="e.g. 0.00025"
                  value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm font-mono text-white placeholder-white/20 outline-none transition-all"
                  style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(210,255,58,0.2)" }}
                />
              </div>

              {alertMsg && (
                <div className={`text-[11px] px-3 py-2 rounded-lg font-medium ${alertMsg.startsWith("✅") ? "" : "text-red-400"}`}
                  style={alertMsg.startsWith("✅")
                    ? { color: "var(--lime)", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }
                    : { background: "rgba(255,90,106,0.06)", border: "1px solid rgba(255,90,106,0.15)" }}>
                  {alertMsg}
                </div>
              )}

              <button
                disabled={alertSaving || !alertPrice || Number(alertPrice) <= 0}
                onClick={async () => {
                  if (!creator.tokenMint || !alertPrice || Number(alertPrice) <= 0) return;
                  setAlertSaving(true); setAlertMsg(null);
                  try {
                    await createAlert({ creatorMint: creator.tokenMint, creatorHandle: creator.handle, targetPriceSol: Number(alertPrice), direction: alertDir });
                    setAlertMsg("✅ Alert set! You'll be notified in real-time.");
                    setAlertPrice("");
                    setTimeout(() => setShowAlertModal(false), 2000);
                  } catch (e: any) {
                    setAlertMsg(e?.message || "Failed to create alert");
                  } finally {
                    setAlertSaving(false);
                  }
                }}
                className="w-full py-3 rounded-xl text-sm font-black transition-all disabled:opacity-40"
                style={{ background: "var(--lime)", color: "#07080a", boxShadow: "0 0 20px rgba(210,255,58,0.25)" }}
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
