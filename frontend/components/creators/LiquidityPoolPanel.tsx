"use client";

import { useState, useEffect, useCallback } from "react";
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

// ── Circular SOL reserves gauge ────────────────────────────────────────────────
function SolGauge({ solAmount, maxSol = 200 }: { solAmount: number; maxSol?: number }) {
  const pct = Math.min(solAmount / maxSol, 1);
  const R = 36;
  const cx = 45;
  const cy = 48;
  const circumference = 2 * Math.PI * R;
  const arcFraction = 0.75;
  const bgDash = circumference * arcFraction;
  const bgGap = circumference * 0.25;
  const fillDash = circumference * arcFraction * pct;

  return (
    <svg width="90" height="85" viewBox="0 0 90 85" aria-label="SOL reserves gauge">
      {/* Background track (270°) */}
      <circle
        cx={cx} cy={cy} r={R}
        fill="none"
        stroke="rgba(255,255,255,0.07)"
        strokeWidth="7"
        strokeDasharray={`${bgDash} ${bgGap}`}
        strokeLinecap="round"
        transform={`rotate(-225 ${cx} ${cy})`}
      />
      {/* Filled track */}
      {pct > 0 && (
        <circle
          cx={cx} cy={cy} r={R}
          fill="none"
          stroke="rgba(210,255,58,0.75)"
          strokeWidth="7"
          strokeDasharray={`${fillDash} ${circumference - fillDash}`}
          strokeLinecap="round"
          transform={`rotate(-225 ${cx} ${cy})`}
        />
      )}
      {/* Center label */}
      <text x={cx} y={cy - 4} textAnchor="middle" fontSize="13" fontWeight="bold" fill="white" fontFamily="monospace">
        {solAmount >= 1000 ? `${(solAmount / 1000).toFixed(1)}k` : solAmount.toFixed(1)}
      </text>
      <text x={cx} y={cy + 10} textAnchor="middle" fontSize="8" fill="rgba(255,255,255,0.4)" fontFamily="monospace">
        SOL
      </text>
    </svg>
  );
}

