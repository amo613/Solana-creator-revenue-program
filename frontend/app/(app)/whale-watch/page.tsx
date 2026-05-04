"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import { useLiveFeed, useTokenBalanceMap } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";
import type { FeedItem, FeedFilter } from "@/lib/api";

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

function CreatorLink({ handle, avatar }: { handle: string; avatar: string | null }) {
  return (
    <Link href={`/creators/${handle}`} className="flex items-center gap-1.5 transition-opacity hover:opacity-80">
      {avatar ? (
        <Image src={avatar} alt={handle} width={18} height={18} className="w-[18px] h-[18px] rounded-full object-cover flex-shrink-0" unoptimized />
      ) : (
        <div className="w-[18px] h-[18px] rounded-full flex-shrink-0" style={{ background: "rgba(210,255,58,0.15)" }} />
      )}
      <span className="text-[13px] font-semibold" style={{ fontFamily: "var(--font-mono)", color: "var(--lime)" }}>@{handle}</span>
    </Link>
  );
}

function TypeBadge({ label, color }: { label: string; color: string }) {
  return (
    <span
      className="text-[9px] font-bold uppercase tracking-widest px-1.5 py-0.5 rounded"
      style={{ color, background: `${color}18`, border: `1px solid ${color}30`, fontFamily: "var(--font-mono)" }}
    >
      {label}
    </span>
  );
}

function WhaleTradeCard({ item }: { item: FeedItem }) {
  const p = item.payload as {
    traderWallet: string; isBuy: boolean; tokenAmount: string;
    solAmount: string; holdingPct: number; txSignature: string;
  };
  const solAmt = Number(p.solAmount) / 1e9;
  const tokens = Number(p.tokenAmount);
  const isBuy = p.isBuy;
  const color = isBuy ? "var(--up)" : "var(--down)";

  return (
    <div
      className="panel rounded-xl p-4 transition-all duration-150 hover:border-opacity-40"
      style={{ borderColor: isBuy ? "rgba(61,220,151,0.15)" : "rgba(255,90,106,0.15)" }}
    >
      <div className="flex items-center gap-3">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: isBuy ? "rgba(61,220,151,0.08)" : "rgba(255,90,106,0.08)", border: `1px solid ${isBuy ? "rgba(61,220,151,0.2)" : "rgba(255,90,106,0.2)"}` }}
        >
          🐋
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <TypeBadge label={isBuy ? "BUY" : "SELL"} color={isBuy ? "var(--up)" : "var(--down)"} />
            <Link href={`/user/${p.traderWallet}`} className="flex items-center gap-1 hover:opacity-80 transition-opacity">
              <div className="w-4 h-4 rounded-full flex-shrink-0" style={{ background: walletGradient(p.traderWallet) }} />
              <span className="text-[12px]" style={{ fontFamily: "var(--font-mono)", color: "var(--ink-1)" }}>{shortenAddress(p.traderWallet)}</span>
            </Link>
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>{tokens.toLocaleString()} shares of</span>
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--ink-3)" }}>
            <span className="font-black" style={{ fontFamily: "var(--font-mono)", color }}>{solAmt.toFixed(3)} SOL</span>
            <span>·</span>
            <span>~{p.holdingPct.toFixed(2)}% of supply</span>
            <span>·</span>
            <span>{timeAgo(item.timestamp)}</span>
            <span>·</span>
            <a
              href={`https://solscan.io/tx/${p.txSignature}${process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta" ? "" : "?cluster=devnet"}`}
              target="_blank" rel="noopener noreferrer"
              className="hover:opacity-80 transition-opacity"
              style={{ color: "rgba(210,255,58,0.5)" }}
            >
              View TX →
            </a>
          </div>
        </div>
        <div className="text-right flex-shrink-0 hidden sm:block">
          <div className="text-base font-black" style={{ fontFamily: "var(--font-mono)", color }}>{solAmt.toFixed(2)} SOL</div>
          <div className="text-[10px] mt-0.5" style={{ color: "var(--ink-3)" }}>~{p.holdingPct.toFixed(2)}% supply</div>
        </div>
      </div>
    </div>
  );
}

