"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  depositLiquidity,
  claimLpFees,
  withdrawLiquidity,
  LP_MIN_DEPOSIT_SOL,
  LP_LOCK_DAYS,
} from "@/lib/solana/lpOperations";

// ── Types ──────────────────────────────────────────────────────────────────────
interface VaultState {
  vaultPda: string;
  poolState: string;
  nextLValue: string;
  totalLpSolDeposited: string;
  totalLpFeesEver: string;
  totalWeightInPool: string;
  lpCount: number;
  lpThresholdLam?: string;        // per-pool inflection point (lamports); falls back to 40 SOL
  lpThresholdIsDefault?: boolean; // true when pool uses the 40 SOL default
}

interface LpPosition {
  positionPda: string;
  nftMint: string;
  solDeposited: string;
  lValue: string;
  fixedWeight: string;
  rewardCheckpoint: string;
  feesClaimed: string;
  lockedUntil: string;
  isLocked: boolean;
  pendingFees?: string;
  status: "active" | "closed";
  walletAddress: string | null;
  depositedAt: string | null;
}

interface ApyData {
  estimatedApyPct: number;
  weeklyVolumeLamports: string;
  weeklyLpFees: string;
  totalDepositedLamports: string;
}

interface LiquidityPoolPanelProps {
  creatorMint: string;
  creatorHandle: string;
  poolStateAddress?: string | null;
  realSolReserves: bigint;
  className?: string;
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function lamportsToSol(lam: string | bigint | undefined | null): number {
  if (lam === undefined || lam === null || lam === "") return 0;
  return Number(BigInt(lam)) / LAMPORTS_PER_SOL;
}

function formatSol(lam: string | bigint, decimals = 3): string {
  return lamportsToSol(lam).toFixed(decimals) + " SOL";
}

function formatWeight(w: string): string {
  const n = Number(w);
  if (n === 0) return "0";
  if (n > 1e12) return (n / 1e12).toFixed(3) + "T";
  if (n > 1e9) return (n / 1e9).toFixed(3) + "B";
  if (n > 1e6) return (n / 1e6).toFixed(3) + "M";
  return String(Math.round(n));
}

function formatCountdown(isoDate: string): string {
  const diff = new Date(isoDate).getTime() - Date.now();
  if (diff <= 0) return "Unlocked";
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function shortWallet(w: string | null | undefined): string {
  if (!w || w.length < 9) return w ?? "—";
  return `${w.slice(0, 4)}…${w.slice(-4)}`;
}

// ── Circular SOL reserves gauge ────────────────────────────────────────────────
function SolGauge({ lpPct }: { lpPct: number }) {
  const R = 46;
  const cx = 60;
  const cy = 62;
  const circumference = 2 * Math.PI * R;
  const arcFraction = 0.75;
  const bgDash = circumference * arcFraction;
  const bgGap = circumference * 0.25;
  const fillDash = circumference * arcFraction * Math.min(lpPct, 1);

  return (
    <svg width="120" height="115" viewBox="0 0 120 115" aria-label="SOL reserves gauge">
      <defs>
        <linearGradient id="gauge-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(210,255,58,0.95)" />
          <stop offset="100%" stopColor="rgba(210,255,58,0.55)" />
        </linearGradient>
      </defs>
      {/* Background track */}
      <circle
        cx={cx} cy={cy} r={R}
        fill="none"
        stroke="rgba(255,255,255,0.06)"
        strokeWidth="9"
        strokeDasharray={`${bgDash} ${bgGap}`}
        strokeLinecap="round"
        transform={`rotate(-225 ${cx} ${cy})`}
      />
      {/* Filled track */}
      {lpPct > 0 && (
        <circle
          cx={cx} cy={cy} r={R}
          fill="none"
          stroke="url(#gauge-grad)"
          strokeWidth="9"
          strokeDasharray={`${fillDash} ${circumference - fillDash}`}
          strokeLinecap="round"
          transform={`rotate(-225 ${cx} ${cy})`}
          style={{ filter: "drop-shadow(0 0 6px rgba(210,255,58,0.45))" }}
        />
      )}
      {/* Center value */}
      <text
        x={cx} y={cy - 2} textAnchor="middle"
        fontSize="18" fontWeight="600" fill="#fff"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        style={{ letterSpacing: "-0.02em" }}
      >
        {Math.round(lpPct * 100)}%
      </text>
      <text
        x={cx} y={cy + 14} textAnchor="middle"
        fontSize="9" fill="rgba(255,255,255,0.4)"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        style={{ letterSpacing: "0.1em" }}
      >
        LP SHARE
      </text>
    </svg>
  );
}

// ── Polished hyperbolic weight curve ──────────────────────────────────────────
function WeightCurveLuxe({
  nextLValue,
  depositSol,
  thresholdSol,
}: {
  nextLValue: string;
  depositSol: number;
  thresholdSol: number;
}) {
  const W = 560;
  const H = 110;
  // Inflection point T (peak) sits at the pool's threshold; axis spans 0 → 2T.
  const T = thresholdSol > 0 ? thresholdSol : 40;
  const maxX = T * 2;
  // B_scaled in SOL² units = T² × 5 / 32 (matches the on-chain derivation).
  const bScaled = (T * T * 5) / 32;

  const f = (xSol: number) => {
    const p = T - xSol;
    return 1.09 + p / Math.sqrt(p * p + bScaled);
  };

  // Compact axis label formatter (e.g. 40, 200, 1.5k).
  const fmtX = (v: number) =>
    v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `${Math.round(v)}`;

  const points: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const xSol = (i / 120) * maxX;
    const y = f(xSol);
    const px = (i / 120) * W;
    const py = H - 14 - ((y - 0.09) / 2.05) * (H - 28);
    points.push(`${px},${py}`);
  }

  const polyline = points.join(" ");
  const areaPath = `M 0,${H - 4} L ${polyline.replace(/ /g, " L ")} L ${W},${H - 4} Z`;

  const currentX = lamportsToSol(nextLValue);
  const endX = currentX + depositSol;
  const cpx = Math.min((currentX / maxX) * W, W);
  const epx = Math.min((endX / maxX) * W, W);

  const cpy = H - 14 - ((f(currentX) - 0.09) / 2.05) * (H - 28);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full"
      style={{ height: 110, display: "block" }}
      preserveAspectRatio="none"
      aria-label="Weight curve"
    >
      <defs>
        <linearGradient id="curve-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(210,255,58,0.32)" />
          <stop offset="60%" stopColor="rgba(210,255,58,0.08)" />
          <stop offset="100%" stopColor="rgba(210,255,58,0)" />
        </linearGradient>
        <linearGradient id="curve-stroke" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="rgba(210,255,58,0.95)" />
          <stop offset="60%" stopColor="rgba(210,255,58,0.55)" />
          <stop offset="100%" stopColor="rgba(210,255,58,0.25)" />
        </linearGradient>
      </defs>

      {/* gridlines */}
      <line x1="0" y1={H - 14} x2={W} y2={H - 14} stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
      <line x1={W * 0.5} y1="4" x2={W * 0.5} y2={H - 14} stroke="rgba(255,255,255,0.04)" strokeWidth="1" strokeDasharray="2 3" />

      {/* deposit preview */}
      {depositSol > 0 && (
        <rect
          x={cpx} y={4}
          width={Math.max(epx - cpx, 2)} height={H - 18}
          fill="rgba(210,255,58,0.08)"
          stroke="rgba(210,255,58,0.18)"
          strokeWidth="1"
          rx="2"
        />
      )}

      {/* curve area */}
      <path d={areaPath} fill="url(#curve-fill)" />
      {/* curve stroke */}
      <polyline points={polyline} fill="none" stroke="url(#curve-stroke)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

      {/* current position dot */}
      <circle cx={cpx} cy={cpy} r="9" fill="rgba(210,255,58,0.12)">
        <animate attributeName="r" values="7;11;7" dur="2.4s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.5;0;0.5" dur="2.4s" repeatCount="indefinite" />
      </circle>
      <circle cx={cpx} cy={cpy} r="4" fill="#d2ff3a" stroke="#07080a" strokeWidth="1.5" />

      {/* axis labels */}
      <text x="6" y={H - 2} fontSize="9" fill="rgba(255,255,255,0.32)" fontFamily="ui-monospace, monospace" style={{ letterSpacing: "0.08em" }}>0 SOL</text>
      <text x={W * 0.5 - 22} y={H - 2} fontSize="9" fill="rgba(210,255,58,0.5)" fontFamily="ui-monospace, monospace" style={{ letterSpacing: "0.08em" }}>{fmtX(T)} PEAK</text>
      <text x={W - 38} y={H - 2} fontSize="9" fill="rgba(255,255,255,0.32)" fontFamily="ui-monospace, monospace" style={{ letterSpacing: "0.08em" }}>{fmtX(maxX)} SOL</text>

      {/* multiplier hints */}
      <text x={6} y="12" fontSize="9" fill="rgba(210,255,58,0.6)" fontFamily="ui-monospace, monospace" style={{ letterSpacing: "0.06em" }}>2.02×</text>
      <text x={W - 28} y="12" fontSize="9" fill="rgba(255,255,255,0.35)" fontFamily="ui-monospace, monospace" style={{ letterSpacing: "0.06em" }}>~0.09×</text>
    </svg>
  );
}