// ── Hyperbolic weight curve visualization ─────────────────────────────────────
function WeightCurve({
  nextLValue,
  depositSol,
}: {
  nextLValue: string;
  depositSol: number;
}) {
  const W = 280;
  const H = 80;
  const maxX = 80;

  const f = (xSol: number) => {
    const p = 40 - xSol;
    return 1.09 + p / Math.sqrt(p * p + 250);
  };

  const points: string[] = [];
  for (let i = 0; i <= 100; i++) {
    const xSol = (i / 100) * maxX;
    const y = f(xSol);
    const px = (i / 100) * W;
    const py = H - ((y - 0.09) / 2.05) * H;
    points.push(`${px},${py}`);
  }

  const currentX = lamportsToSol(nextLValue);
  const endX = currentX + depositSol;
  const cpx = (currentX / maxX) * W;
  const epx = Math.min((endX / maxX) * W, W);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 80 }} aria-label="Weight curve">
      <polyline points={points.join(" ")} fill="none" stroke="rgba(210,255,58,0.25)" strokeWidth="1.5" />
      {depositSol > 0 && (
        <rect x={cpx} y={0} width={Math.max(epx - cpx, 2)} height={H} fill="rgba(210,255,58,0.08)" rx="2" />
      )}
      <line x1={cpx} y1={0} x2={cpx} y2={H} stroke="rgba(210,255,58,0.5)" strokeWidth="1" strokeDasharray="3,3" />
      <text x="4" y={H - 4} fontSize="8" fill="rgba(255,255,255,0.3)">0 SOL</text>
      <text x={W - 30} y={H - 4} fontSize="8" fill="rgba(255,255,255,0.3)">80 SOL</text>
      <text x={W / 2 - 12} y="10" fontSize="8" fill="rgba(210,255,58,0.6)">40 SOL peak</text>
    </svg>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function LiquidityPoolPanel({
  creatorMint,
  creatorHandle,
  poolStateAddress,
  realSolReserves,
  className = "",
}: LiquidityPoolPanelProps) {
  const wallet = useWallet();
  const { publicKey } = wallet;
  const { connection } = useConnection();

  const [tab, setTab] = useState<"deposit" | "positions">("deposit");
  const [vault, setVault] = useState<VaultState | null>(null);
  const [apy, setApy] = useState<ApyData | null>(null);
  const [positions, setPositions] = useState<LpPosition[]>([]);
  const [loading, setLoading] = useState(true);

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

  const loadPositions = useCallback(async () => {
    if (!publicKey) return;
    try {
      const res = await fetch(
        `${apiBase}/api/liquidity/${creatorMint}/positions?wallet=${publicKey.toString()}`
      );
      if (res.ok) {
        const data = await res.json();
        setPositions(data.positions ?? []);
      }
    } catch (err) {
      console.error("[LP positions] failed to load", err);
    }
  }, [apiBase, creatorMint, publicKey]);

  useEffect(() => { loadVault(); }, [loadVault]);
  useEffect(() => { loadPositions(); }, [loadPositions]);
  useEffect(() => { if (tab === "positions") loadPositions(); }, [tab]);

  const solInput = parseFloat(depositSol) || 0;
  const isValidDeposit = solInput >= LP_MIN_DEPOSIT_SOL;

  const estimatedWeight =
    isValidDeposit
      ? ((solInput * 1.09 + (40 - solInput / 2) / Math.sqrt((40 - solInput / 2) ** 2 + 250)) * 1e9).toFixed(0)
      : "0";

  async function syncPosition(nftMint: string, action: "deposit" | "withdraw" | "claim") {
    // Give the backend RPC a moment to see the confirmed account before syncing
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
      await loadVault();
      await loadPositions();
    } catch (err: any) {
      setDepositError(err.message ?? "Transaction failed");
    } finally {
      setDepositing(false);
    }
  }

  const realSol = Number(realSolReserves) / 1e9;
  const lpSol = vault ? lamportsToSol(vault.totalLpSolDeposited) : 0;
  const seedSol = Math.max(0, realSol - lpSol);

  const QUICK_AMOUNTS = [
    { label: "0.25", value: "0.25" },
    { label: "0.5",  value: "0.5"  },
    { label: "0.75", value: "0.75" },
    { label: "1 SOL", value: "1"   },
  ] as const;

  return (
    <div
      className={`rounded-2xl overflow-hidden ${className}`}
      style={{ background: "var(--bg-1, #111)", border: "1px solid rgba(255,255,255,0.07)" }}
    >
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full" style={{ background: "var(--lime, #d2ff3a)" }} />
          <span className="font-mono text-xs uppercase tracking-widest" style={{ color: "var(--ink-2, #aaa)" }}>
            V2 · LP Pool
          </span>
          <span
            className="font-mono text-[10px] px-2 py-0.5 rounded-full"
            style={{ background: "rgba(210,255,58,0.1)", color: "var(--lime, #d2ff3a)", border: "1px solid rgba(210,255,58,0.2)" }}
          >
            {creatorHandle.toUpperCase()}
          </span>
        </div>
        {apy && (
          <div className="flex items-center gap-1">
            <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #777)" }}>Est. APY</span>
            <span className="font-mono text-sm font-bold" style={{ color: "var(--lime, #d2ff3a)" }}>
              {apy.estimatedApyPct.toFixed(1)}%
            </span>
          </div>
        )}
      </div>

      {/* ── Fee Split 35 / 30 / 35 ──────────────────────────────────── */}
      <div
        className="px-4 py-3"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <div className="font-mono text-[9px] uppercase tracking-widest mb-2" style={{ color: "var(--ink-3, #777)" }}>
          Fee Split · Per Trade
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Platform", pct: 35 },
            { label: "Creator", pct: 30 },
            { label: "LP Pool", pct: 35, highlight: true },
          ].map(({ label, pct, highlight }) => (
            <div
              key={label}
              className="rounded-xl py-2 text-center"
              style={{
                background: highlight ? "rgba(210,255,58,0.07)" : "rgba(255,255,255,0.03)",
                border: `1px solid ${highlight ? "rgba(210,255,58,0.2)" : "rgba(255,255,255,0.06)"}`,
              }}
            >
              <div
                className="font-mono text-[20px] font-bold leading-tight"
                style={{ color: highlight ? "var(--lime, #d2ff3a)" : "var(--ink-1, #ccc)" }}
              >
                {pct}%
              </div>
              <div className="font-mono text-[9px] uppercase tracking-widest mt-0.5" style={{ color: "var(--ink-3, #777)" }}>
                {label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Pool reserves + LP stats ────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        {/* Circular gauge */}
        <div className="flex-shrink-0">
          <SolGauge solAmount={realSol} />
          <div className="font-mono text-[9px] uppercase tracking-widest text-center mt-0.5" style={{ color: "var(--ink-3, #777)" }}>
            Real Reserves
          </div>
        </div>

        {/* Breakdown */}
        <div className="flex-1 space-y-2">
          <div>
            <div className="flex justify-between items-center mb-0.5">
              <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #777)" }}>LP Deposited</span>
              <span className="font-mono text-[11px]" style={{ color: "var(--lime, #d2ff3a)" }}>
                {lpSol.toFixed(2)} SOL
              </span>
            </div>
            <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${realSol > 0 ? Math.min((lpSol / realSol) * 100, 100) : 0}%`,
                  background: "var(--lime, #d2ff3a)",
                }}
              />
            </div>
          </div>
          <div>
            <div className="flex justify-between items-center mb-0.5">
              <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #777)" }}>Seed SOL</span>
              <span className="font-mono text-[11px]" style={{ color: "var(--ink-1, #ccc)" }}>
                {seedSol.toFixed(2)} SOL
              </span>
            </div>
            <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${realSol > 0 ? Math.min((seedSol / realSol) * 100, 100) : 0}%`,
                  background: "rgba(255,255,255,0.25)",
                }}
              />
            </div>
          </div>
          <div className="flex justify-between pt-1">
            <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #777)" }}>
              {vault?.lpCount ?? "—"} LPs
            </span>
            <span className="font-mono text-[10px]" style={{ color: "var(--lime, #d2ff3a)" }}>
              {vault ? formatSol(vault.totalLpFeesEver, 4) : "—"} earned
            </span>
          </div>
        </div>
      </div>

      {/* ── Tabs ────────────────────────────────────────────────────── */}
      <div className="flex" style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        {(["deposit", "positions"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className="flex-1 font-mono text-xs py-2.5 uppercase tracking-widest transition-colors"
            style={
              tab === t
                ? { color: "var(--lime, #d2ff3a)", borderBottom: "2px solid var(--lime, #d2ff3a)" }
                : { color: "var(--ink-3, #777)", borderBottom: "2px solid transparent" }
            }
          >
            {t === "positions" ? `My Positions (${positions.length})` : t}
          </button>
        ))}
      </div>

      <div className="p-4 space-y-4">

        {/* ── DEPOSIT TAB ─────────────────────────────────────────────── */}
        {tab === "deposit" && (
          <>
            {/* Weight curve */}
            <div>
              <div className="font-mono text-[10px] uppercase tracking-widest mb-2" style={{ color: "var(--ink-3, #777)" }}>
                Weight Curve · Queue Position
              </div>
              <div className="rounded-xl overflow-hidden p-2" style={{ background: "rgba(0,0,0,0.3)" }}>
                <WeightCurve nextLValue={vault?.nextLValue ?? "0"} depositSol={solInput} />
              </div>
              {vault && (
                <div className="font-mono text-[10px] mt-1" style={{ color: "var(--ink-3, #777)" }}>
                  Queue L-value:{" "}
                  <span style={{ color: "var(--ink-1, #ccc)" }}>{formatSol(vault.nextLValue, 2)}</span>
                </div>
              )}
            </div>

            {/* Deposit input */}
            <div className="rounded-xl p-3 space-y-2" style={{ background: "rgba(0,0,0,0.3)" }}>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-widest" style={{ color: "var(--ink-3, #777)" }}>
                  Deposit SOL
                </span>
                <span className="font-mono text-[10px]" style={{ color: "var(--ink-3, #777)" }}>
                  Min {LP_MIN_DEPOSIT_SOL} SOL
                </span>
              </div>
              <div className="flex items-center rounded-lg px-3 py-2" style={{ background: "rgba(255,255,255,0.04)" }}>
                <input
                  type="number"
                  value={depositSol}
                  onChange={(e) => setDepositSol(e.target.value)}
                  placeholder="0.00"
                  min={LP_MIN_DEPOSIT_SOL}
                  step="0.1"
                  className="flex-1 bg-transparent font-mono text-lg outline-none"
                  style={{ color: "var(--ink-0, #fff)" }}
                />
                <span className="font-mono text-sm ml-2" style={{ color: "var(--ink-3, #777)" }}>SOL</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {QUICK_AMOUNTS.map((q) => (
                  <button
                    key={q.value}
                    type="button"
                    onClick={() => setDepositSol(q.value)}
                    className="font-mono text-[11px] py-1.5 rounded-lg transition"
                    style={{ background: "rgba(255,255,255,0.06)", color: "var(--ink-2, #bbb)" }}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Position summary */}
            {isValidDeposit && (
              <div
                className="rounded-xl p-3 space-y-1.5"
                style={{ background: "rgba(210,255,58,0.05)", border: "1px solid rgba(210,255,58,0.15)" }}
              >
                <div className="flex justify-between">
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #777)" }}>New position</span>
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-1, #ccc)" }}>{solInput.toFixed(4)} SOL</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #777)" }}>Est. weight</span>
                  <span className="font-mono text-[11px]" style={{ color: "var(--lime, #d2ff3a)" }}>{formatWeight(estimatedWeight)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #777)" }}>Lock until</span>
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-2, #bbb)" }}>
                    {new Date(Date.now() + LP_LOCK_DAYS * 86400000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-3, #777)" }}>Fee share</span>
                  <span className="font-mono text-[11px]" style={{ color: "var(--ink-2, #bbb)" }}>35% of trading fees</span>
                </div>
              </div>
            )}

            {/* Info */}
            <div
              className="rounded-xl p-3"
              style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}
            >
              <div className="font-mono text-[10px] uppercase tracking-widest mb-1" style={{ color: "var(--ink-3, #777)" }}>How LP Works</div>
              <p className="font-mono text-[11px] leading-relaxed" style={{ color: "var(--ink-3, #777)" }}>
                Deposit SOL to deepen the pool and earn 35% of all trading fees. Weight is calculated via a
                hyperbolic curve — earlier depositors earn more per SOL. Positions are locked for {LP_LOCK_DAYS} days.
                Fees auto-claim on withdrawal.
              </p>
            </div>

            {/* Deposit button */}
            {!publicKey ? (
              <div
                className="w-full py-3 rounded-xl font-mono text-sm text-center"
                style={{ background: "rgba(255,255,255,0.06)", color: "var(--ink-3, #777)" }}
              >
                Connect Wallet to Deposit
              </div>
            ) : (
              <button
                onClick={handleDeposit}
                disabled={!isValidDeposit || depositing}
                className="w-full py-3 rounded-xl font-mono text-sm font-semibold transition disabled:opacity-40"
                style={{
                  background: isValidDeposit ? "var(--lime, #d2ff3a)" : "rgba(255,255,255,0.08)",
                  color: isValidDeposit ? "#000" : "var(--ink-3, #777)",
                }}
              >
                {depositing ? "Depositing…" : isValidDeposit ? `Deposit ${solInput.toFixed(4)} SOL` : `Min ${LP_MIN_DEPOSIT_SOL} SOL required`}
              </button>
            )}

            {depositError && (
              <div
                className="font-mono text-[11px] px-3 py-2 rounded-lg"
                style={{ background: "rgba(255,80,80,0.08)", border: "1px solid rgba(255,80,80,0.2)", color: "#ff6060" }}
              >
                {depositError}
              </div>
            )}
            {depositTx && (
              <div
                className="font-mono text-[11px] px-3 py-2 rounded-lg"
                style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime, #d2ff3a)" }}
              >
                ✓ Deposited!{" "}
                <a href={`https://solscan.io/tx/${depositTx}${solscanCluster()}`} target="_blank" rel="noopener noreferrer" className="underline">
                  View tx
                </a>
              </div>
            )}
          </>
        )}

        {/* ── POSITIONS TAB ───────────────────────────────────────────── */}
        {tab === "positions" && (
          <>
            {!publicKey ? (
              <div className="py-8 text-center font-mono text-sm" style={{ color: "var(--ink-3, #777)" }}>
                Connect wallet to view positions
              </div>
            ) : positions.length === 0 ? (
              <div className="py-8 text-center font-mono text-sm" style={{ color: "var(--ink-3, #777)" }}>
                No active LP positions for this pool
              </div>
            ) : (
              <div className="space-y-3">
                {positions.map((pos) => (
                  <PositionCard
                    key={pos.nftMint}
                    position={pos}
                    creatorMint={creatorMint}
                    poolStateAddress={poolStateAddress ?? null}
                    onRefresh={loadPositions}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Position Card ──────────────────────────────────────────────────────────────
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
      className="rounded-xl p-3 space-y-2"
      style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.07)" }}
    >
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div
            className="w-6 h-6 rounded flex items-center justify-center font-mono text-[9px]"
            style={{ background: "rgba(210,255,58,0.1)", border: "1px solid rgba(210,255,58,0.2)", color: "var(--lime, #d2ff3a)" }}
          >
            LP
          </div>
          <span className="font-mono text-[11px]" style={{ color: "var(--ink-1, #ccc)" }}>
            {deposited.toFixed(3)} SOL
          </span>
        </div>
        {position.isLocked ? (
          <span
            className="font-mono text-[10px] px-2 py-0.5 rounded-full"
            style={{ background: "rgba(251,191,36,0.12)", color: "#fbbf24" }}
          >
            🔒 {formatCountdown(position.lockedUntil)}
          </span>
        ) : (
          <span
            className="font-mono text-[10px] px-2 py-0.5 rounded-full"
            style={{ background: "rgba(210,255,58,0.12)", color: "var(--lime, #d2ff3a)" }}
          >
            Unlocked
          </span>
        )}
      </div>

      {/* NFT mint */}
      <div className="font-mono text-[9px]" style={{ color: "var(--ink-3, #777)" }}>
        NFT: {position.nftMint.slice(0, 8)}…{position.nftMint.slice(-4)}
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <div className="font-mono text-[9px]" style={{ color: "var(--ink-3, #777)" }}>Weight</div>
          <div className="font-mono text-[11px]" style={{ color: "var(--ink-1, #ccc)" }}>{formatWeight(position.fixedWeight)}</div>
        </div>
        <div>
          <div className="font-mono text-[9px]" style={{ color: "var(--ink-3, #777)" }}>Pending</div>
          <div className="font-mono text-[11px]" style={{ color: "var(--lime, #d2ff3a)" }}>
            {pending !== null ? `${pending.toFixed(6)} SOL` : "—"}
          </div>
        </div>
        <div>
          <div className="font-mono text-[9px]" style={{ color: "var(--ink-3, #777)" }}>Claimed</div>
          <div className="font-mono text-[11px]" style={{ color: "var(--ink-2, #bbb)" }}>{claimed.toFixed(6)} SOL</div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-2 pt-1">
        <button
          disabled={claiming}
          onClick={handleClaim}
          className="flex-1 py-2 rounded-lg font-mono text-[11px] transition disabled:opacity-40"
          style={{ background: "rgba(210,255,58,0.1)", border: "1px solid rgba(210,255,58,0.25)", color: "var(--lime, #d2ff3a)" }}
        >
          {claiming ? "Claiming…" : "Claim Fees"}
        </button>
        <button
          disabled={position.isLocked || withdrawing}
          onClick={handleWithdraw}
          className="flex-1 py-2 rounded-lg font-mono text-[11px] transition disabled:opacity-40"
          style={{
            background: "rgba(255,255,255,0.06)",
            color: position.isLocked ? "var(--ink-3, #777)" : "var(--ink-1, #ccc)",
          }}
        >
          {withdrawing ? "Withdrawing…" : "Withdraw"}
        </button>
      </div>

      {error && (
        <div className="font-mono text-[10px] px-2 py-1.5 rounded" style={{ background: "rgba(255,80,80,0.08)", color: "#ff6060" }}>
          {error}
        </div>
      )}
      {successTx && (
        <div className="font-mono text-[10px] px-2 py-1.5 rounded" style={{ background: "rgba(210,255,58,0.08)", color: "var(--lime, #d2ff3a)" }}>
          ✓{" "}
          <a href={`https://solscan.io/tx/${successTx}${solscanCluster()}`} target="_blank" rel="noopener noreferrer" className="underline">
            View tx
          </a>
        </div>
      )}
    </div>
  );
}