function AnnouncementCard({ item, canView }: { item: FeedItem; canView: boolean }) {
  const p = item.payload as { title: string; body: string; minSharesRequired: number };
  const isGated = p.minSharesRequired > 0 && !canView;

  return (
    <div className="panel rounded-xl p-4 transition-all" style={{ borderColor: isGated ? "var(--line-1)" : "rgba(210,255,58,0.12)" }}>
      <div className="flex items-start gap-3">
        <div
          className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: isGated ? "rgba(255,255,255,0.03)" : "rgba(210,255,58,0.06)", border: `1px solid ${isGated ? "rgba(255,255,255,0.08)" : "rgba(210,255,58,0.18)"}` }}
        >
          {isGated ? "🔒" : "📢"}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <TypeBadge label="Post" color="var(--lime)" />
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>posted an update</span>
          </div>
          {isGated ? (
            <>
              <div className="text-[13px] font-medium mb-1" style={{ color: "var(--ink-1)" }}>{p.title}</div>
              <div className="text-[12px] line-clamp-2 select-none" style={{ filter: "blur(4px)", color: "var(--ink-2)" }} aria-hidden="true">
                {"▓".repeat(Math.min(p.body?.length ?? 40, 80))}
              </div>
              <div className="mt-2 flex items-center gap-2 text-[11px]" style={{ color: "var(--ink-3)" }}>
                <span className="px-2 py-0.5 rounded" style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)" }}>
                  Hold {Number(p.minSharesRequired).toLocaleString()}+ shares to view
                </span>
                <span>·</span>
                <span>{timeAgo(item.timestamp)}</span>
              </div>
            </>
          ) : (
            <>
              <div className="text-[13px] font-medium mb-0.5" style={{ color: "var(--ink-0)" }}>{p.title}</div>
              <div className="text-[12px] line-clamp-3" style={{ color: "var(--ink-1)" }}>{p.body}</div>
              <div className="mt-2 flex items-center gap-2 text-[11px]" style={{ color: "var(--ink-3)" }}>
                <span className="px-1.5 py-0.5 rounded text-[10px]" style={{ color: "var(--lime)", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}>Public</span>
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
  const p = item.payload as { displayName: string; category: string | null; offeredPct: number };
  return (
    <div className="panel rounded-xl p-4 transition-all" style={{ borderColor: "rgba(139,92,246,0.15)" }}>
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
          ✨
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <TypeBadge label="New Creator" color="#8B5CF6" />
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>joined the platform</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--ink-3)" }}>
            {p.category && (
              <>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold" style={{ color: "#8B5CF6", background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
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
  const p = item.payload as { displayName: string; ipoStartAt: string | null; ipoEndAt: string | null; ipoPricePerShareLamports: string | null };
  const priceSol = p.ipoPricePerShareLamports ? (Number(p.ipoPricePerShareLamports) / 1e9).toFixed(8) : null;
  return (
    <div className="panel rounded-xl p-4 transition-all" style={{ borderColor: "rgba(251,191,36,0.15)" }}>
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)" }}>
          🚀
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <TypeBadge label="IPO" color="#fbbf24" />
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>just launched their IPO</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--ink-3)" }}>
            {priceSol && (
              <>
                <span style={{ fontFamily: "var(--font-mono)", color: "#fbbf24" }}>{priceSol} SOL/share</span>
                <span>·</span>
              </>
            )}
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
        <Link
          href={`/creators/${item.creatorHandle}`}
          className="flex-shrink-0 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors"
          style={{ color: "#fbbf24", border: "1px solid rgba(251,191,36,0.2)", background: "rgba(251,191,36,0.06)" }}
        >
          View IPO →
        </Link>
      </div>
    </div>
  );
}

function DividendFundedCard({ item }: { item: FeedItem }) {
  const p = item.payload as { quarter: number; year: number; totalPayoutUsdc: string | null; revenueUsdc: string };
  return (
    <div className="panel rounded-xl p-4 transition-all" style={{ borderColor: "rgba(61,220,151,0.15)" }}>
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: "rgba(61,220,151,0.08)", border: "1px solid rgba(61,220,151,0.2)" }}>
          💰
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <TypeBadge label="Dividend" color="var(--up)" />
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>funded Q{p.quarter} {p.year} dividend</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--ink-3)" }}>
            {p.totalPayoutUsdc && (
              <>
                <span style={{ fontFamily: "var(--font-mono)", color: "var(--up)" }}>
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
  const p = item.payload as { milestoneType: string; label: string; detail: string };
  return (
    <div className="panel rounded-xl p-4 transition-all" style={{ borderColor: "rgba(210,255,58,0.12)" }}>
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base flex-shrink-0"
          style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.18)" }}>
          🎯
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <TypeBadge label="Milestone" color="var(--lime)" />
            <CreatorLink handle={item.creatorHandle} avatar={item.creatorAvatarUrl} />
            <span className="text-[12px]" style={{ color: "var(--ink-2)" }}>{p.label.toLowerCase()}</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: "var(--ink-3)" }}>
            <span>{p.detail}</span>
            <span>·</span>
            <span>{timeAgo(item.timestamp)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function FeedCard({ item, balances }: { item: FeedItem; balances: Map<string, bigint> }) {
  switch (item.type) {
    case "WHALE_TRADE": return <WhaleTradeCard item={item} />;
    case "ANNOUNCEMENT": {
      const minRequired = BigInt((item.payload as any).minSharesRequired ?? 0);
      const userBalance = item.creatorMint ? (balances.get(item.creatorMint) ?? BigInt(0)) : BigInt(0);
      return <AnnouncementCard item={item} canView={minRequired === BigInt(0) || userBalance >= minRequired} />;
    }
    case "NEW_CREATOR": return <NewCreatorCard item={item} />;
    case "IPO_LAUNCHED": return <IpoLaunchedCard item={item} />;
    case "DIVIDEND_FUNDED": return <DividendFundedCard item={item} />;
    case "MILESTONE_HIT": return <MilestoneCard item={item} />;
    default: return null;
  }
}

const FILTERS: { key: FeedFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "whales", label: "Whale Trades" },
  { key: "announcements", label: "Announcements" },
  { key: "creators", label: "Creators" },
  { key: "dividends", label: "Dividends" },
];

