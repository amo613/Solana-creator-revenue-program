import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import type { PortfolioStatsMint } from "./api";

export interface RawHolding {
  mint: string;
  balance: string; // ui amount string (0 decimals → integer shares)
  creator?: {
    handle: string;
    displayName: string;
    status: string;
    avatarUrl?: string | null;
    category?: string | null;
  } | null;
}

export interface EnrichedPosition {
  mint: string;
  creator?: RawHolding["creator"];
  shares: number;
  priceSol: number | null; // current price per share in SOL
  avgCostSol: number | null; // avg buy price per share in SOL (null if unknown)
  valueSol: number | null; // shares × priceSol
  costBasisSol: number | null; // shares × avgCostSol
  unrealizedPnlSol: number | null;
  unrealizedPnlPct: number | null; // 0.5 = +50%
  dividendsUsd: number; // claimed USDC dividends for this mint
  allocationPct: number | null; // value / totalValue (0..1)
}

export interface CurvePoint {
  time: number; // unix seconds
  value: number; // SOL
}

/** Colors used for allocation segments, tuned for the dark/lime theme. */
export const ALLOC_PALETTE = [
  "#d2ff3a", // lime
  "#3ddc97", // up green
  "#22d3ee", // cyan
  "#8b5cf6", // violet
  "#fbbf24", // amber
  "#f472b6", // pink
  "#60a5fa", // blue
];
export const ALLOC_OTHER_COLOR = "#3d4452"; // --ink-3

export function lamportsToSol(v: string | number | null | undefined): number {
  if (v == null) return 0;
  return Number(v) / LAMPORTS_PER_SOL;
}

/**
 * Merge on-chain holdings with trading stats and live prices into a value-ranked
 * list of positions. Everything is in SOL; convert to USD at the render layer.
 */
export function enrichPositions(
  holdings: RawHolding[],
  perMint: Record<string, PortfolioStatsMint> | undefined,
  priceSolByMint: Record<string, number>
): { positions: EnrichedPosition[]; totalValueSol: number; totalCostBasisSol: number } {
  const interim = holdings.map((h) => {
    const shares = parseFloat(h.balance) || 0;
    const rawPrice = priceSolByMint[h.mint];
    const priceSol = rawPrice != null && Number.isFinite(rawPrice) ? rawPrice : null;
    const stats = perMint?.[h.mint];
    const avgCostSol =
      stats && Number(stats.avgBuyPriceLamports) > 0
        ? lamportsToSol(stats.avgBuyPriceLamports)
        : null;
    const valueSol = priceSol != null ? shares * priceSol : null;
    const costBasisSol = avgCostSol != null ? shares * avgCostSol : null;
    const unrealizedPnlSol =
      valueSol != null && costBasisSol != null ? valueSol - costBasisSol : null;
    const unrealizedPnlPct =
      unrealizedPnlSol != null && costBasisSol && costBasisSol > 0
        ? unrealizedPnlSol / costBasisSol
        : null;
    const dividendsUsd = stats ? Number(stats.totalDividendsUsdcClaimed) / 1_000_000 : 0;
    return {
      mint: h.mint,
      creator: h.creator,
      shares,
      priceSol,
      avgCostSol,
      valueSol,
      costBasisSol,
      unrealizedPnlSol,
      unrealizedPnlPct,
      dividendsUsd,
    };
  });

  const totalValueSol = interim.reduce((s, p) => s + (p.valueSol ?? 0), 0);
  const totalCostBasisSol = interim.reduce((s, p) => s + (p.costBasisSol ?? 0), 0);

  const positions: EnrichedPosition[] = interim
    .map((p) => ({
      ...p,
      allocationPct:
        p.valueSol != null && totalValueSol > 0 ? p.valueSol / totalValueSol : null,
    }))
    .sort((a, b) => (b.valueSol ?? 0) - (a.valueSol ?? 0));

  return { positions, totalValueSol, totalCostBasisSol };
}

// The value curve itself is reconstructed server-side (DB-only, no RPC) via
// POST /api/trading/portfolio/value-series — see usePortfolioValueSeries. The
// client only needs the CurvePoint/CurveRange shapes below.

export type CurveRange = "1D" | "1W" | "1M" | "3M" | "1Y" | "All";
