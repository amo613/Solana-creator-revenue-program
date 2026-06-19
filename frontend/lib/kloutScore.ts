// Shared types + helpers for the Klout Score (mirrors backend scoreService.ts).

export type ScorePlatform = "youtube" | "x" | "tiktok" | "instagram";

export interface ScorePillar {
  key: string;
  label: string;
  value: number; // 0..100
  weight: number;
  blurb: string;
}

export interface ScoreTier {
  name: string;
  color: string;
  min: number;
  next?: { name: string; min: number };
}

export interface KloutScore {
  total: number; // 0..1000
  tier: ScoreTier;
  confidence: "estimate" | "verified";
  pillars: ScorePillar[];
}

export interface KloutVerdict {
  headline: string;
  strength: string;
  levelUp: string;
}

export interface ScoreMetrics {
  platform: ScorePlatform;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  subscribers: number;
  avgViews: number;
  engagementRate: number;
  verified: boolean;
}

export interface ScoreValuation {
  totalValuationUsd: number;
  pricePerShareUsd: number;
  estimatedMonthlyRevenueUsd: number;
}

export interface ScoreCategory {
  key: string;
  label: string;
  color: string;
}

export interface ScorePayload {
  metrics: ScoreMetrics;
  valuation: ScoreValuation;
  score: KloutScore;
  category?: ScoreCategory;
  generatedAt: string;
}

export function formatUsd(value: number): string {
  // Guard NaN/Infinity/negatives — these quantities are non-negative by domain.
  const n = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

export function formatNumber(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export const platformLabel = (p: string): string =>
  p === "youtube" ? "YouTube" : p === "tiktok" ? "TikTok" : p === "instagram" ? "Instagram" : "X";