export default function LiveFeedPage() {
  const [filter, setFilter] = useState<FeedFilter>("all");
  const { items, loading, loadingMore, hasMore, loadMore } = useLiveFeed(filter);
  const balances = useTokenBalanceMap();

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) loadMoreRef.current(); },
      { rootMargin: "200px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading]);

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>

      {/* ── Hero ── */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 relative z-10">
          <div className="flex flex-col lg:flex-row lg:items-end gap-8">
            <div className="flex-1">
              <div
                className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-4 px-2.5 py-1 rounded-full"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)", fontFamily: "var(--font-mono)" }}
              >
                / Whale Watch
              </div>
              <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.05] mb-3 flex items-center gap-3">
                Everything{" "}
                <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>
                  live.
                </em>
                <span className="relative flex items-center ml-1">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--up)" }} />
                  <span className="absolute w-2.5 h-2.5 rounded-full animate-ping" style={{ background: "var(--up)", animationDuration: "1.8s" }} />
                </span>
              </h1>
              <p className="text-base" style={{ color: "var(--ink-2)", maxWidth: 460 }}>
                All platform activity — whale trades, new creators, IPO launches, dividend payouts — in real time.
              </p>
            </div>

            {/* Stats */}
            <div className="flex items-center gap-6 lg:gap-8">
              {[
                { label: "Feed Items", value: loading ? "—" : items.length.toString() },
                { label: "Live", value: "●" },
              ].map(({ label, value }) => (
                <div key={label} className="text-center">
                  <div className="text-2xl font-black font-mono" style={{ color: value === "●" ? "var(--up)" : "var(--ink-0)" }}>{value}</div>
                  <div className="text-[9px] font-bold uppercase tracking-widest mt-0.5" style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Filter tabs */}
        <div className="flex gap-2 mb-6 overflow-x-auto pb-1 no-scrollbar flex-wrap">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className="px-3.5 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap transition-all"
                style={{
                  background: active ? "var(--lime)" : "var(--bg-1)",
                  color: active ? "#07080a" : "var(--ink-1)",
                  border: `1px solid ${active ? "var(--lime)" : "var(--line-2)"}`,
                  fontFamily: "var(--font-sans)",
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>

        {/* Feed */}
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="panel rounded-xl h-[72px] animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="panel rounded-2xl p-16 text-center">
            <span className="text-4xl mb-4 block">📡</span>
            <p className="text-sm" style={{ color: "var(--ink-2)" }}>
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
            {hasMore && (
              <div ref={sentinelRef} className="flex justify-center py-4">
                {loadingMore && (
                  <div className="flex items-center gap-2 text-[12px]" style={{ color: "var(--ink-3)" }}>
                    <div className="w-4 h-4 border-2 border-white/10 rounded-full animate-spin" style={{ borderTopColor: "var(--lime)" }} />
                    Loading more...
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