// ── Cooldown progress bar ─────────────────────────────────────────────────────
function CooldownBar({
  depositedAt,
  lockedUntil,
  isLocked,
}: {
  depositedAt: string | null;
  lockedUntil: string;
  isLocked: boolean;
}) {
  if (!isLocked || !depositedAt) {
    return (
      <div className="flex items-center gap-2">
        <div className="h-1 flex-1 rounded-full" style={{ background: "rgba(210,255,58,0.25)" }}>
          <div className="h-full rounded-full" style={{ width: "100%", background: "var(--lime, #d2ff3a)" }} />
        </div>
        <span className="font-mono text-[10px]" style={{ color: "var(--lime, #d2ff3a)" }}>Unlocked</span>
      </div>
    );
  }
  const start = new Date(depositedAt).getTime();
  const end = new Date(lockedUntil).getTime();
  const now = Date.now();
  const pct = Math.max(0, Math.min(1, (now - start) / (end - start)));

  return (
    <div className="flex items-center gap-2">
      <div className="h-1 flex-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.08)" }}>
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${pct * 100}%`,
            background: "linear-gradient(90deg, rgba(210,255,58,0.55), var(--lime, #d2ff3a))",
            boxShadow: "0 0 6px rgba(210,255,58,0.4)",
          }}
        />
      </div>
      <span className="font-mono text-[10px] flex-shrink-0" style={{ color: "var(--ink-2, #b0b8c4)" }}>
        🔒 {formatCountdown(lockedUntil)}
      </span>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function LiquidityPoolPanel({
  creatorMint,
  poolStateAddress,
  realSolReserves,
  className = "",
}: LiquidityPoolPanelProps) {
  const wallet = useWallet();
  const { publicKey } = wallet;
  const { connection } = useConnection();

  const [vault, setVault] = useState<VaultState | null>(null);
  const [apy, setApy] = useState<ApyData | null>(null);
  const [myPositions, setMyPositions] = useState<LpPosition[]>([]);
  const [allPositions, setAllPositions] = useState<LpPosition[]>([]);
  const [, setLoading] = useState(true);

  const [depositSol, setDepositSol] = useState("");
  const [depositing, setDepositing] = useState(false);
  const [depositError, setDepositError] = useState("");
  const [depositTx, setDepositTx] = useState("");

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

  function solscanCluster(): string {
    const ep = connection.rpcEndpoint;
    if (ep.includes("mainnet")) return "";
    if (ep.includes("testnet")) return "?cluster=testnet";
    return "?cluster=devnet";
  }

  const loadVault = useCallback(async () => {
    try {
      const [vaultRes, apyRes] = await Promise.all([
        fetch(`${apiBase}/api/liquidity/${creatorMint}/vault`),
        fetch(`${apiBase}/api/liquidity/${creatorMint}/apy`),
      ]);
      if (vaultRes.ok) setVault(await vaultRes.json());
      if (apyRes.ok) setApy(await apyRes.json());
    } catch (err) {
      console.error("[LP vault] failed to load", err);
    }
    setLoading(false);
  }, [apiBase, creatorMint]);

  const loadMyPositions = useCallback(async () => {
    if (!publicKey) {
      setMyPositions([]);
      return;
    }
    try {
      const res = await fetch(
        `${apiBase}/api/liquidity/${creatorMint}/positions?wallet=${publicKey.toString()}`
      );
      if (res.ok) {
        const data = await res.json();
        setMyPositions(data.positions ?? []);
      }
    } catch (err) {
      console.error("[LP positions] failed to load mine", err);
    }
  }, [apiBase, creatorMint, publicKey]);

  const loadAllPositions = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/liquidity/${creatorMint}/positions?limit=50`);
      if (res.ok) {
        const data = await res.json();
        setAllPositions(data.positions ?? []);
      }
    } catch (err) {
      console.error("[LP positions] failed to load all", err);
    }
  }, [apiBase, creatorMint]);

  useEffect(() => { loadVault(); }, [loadVault]);
  useEffect(() => { loadMyPositions(); }, [loadMyPositions]);
  useEffect(() => { loadAllPositions(); }, [loadAllPositions]);

  const solInput = parseFloat(depositSol) || 0;
  const isValidDeposit = solInput >= LP_MIN_DEPOSIT_SOL;

  // Per-pool inflection point (SOL). Backend returns the effective value already
  // (40 SOL default when the pool's lp_threshold_lam == 0).
  const thresholdSol = vault?.lpThresholdLam ? lamportsToSol(vault.lpThresholdLam) : 40;
  const bScaledEst = (thresholdSol * thresholdSol * 5) / 32;

  const estimatedWeight =
    isValidDeposit
      ? ((solInput * 1.09 + (thresholdSol - solInput / 2) / Math.sqrt((thresholdSol - solInput / 2) ** 2 + bScaledEst)) * 1e9).toFixed(0)
      : "0";

  // Ranking: sort by fixedWeight desc → biggest share first.
  const ranking = useMemo(() => {
    const totalWeight = allPositions.reduce(
      (acc, p) => acc + Number(p.fixedWeight || 0),
      0
    );
    const ranked = [...allPositions].sort(
      (a, b) => Number(b.fixedWeight) - Number(a.fixedWeight)
    );
    return ranked.map((p) => ({
      ...p,
      sharePct: totalWeight > 0 ? (Number(p.fixedWeight) / totalWeight) * 100 : 0,
      isMine: publicKey ? p.walletAddress === publicKey.toBase58() : false,
    }));
  }, [allPositions, publicKey]);

  async function syncPosition(nftMint: string, action: "deposit" | "withdraw" | "claim") {
    if (action === "deposit") await new Promise((r) => setTimeout(r, 3000));
    try {
      const res = await fetch(`${apiBase}/api/liquidity/${creatorMint}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ nftMint, walletAddress: publicKey!.toBase58(), action }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.error("[LP sync] backend error", res.status, body);
      }
    } catch (err) {
      console.error("[LP sync] network error", err);
    }
  }

  async function handleDeposit() {
    if (!publicKey || !isValidDeposit) return;
    setDepositing(true);
    setDepositError("");
    setDepositTx("");
    try {
      const { sig, nftMint } = await depositLiquidity(
        connection, wallet, creatorMint, poolStateAddress ?? null, solInput
      );
      setDepositTx(sig);
      setDepositSol("");
      await syncPosition(nftMint, "deposit");
      await Promise.all([loadVault(), loadMyPositions(), loadAllPositions()]);
    } catch (err: any) {
      setDepositError(err.message ?? "Transaction failed");
    } finally {
      setDepositing(false);
    }
  }

  const realSol = Number(realSolReserves) / 1e9;
  const lpSol = vault ? lamportsToSol(vault.totalLpSolDeposited) : 0;
  const seedSol = Math.max(0, realSol - lpSol);
  const lpPct = realSol > 0 ? lpSol / realSol : 0;

  const QUICK_AMOUNTS = [
    { label: "2.5",  value: "2.5" },
    { label: "5",    value: "5"   },
    { label: "7.5",  value: "7.5" },
    { label: "10 SOL", value: "10" },
  ] as const;

  // ── Position summary numbers for "deposit new" preview ────────────────
  const myTotalWeight = myPositions.reduce((acc, p) => acc + Number(p.fixedWeight || 0), 0);
  const poolTotalWeight = vault ? Number(vault.totalWeightInPool) : 0;
  const newWeight = isValidDeposit ? Number(estimatedWeight) : 0;
  const estSharePct =
    poolTotalWeight + newWeight > 0
      ? ((myTotalWeight + newWeight) / (poolTotalWeight + newWeight)) * 100
      : 0;

  return (
    <div
      className={`rounded-2xl overflow-hidden ${className}`}
      style={{ background: "var(--bg-1, #0c0e12)", border: "1px solid rgba(255,255,255,0.08)" }}
    >
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-5 py-3"
        style={{
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          background: "linear-gradient(180deg, rgba(210,255,58,0.025), transparent)",
        }}
      >
        <div className="flex items-center gap-2.5">
          <div
            className="w-1.5 h-1.5 rounded-full"
            style={{
              background: "var(--lime, #d2ff3a)",
              boxShadow: "0 0 6px var(--lime, #d2ff3a)",
              animation: "dot-pulse 1.8s ease-in-out infinite",
            }}
          />
          <span className="font-mono text-[11px] uppercase tracking-[0.16em]" style={{ color: "var(--ink-2, #b0b8c4)" }}>
            / Liquidity Pool
          </span>
          <span
            className="font-mono text-[10px] px-2 py-0.5 rounded"
            style={{ background: "rgba(210,255,58,0.1)", color: "var(--lime, #d2ff3a)", border: "1px solid rgba(210,255,58,0.22)" }}
          >
            V2 · LP
          </span>
        </div>
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-baseline gap-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest" style={{ color: "var(--ink-3, #6b7585)" }}>
              Fee split
            </span>
            <span className="font-mono text-[11px]" style={{ color: "var(--ink-2, #b0b8c4)" }}>35</span>
            <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #6b7585)" }}>/</span>
            <span className="font-mono text-[11px]" style={{ color: "var(--ink-2, #b0b8c4)" }}>30</span>
            <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #6b7585)" }}>/</span>
            <span className="font-mono text-[11px] font-semibold" style={{ color: "var(--lime, #d2ff3a)" }}>35</span>
          </div>
          {apy && (
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-widest" style={{ color: "var(--ink-3, #6b7585)" }}>
                Est. APY
              </span>
              <span className="font-mono text-base font-semibold" style={{ color: "var(--lime, #d2ff3a)" }}>
                {apy.estimatedApyPct.toFixed(1)}%
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Body: two-column grid on lg+ ──────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_1fr]">

        {/* ═══════════════ LEFT COLUMN ═══════════════ */}
        <div className="lg:border-r" style={{ borderColor: "rgba(255,255,255,0.06)" }}>

          {/* Reserves hero */}
          <div
            className="flex items-center gap-5 px-5 py-5"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <SolGauge lpPct={lpPct} />
            <div className="flex-1 min-w-0">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: "var(--ink-3, #6b7585)" }}>
                Real SOL Reserves
              </div>
              <div className="flex items-baseline gap-2 mt-1">
                <span
                  className="font-mono font-semibold"
                  style={{
                    fontSize: 36,
                    letterSpacing: "-0.03em",
                    color: "var(--ink-0, #f2f4f7)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {realSol.toFixed(2)}
                </span>
                <span className="font-mono text-sm" style={{ color: "var(--ink-3, #6b7585)" }}>
                  SOL
                </span>
              </div>
              <div className="flex items-center gap-4 mt-3 flex-wrap">
                <span className="flex items-center gap-1.5 font-mono text-[11px]" style={{ color: "var(--ink-1, #b0b8c4)" }}>
                  <span className="w-2 h-2 rounded-sm" style={{ background: "var(--lime, #d2ff3a)" }} />
                  LP {lpSol.toFixed(2)}
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[11px]" style={{ color: "var(--ink-2, #b0b8c4)" }}>
                  <span className="w-2 h-2 rounded-sm" style={{ background: "rgba(255,255,255,0.25)" }} />
                  Seed {seedSol.toFixed(2)}
                </span>
                <span className="flex items-center gap-1.5 font-mono text-[11px]" style={{ color: "var(--ink-3, #6b7585)" }}>
                  {vault?.lpCount ?? "—"} providers
                </span>
              </div>
            </div>
          </div>

          {/* Weight curve */}
          <div
            className="px-5 py-4"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: "var(--ink-3, #6b7585)" }}>
                Hyperbolic Weight Curve
              </span>
              <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #6b7585)" }}>
                earlier = more fees
              </span>
            </div>
            <div className="rounded-lg overflow-hidden" style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.04)" }}>
              <WeightCurveLuxe nextLValue={vault?.nextLValue ?? "0"} depositSol={solInput} thresholdSol={thresholdSol} />
            </div>
            {vault && (
              <div className="flex items-center justify-between mt-2">
                <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #6b7585)" }}>
                  Queue position
                </span>
                <span className="font-mono text-[11px]" style={{ color: "var(--ink-1, #b0b8c4)" }}>
                  L = {formatSol(vault.nextLValue, 2)}
                </span>
              </div>
            )}
          </div>

          {/* Active LPs ranking */}
          <div className="px-5 py-4">
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: "var(--ink-3, #6b7585)" }}>
                Active LPs · {ranking.length} {ranking.length === 1 ? "Provider" : "Providers"}
              </span>
              {ranking.length > 6 && (
                <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #6b7585)" }}>
                  scroll ↓
                </span>
              )}
            </div>

            {ranking.length === 0 ? (
              <div className="rounded-lg py-6 text-center font-mono text-[11px]"
                style={{ background: "rgba(0,0,0,0.2)", color: "var(--ink-3, #6b7585)" }}
              >
                No LP positions yet — be the first.
              </div>
            ) : (
              <div
                className="space-y-0.5 overflow-y-auto pr-1"
                style={{ maxHeight: 240 }}
              >
                {ranking.map((p, idx) => {
                  const sol = lamportsToSol(p.solDeposited);
                  return (
                    <div
                      key={p.nftMint}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded transition-colors"
                      style={{
                        background: p.isMine ? "rgba(210,255,58,0.08)" : "transparent",
                        border: `1px solid ${p.isMine ? "rgba(210,255,58,0.22)" : "transparent"}`,
                      }}
                    >
                      <span className="font-mono text-[10px] w-7 flex-shrink-0" style={{ color: "var(--ink-3, #6b7585)" }}>
                        #{String(idx + 1).padStart(2, "0")}
                      </span>
                      <span
                        className="font-mono text-[11px] flex-shrink-0"
                        style={{
                          width: 92,
                          color: p.isMine ? "var(--lime, #d2ff3a)" : "var(--ink-1, #b0b8c4)",
                          fontWeight: p.isMine ? 600 : 400,
                        }}
                      >
                        {p.isMine ? "YOU" : shortWallet(p.walletAddress)}
                      </span>
                      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(2, Math.min(100, p.sharePct))}%`,
                            background: p.isMine
                              ? "linear-gradient(90deg, rgba(210,255,58,0.9), rgba(210,255,58,0.5))"
                              : "rgba(210,255,58,0.45)",
                            boxShadow: p.isMine ? "0 0 4px rgba(210,255,58,0.5)" : "none",
                          }}
                        />
                      </div>
                      <span
                        className="font-mono text-[11px] flex-shrink-0 text-right"
                        style={{
                          width: 74,
                          color: "var(--ink-1, #b0b8c4)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {sol.toFixed(2)} SOL
                      </span>
                      <span
                        className="font-mono text-[11px] flex-shrink-0 text-right"
                        style={{
                          width: 48,
                          color: p.isMine ? "var(--lime, #d2ff3a)" : "var(--ink-2, #b0b8c4)",
                          fontWeight: p.isMine ? 600 : 400,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {p.sharePct.toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* How LP Works */}
            <div
              className="rounded-lg p-3 mt-4"
              style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] mb-1.5" style={{ color: "var(--ink-3, #6b7585)" }}>
                How LP Works
              </div>
              <p className="font-mono text-[11px] leading-relaxed" style={{ color: "var(--ink-2, #b0b8c4)" }}>
                Deposit SOL to deepen the pool and earn{" "}
                <span style={{ color: "var(--lime, #d2ff3a)" }}>35% of all trading fees</span>.
                Weight is calculated via a hyperbolic curve — earlier depositors earn more per SOL.
                Positions are locked for {LP_LOCK_DAYS} days. Fees auto-claim on withdrawal.
              </p>
            </div>
          </div>
        </div>

        {/* ═══════════════ RIGHT COLUMN ═══════════════ */}
        <div className="flex flex-col">

          {/* Your Positions */}
          <div
            className="px-5 py-4"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <div className="flex items-center justify-between mb-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em]" style={{ color: "var(--ink-3, #6b7585)" }}>
                Your Positions {myPositions.length > 0 && `· ${myPositions.length}`}
              </span>
              {myPositions.length > 0 && (
                <span
                  className="font-mono text-[9px] px-2 py-0.5 rounded-full uppercase tracking-widest"
                  style={{
                    background: "rgba(61,220,151,0.1)",
                    color: "var(--up, #3ddc97)",
                    border: "1px solid rgba(61,220,151,0.25)",
                  }}
                >
                  Active
                </span>
              )}
            </div>

            {!publicKey ? (
              <div className="rounded-lg py-6 text-center font-mono text-[11px]"
                style={{ background: "rgba(0,0,0,0.2)", color: "var(--ink-3, #6b7585)" }}
              >
                Connect wallet to view positions
              </div>
            ) : myPositions.length === 0 ? (
              <div className="rounded-lg py-5 text-center font-mono text-[11px]"
                style={{ background: "rgba(0,0,0,0.2)", color: "var(--ink-3, #6b7585)" }}
              >
                No positions yet — deposit below to earn 35% of trading fees.
              </div>
            ) : (
              <div
                className="space-y-2 overflow-y-auto pr-1"
                style={{ maxHeight: 280 }}
              >
                {myPositions.map((pos) => (
                  <PositionCard
                    key={pos.nftMint}
                    position={pos}
                    creatorMint={creatorMint}
                    poolStateAddress={poolStateAddress ?? null}
                    onRefresh={() => { loadMyPositions(); loadAllPositions(); }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Deposit form */}
          <div className="px-5 py-4 flex-1 flex flex-col">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] mb-3" style={{ color: "var(--ink-3, #6b7585)" }}>
              Deposit New Position
            </div>

            <div className="rounded-xl p-3 space-y-2" style={{ background: "rgba(0,0,0,0.28)", border: "1px solid rgba(255,255,255,0.04)" }}>
              <div className="flex items-center rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.04)" }}>
                <input
                  type="number"
                  value={depositSol}
                  onChange={(e) => setDepositSol(e.target.value)}
                  placeholder="0.00"
                  min={LP_MIN_DEPOSIT_SOL}
                  step="0.5"
                  className="flex-1 bg-transparent font-mono text-xl outline-none"
                  style={{ color: "var(--ink-0, #f2f4f7)", letterSpacing: "-0.02em" }}
                />
                <span className="font-mono text-sm ml-2" style={{ color: "var(--ink-3, #6b7585)" }}>SOL</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_AMOUNTS.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    onClick={() => setDepositSol(q.value)}
                    className="font-mono text-[11px] py-1.5 rounded-md transition-colors hover:bg-white/10"
                    style={{ background: "rgba(255,255,255,0.05)", color: "var(--ink-1, #b0b8c4)" }}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
              <div className="flex justify-between font-mono text-[10px] pt-1" style={{ color: "var(--ink-3, #6b7585)" }}>
                <span>Min {LP_MIN_DEPOSIT_SOL} SOL</span>
                <span>Lock {LP_LOCK_DAYS}d</span>
              </div>
            </div>

            {/* Live summary */}
            <div className="mt-3 space-y-1.5">
              <SummaryRow
                label="New deposit"
                value={isValidDeposit ? `${solInput.toFixed(3)} SOL` : "—"}
              />
              <SummaryRow
                label="Est. weight"
                value={isValidDeposit ? formatWeight(estimatedWeight) : "—"}
              />
              <SummaryRow
                label="Est. pool share"
                value={isValidDeposit ? `${estSharePct.toFixed(2)}%` : "—"}
                accent
              />
              <SummaryRow
                label="Lock until"
                value={isValidDeposit
                  ? new Date(Date.now() + LP_LOCK_DAYS * 86400000).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                  : "—"}
              />
            </div>

            {/* Submit */}
            <div className="mt-4">
              {!publicKey ? (
                <div
                  className="w-full py-3 rounded-xl font-mono text-sm text-center"
                  style={{ background: "rgba(255,255,255,0.05)", color: "var(--ink-3, #6b7585)" }}
                >
                  Connect Wallet to Deposit
                </div>
              ) : (
                <button
                  onClick={handleDeposit}
                  disabled={!isValidDeposit || depositing}
                  className="w-full py-3.5 rounded-xl font-mono text-sm font-bold uppercase tracking-[0.06em] transition-all disabled:opacity-40"
                  style={{
                    background: isValidDeposit ? "var(--lime, #d2ff3a)" : "rgba(255,255,255,0.06)",
                    color: isValidDeposit ? "#07080a" : "var(--ink-3, #6b7585)",
                    boxShadow: isValidDeposit && !depositing ? "0 0 20px rgba(210,255,58,0.25)" : "none",
                  }}
                >
                  {depositing ? "Depositing…" : isValidDeposit ? `Deposit ${solInput.toFixed(3)} SOL →` : "Enter Amount"}
                </button>
              )}
            </div>

            {depositError && (
              <div
                className="font-mono text-[11px] px-3 py-2 rounded-lg mt-2"
                style={{ background: "rgba(255,80,80,0.08)", border: "1px solid rgba(255,80,80,0.2)", color: "#ff6060" }}
              >
                {depositError}
              </div>
            )}
            {depositTx && (
              <div
                className="font-mono text-[11px] px-3 py-2 rounded-lg mt-2"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime, #d2ff3a)" }}
              >
                ✓ Deposited!{" "}
                <a href={`https://solscan.io/tx/${depositTx}${solscanCluster()}`} target="_blank" rel="noopener noreferrer" className="underline">
                  View tx
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Summary row ─────────────────────────────────────────────────────────────────
function SummaryRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex justify-between items-baseline">
      <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #6b7585)" }}>{label}</span>
      <span
        className="font-mono text-[12px]"
        style={{
          color: accent ? "var(--lime, #d2ff3a)" : "var(--ink-1, #b0b8c4)",
          fontWeight: accent ? 600 : 400,
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </span>
    </div>
  );
}

// ── Position Card (horizontal, with cooldown progress bar) ─────────────────────
function PositionCard({
  position,
  creatorMint,
  poolStateAddress,
  onRefresh,
}: {
  position: LpPosition;
  creatorMint: string;
  poolStateAddress: string | null;
  onRefresh: () => void;
}) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [claiming, setClaiming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [error, setError] = useState("");
  const [successTx, setSuccessTx] = useState("");

  const deposited = lamportsToSol(position.solDeposited);
  const claimed = lamportsToSol(position.feesClaimed);
  const pending = position.pendingFees ? lamportsToSol(position.pendingFees) : null;

  const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

  function solscanCluster(): string {
    const ep = connection.rpcEndpoint;
    if (ep.includes("mainnet")) return "";
    if (ep.includes("testnet")) return "?cluster=testnet";
    return "?cluster=devnet";
  }

  async function syncPosition(action: "claim" | "withdraw") {
    try {
      const res = await fetch(`${apiBase}/api/liquidity/${creatorMint}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ nftMint: position.nftMint, walletAddress: wallet.publicKey!.toBase58(), action }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        console.error("[LP sync] backend error", res.status, body);
      }
    } catch (err) {
      console.error("[LP sync] network error", err);
    }
  }

  async function handleClaim() {
    if (!wallet.publicKey) return;
    setClaiming(true);
    setError("");
    setSuccessTx("");
    try {
      const sig = await claimLpFees(connection, wallet, creatorMint, poolStateAddress, position.nftMint);
      setSuccessTx(sig);
      await syncPosition("claim");
      onRefresh();
    } catch (err: any) {
      const msg: string = err?.message ?? "Claim failed";
      const isNoFees =
        msg.toLowerCase().includes("unexpected") ||
        msg.toLowerCase().includes("simulation") ||
        msg.toLowerCase().includes("nofees") ||
        msg.toLowerCase().includes("no fees");
      setError(isNoFees ? "No fees to claim yet." : msg);
    } finally {
      setClaiming(false);
    }
  }

  async function handleWithdraw() {
    if (!wallet.publicKey || position.isLocked) return;
    setWithdrawing(true);
    setError("");
    setSuccessTx("");
    try {
      const sig = await withdrawLiquidity(connection, wallet, creatorMint, poolStateAddress, position.nftMint);
      setSuccessTx(sig);
      await syncPosition("withdraw");
      onRefresh();
    } catch (err: any) {
      setError(err.message ?? "Withdrawal failed");
    } finally {
      setWithdrawing(false);
    }
  }

  return (
    <div
      className="rounded-lg p-2.5 space-y-2"
      style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.06)" }}
    >
      {/* Top row: deposit + pending */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div
            className="w-5 h-5 rounded flex items-center justify-center font-mono text-[8px] font-bold"
            style={{ background: "rgba(210,255,58,0.12)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime, #d2ff3a)" }}
          >
            LP
          </div>
          <span className="font-mono text-[12px] font-semibold" style={{ color: "var(--ink-0, #f2f4f7)", fontVariantNumeric: "tabular-nums" }}>
            {deposited.toFixed(3)} SOL
          </span>
          <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #6b7585)" }}>
            weight {formatWeight(position.fixedWeight)}
          </span>
        </div>
        <div className="text-right">
          <div className="font-mono text-[9px] uppercase tracking-widest" style={{ color: "var(--ink-3, #6b7585)" }}>
            Pending
          </div>
          <div className="font-mono text-[11px]" style={{ color: "var(--lime, #d2ff3a)", fontVariantNumeric: "tabular-nums" }}>
            {pending !== null ? `${pending.toFixed(5)} SOL` : "—"}
          </div>
        </div>
      </div>

      {/* Cooldown */}
      <CooldownBar
        depositedAt={position.depositedAt}
        lockedUntil={position.lockedUntil}
        isLocked={position.isLocked}
      />

      {/* Footer row: claimed + actions */}
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-[10px] flex-1" style={{ color: "var(--ink-3, #6b7585)" }}>
          Claimed {claimed.toFixed(4)} SOL
        </span>
        <button
          disabled={claiming}
          onClick={handleClaim}
          className="px-2.5 py-1 rounded font-mono text-[10px] uppercase tracking-widest transition disabled:opacity-40"
          style={{ background: "rgba(210,255,58,0.1)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime, #d2ff3a)" }}
        >
          {claiming ? "Claiming…" : "Claim"}
        </button>
        <button
          disabled={position.isLocked || withdrawing}
          onClick={handleWithdraw}
          className="px-2.5 py-1 rounded font-mono text-[10px] uppercase tracking-widest transition disabled:opacity-40"
          style={{
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            color: position.isLocked ? "var(--ink-3, #6b7585)" : "var(--ink-1, #b0b8c4)",
          }}
        >
          {withdrawing ? "…" : "Withdraw"}
        </button>
      </div>

      {error && (
        <div className="font-mono text-[10px] px-2 py-1 rounded" style={{ background: "rgba(255,80,80,0.08)", color: "#ff6060" }}>
          {error}
        </div>
      )}
      {successTx && (
        <div className="font-mono text-[10px] px-2 py-1 rounded" style={{ background: "rgba(210,255,58,0.08)", color: "var(--lime, #d2ff3a)" }}>
          ✓{" "}
          <a href={`https://solscan.io/tx/${successTx}${solscanCluster()}`} target="_blank" rel="noopener noreferrer" className="underline">
            View tx
          </a>
        </div>
      )}
    </div>
  );
}
