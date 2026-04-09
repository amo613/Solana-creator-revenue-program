"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { useLiveFeed, useTokenBalanceMap } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";
import type { FeedItem, FeedFilter } from "@/lib/api";

// ── Helpers ──────────────────────────────────────────────────────────────────

function walletGradient(wallet: string): string {
  const h1 = [...wallet.slice(0, 4)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  const h2 = (h1 + 60) % 360;
  return `linear-gradient(135deg, hsl(${h1},70%,50%), hsl(${h2},60%,35%))`;
}

function timeAgo(ts: number): string {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

// ── Filter Tabs ──────────────────────────────────────────────────────────────

const FILTERS: { key: FeedFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "whales", label: "Whale Trades" },
  { key: "announcements", label: "Announcements" },
  { key: "creators", label: "Creators" },
  { key: "dividends", label: "Dividends" },
];

// ── Feed Item Cards ──────────────────────────────────────────────────────────

function WhaleTradeCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    traderWallet: string;
    isBuy: boolean;
    tokenAmount: string;
    solAmount: string;
    holdingPct: number;
    txSignature: string;
  };
  const solAmt = Number(p.solAmount) / 1e9;
  const tokens = Number(p.tokenAmount);
  const isBuy = p.isBuy;

  return (
    <div
      className="group rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: `1px solid ${isBuy ? "rgba(74,222,128,0.1)" : "rgba(248,113,113,0.1)"}`,
      }}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{
            background: isBuy ? "rgba(74,222,128,0.08)" : "rgba(248,113,113,0.08)",
            border: `1px solid ${isBuy ? "rgba(74,222,128,0.2)" : "rgba(248,113,113,0.2)"}`,
          }}
        >
          🐋
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Link href={`/user/${p.traderWallet}`} className="flex items-center gap-1.5 hover:opacity-80 transition-opacity">
              <div className="w-5 h-5 rounded-full flex-shrink-0" style={{ background: walletGradient(p.traderWallet) }} />
              <span className="text-sm font-mono text-white/70">{shortenAddress(p.traderWallet)}</span>
            </Link>
            <span
              className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider"
              style={{
                background: isBuy ? "rgba(74,222,128,0.1)" : "rgba(248,113,113,0.1)",
                color: isBuy ? "#4ade80" : "#f87171",
                border: `1px solid ${isBuy ? "rgba(74,222,128,0.25)" : "rgba(248,113,113,0.25)"}`,
              }}
            >
              {isBuy ? "bought" : "sold"}
            </span>
            <span className="text-sm text-white/60">{tokens.toLocaleString()} shares of</span>
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-white/35">
            <span className="font-mono font-bold" style={{ color: isBuy ? "#4ade80" : "#f87171" }}>
              {solAmt.toFixed(3)} SOL
            </span>
            <span>·</span>
            <span>~{p.holdingPct.toFixed(2)}% of supply</span>
            <span>·</span>
            <span>{timeAgo(item.timestamp)}</span>
            <span>·</span>
            <a
              href={`https://solscan.io/tx/${p.txSignature}${process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta" ? "" : "?cluster=devnet"}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-neon-cyan transition-colors"
            >
              View TX
            </a>
          </div>
        </div>
        <div className="text-right flex-shrink-0 hidden sm:block">
          <div className="text-lg font-bold font-mono" style={{ color: isBuy ? "#4ade80" : "#f87171" }}>
            {solAmt.toFixed(2)} SOL
          </div>
          <div className="text-[10px] text-white/30 mt-0.5">~{p.holdingPct.toFixed(2)}% supply</div>
        </div>
      </div>
    </div>
  );
}

function AnnouncementCard({ item, canView }: { item: FeedItem; canView: boolean }) {
  const p = item.payload as {
    title: string;
    body: string;
    minSharesRequired: number;
  };
  const isGated = p.minSharesRequired > 0 && !canView;

  return (
    <div
      className="rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: `1px solid ${isGated ? "rgba(255,255,255,0.06)" : "rgba(0,242,255,0.1)"}`,
      }}
    >
      <div className="flex items-start gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{
            background: isGated ? "rgba(255,255,255,0.04)" : "rgba(0,242,255,0.08)",
            border: `1px solid ${isGated ? "rgba(255,255,255,0.1)" : "rgba(0,242,255,0.2)"}`,
          }}
        >
          {isGated ? "🔒" : "📢"}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-sm text-white/40">posted an update</span>
          </div>
          {isGated ? (
            <>
              <div className="text-sm text-white/60 font-medium mb-1">{p.title}</div>
              <div
                className="text-sm text-white/25 line-clamp-2 select-none"
                style={{ filter: "blur(4px)" }}
                aria-hidden="true"
              >
                {"▓".repeat(Math.min(p.body?.length ?? 40, 120))}
              </div>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-white/30">
                <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08]">
                  Hold {Number(p.minSharesRequired).toLocaleString()}+ shares to view
                </span>
                <span>·</span>
                <span>{timeAgo(item.timestamp)}</span>
              </div>
            </>
          ) : (
            <>
              <div className="text-sm text-white/80 font-medium mb-0.5">{p.title}</div>
              <div className="text-sm text-white/50 line-clamp-3">{p.body}</div>
              <div className="mt-2 flex items-center gap-2 text-[11px] text-white/35">
                <span className="px-1.5 py-0.5 rounded text-neon-cyan bg-neon-cyan/[0.06] border border-neon-cyan/20 text-[10px]">
                  Public
                </span>
                <span>·</span>
                <span>{timeAgo(item.timestamp)}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function NewCreatorCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    displayName: string;
    category: string | null;
    offeredPct: number;
  };

  return (
    <div
      className="rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: "1px solid rgba(139,92,246,0.1)",
      }}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{ background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}
        >
          ✨
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-sm text-white/50">joined the platform</span>
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-white/35">
            {p.category && (
              <>
                <span className="px-1.5 py-0.5 rounded bg-neon-purple/[0.08] border border-neon-purple/20 text-neon-purple text-[10px]">
                  {p.category}
                </span>
                <span>·</span>
              </>
            )}
            <span>Offering {p.offeredPct}%</span>
            <span>·</span>
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function IpoLaunchedCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    displayName: string;
    ipoStartAt: string | null;
    ipoEndAt: string | null;
    ipoPricePerShareLamports: string | null;
  };
  const priceSol = p.ipoPricePerShareLamports ? (Number(p.ipoPricePerShareLamports) / 1e9).toFixed(8) : null;

  return (
    <div
      className="rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: "1px solid rgba(245,158,11,0.12)",
      }}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)" }}
        >
          🚀
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-sm text-white/50">just launched their IPO!</span>
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-white/35">
            {priceSol && (
              <>
                <span className="font-mono text-amber-400">{priceSol} SOL/share</span>
                <span>·</span>
              </>
            )}
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
        <Link
          href={`/creators/${item.creatorHandle}`}
          className="flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-amber-300 border border-amber-400/20 bg-amber-400/[0.06] hover:bg-amber-400/[0.12] transition-colors"
        >
          View IPO →
        </Link>
      </div>
    </div>
  );
}

function DividendFundedCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    quarter: number;
    year: number;
    totalPayoutUsdc: string | null;
    revenueUsdc: string;
  };

  return (
    <div
      className="rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: "1px solid rgba(74,222,128,0.1)",
      }}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{ background: "rgba(74,222,128,0.08)", border: "1px solid rgba(74,222,128,0.2)" }}
        >
          💰
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-sm text-white/50">funded Q{p.quarter} {p.year} dividend</span>
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-white/35">
            {p.totalPayoutUsdc && (
              <>
                <span className="font-mono text-emerald-400">
                  ${(Number(p.totalPayoutUsdc) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 })} USDC
                </span>
                <span>·</span>
              </>
            )}
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function MilestoneCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    milestoneType: string;
    label: string;
    detail: string;
  };

  return (
    <div
      className="rounded-xl p-4 transition-all hover:scale-[1.003]"
      style={{
        background: "rgba(18,20,30,0.6)",
        border: "1px solid rgba(0,242,255,0.1)",
      }}
    >
      <div className="flex items-center gap-4">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-lg flex-shrink-0"
          style={{ background: "rgba(0,242,255,0.08)", border: "1px solid rgba(0,242,255,0.2)" }}
        >
          🎯
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-sm text-white/50">{p.label.toLowerCase()}</span>
          </div>
          <div className="flex items-center gap-3 mt-1.5 text-[11px] text-white/35">
            <span>{p.detail}</span>
            <span>·</span>
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Shared creator link component ────────────────────────────────────────────

function CreatorLink({ handle, avatar }: { handle: string; avatar: string | null }) {
  return (
    <Link
      href={`/creators/${handle}`}
      className="flex items-center gap-1.5 hover:text-neon-cyan transition-colors"
    >
      {avatar ? (
        <Image src={avatar} alt={handle} width={20} height={20} className="w-5 h-5 rounded-full object-cover flex-shrink-0" unoptimized />
      ) : (
        <div className="w-5 h-5 rounded-full flex-shrink-0" style={{ background: "rgba(139,92,246,0.3)" }} />
      )}
      <span className="text-sm font-medium text-neon-cyan">@{handle}</span>
    </Link>
  );
}

// ── Feed Item Router ─────────────────────────────────────────────────────────

function FeedCard({ item, balances }: { item: FeedItem; balances: Map<string, bigint> }) {
  switch (item.type) {
    case "WHALE_TRADE":
      return <WhaleTradeCard item={item} />;
    case "ANNOUNCEMENT": {
      const minRequired = BigInt((item.payload as any).minSharesRequired ?? 0);
      const userBalance = item.creatorMint ? (balances.get(item.creatorMint) ?? BigInt(0)) : BigInt(0);
      const canView = minRequired === BigInt(0) || userBalance >= minRequired;
      return <AnnouncementCard item={item} canView={canView} />;
    }
    case "NEW_CREATOR":
      return <NewCreatorCard item={item} />;
    case "IPO_LAUNCHED":
      return <IpoLaunchedCard item={item} />;
    case "DIVIDEND_FUNDED":
      return <DividendFundedCard item={item} />;
    case "MILESTONE_HIT":
      return <MilestoneCard item={item} />;
    default:
      return null;
  }
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function LiveFeedPage() {
  const [filter, setFilter] = useState<FeedFilter>("all");
  const { items, loading, loadingMore, hasMore, loadMore } = useLiveFeed(filter);
  const balances = useTokenBalanceMap();

  // Infinite scroll via IntersectionObserver
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) loadMoreRef.current();
      },
      { rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading]); // re-attach after initial load completes

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-2">
          <div
            className="w-1 h-7 rounded-full"
            style={{
              background: "linear-gradient(180deg, #00f2ff, #8B5CF6)",
              boxShadow: "0 0 12px rgba(0,242,255,0.5)",
            }}
          />
          <h1 className="text-3xl font-black tracking-tight logo-shimmer">Live Feed</h1>
          <div className="relative flex items-center ml-2">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <div
              className="absolute w-2 h-2 rounded-full bg-emerald-400 animate-ping"
              style={{ animationDuration: "2s" }}
            />
          </div>
        </div>
        <p className="text-sm text-white/40 ml-4">
          Everything happening on the platform, right now
        </p>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1.5 mb-6 overflow-x-auto pb-1 scrollbar-hide">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all"
            style={{
              background: filter === f.key ? "rgba(0,242,255,0.1)" : "rgba(255,255,255,0.03)",
              color: filter === f.key ? "#00f2ff" : "rgba(255,255,255,0.45)",
              border: `1px solid ${filter === f.key ? "rgba(0,242,255,0.25)" : "rgba(255,255,255,0.06)"}`,
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Feed */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-20 rounded-xl animate-pulse"
              style={{ background: "rgba(255,255,255,0.03)" }}
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div
          className="rounded-xl p-12 text-center"
          style={{
            background: "rgba(18,20,30,0.6)",
            border: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <span className="text-4xl mb-4 block">📡</span>
          <p className="text-white/40 text-sm">
            {filter === "all"
              ? "No activity yet. Events will appear here in real time."
              : `No ${FILTERS.find((f) => f.key === filter)?.label.toLowerCase()} yet.`}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <FeedCard key={item.id} item={item} balances={balances} />
          ))}

          {/* Infinite scroll sentinel */}
          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center py-4">
              {loadingMore && (
                <div className="flex items-center gap-2 text-xs text-white/30">
                  <div className="w-4 h-4 border-2 border-white/10 border-t-neon-cyan rounded-full animate-spin" />
                  Loading more...
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
