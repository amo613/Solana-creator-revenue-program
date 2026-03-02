import { LAMPORTS_PER_SOL } from "@solana/web3.js";

/** Format lamports as SOL; uses more decimals for very small amounts so they don't show as "0.00". */
export function formatSOL(lamports: number | bigint | string): string {
  const val = Number(lamports) / LAMPORTS_PER_SOL;
  if (val === 0) return "0.00";
  if (val < 0.000_01) return val.toFixed(10).replace(/\.?0+$/, "") || "0";
  if (val < 0.0001) return val.toFixed(8).replace(/\.?0+$/, "") || "0";
  if (val < 0.001) return val.toFixed(6).replace(/\.?0+$/, "") || "0";
  if (val < 0.01) return val.toFixed(5).replace(/\.?0+$/, "") || "0";
  return val.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
}

export function formatUSDC(atomicUnits: number | bigint | string): string {
  const val = Number(atomicUnits) / 1_000_000;
  return val.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

export function formatNumber(n: number | bigint | string): string {
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  if (num >= 1_000_000_000) return (num / 1_000_000_000).toFixed(1) + "B";
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1) + "K";
  return num.toLocaleString();
}

/** Format share amounts (always decimal point, no M/K/B). Use for creator token balances. */
export function formatShares(n: number | bigint | string): string {
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function formatPercent(n: number): string {
  return (n * 100).toFixed(2) + "%";
}

export function shortenAddress(address: string, chars = 4): string {
  return `${address.slice(0, chars)}...${address.slice(-chars)}`;
}

export function timeAgo(date: string | Date): string {
  const ms = new Date(date).getTime();
  if (!Number.isFinite(ms)) return "—";
  const seconds = Math.floor((Date.now() - ms) / 1000);
  if (seconds < 0) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function countdown(targetDate: string | Date): string {
  const targetMs = new Date(targetDate).getTime();
  if (!Number.isFinite(targetMs)) return "—";
  const diff = targetMs - Date.now();
  if (diff <= 0) return "Ended";
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diff % (1000 * 60)) / 1000);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
