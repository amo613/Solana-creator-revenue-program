"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Transaction,
  TransactionInstruction,
  PublicKey,
} from "@solana/web3.js";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { useCreator, useDividends } from "@/lib/hooks";
import { formatUSDC, countdown } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import * as api from "@/lib/api";
import { USDC_MINT } from "@/lib/solana/constants";
import { confirmTransaction } from "@/lib/solana/confirmTx";
import { useTradeEffect } from "@/components/TradeSuccessEffect";

const USDC_DECIMALS = 6;

export default function DividendsPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading: creatorLoading } = useCreator(
    params?.handle ?? ""
  );
  const { data: dividendData, loading: divLoading, mutate: mutateDividends } =
    useDividends(creator?.id ?? null);
  const { connection } = useConnection();
  const wallet = useWallet();
  const { publicKey } = wallet;
  const [claiming, setClaiming] = useState<string | null>(null);
  const [proofData, setProofData] = useState<Record<string, any>>({});
  const [preparing, setPreparing] = useState<string | null>(null);
  const [funding, setFunding] = useState<string | null>(null);
  const [showNewRound, setShowNewRound] = useState(false);
  const QUARTER_DATES: Record<number, [string, string]> = {
    1: ["01-01", "03-31"],
    2: ["04-01", "06-30"],
    3: ["07-01", "09-30"],
    4: ["10-01", "12-31"],
  };
  const [newRoundForm, setNewRoundForm] = useState({
    quarter: Math.floor(new Date().getMonth() / 3) + 1,
    year: new Date().getFullYear(),
    declaredRevenueUsdc: "",
  });
  const [starting, setStarting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { trigger: triggerEffect, portal: tradePortal } = useTradeEffect();

  const loading = creatorLoading || divLoading;
  const isCreator =
    creator && publicKey && creator.walletAddress === publicKey.toBase58();

  async function loadProof(roundId: string) {
    if (!publicKey) return;
    try {
      const proof = await api.getMerkleProof(roundId, publicKey.toBase58());
      setProofData((prev) => ({ ...prev, [roundId]: proof }));
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      const isNotFound =
        msg.includes("404") ||
        msg.toLowerCase().includes("no allocation") ||
        msg.toLowerCase().includes("not found");
      setProofData((prev) => ({
        ...prev,
        [roundId]: {
          error: isNotFound
            ? "No claim available — you did not hold shares at the time of the snapshot."
            : `Failed to load claim data: ${msg}`,
        },
      }));
    }
  }

  async function handleClaim(round: any) {
    if (!publicKey || !wallet.sendTransaction) return;
    const roundId = round.id as string;
    setClaiming(roundId);
    setActionError(null);
    try {
      if (!proofData[roundId]) {
        await loadProof(roundId);
      }

      const { instruction } = await api.buildClaimInstruction(roundId);
      if (!instruction) {
        throw new Error("Failed to build claim instruction");
      }

      const keys = instruction.keys.map((k: any) => ({
        pubkey: new PublicKey(k.pubkey),
        isSigner: k.isSigner,
        isWritable: k.isWritable,
      }));
      const programId = new PublicKey(instruction.programId);
      const data = Buffer.from(instruction.data, "base64");

      const ix = new TransactionInstruction({
        keys,
        programId,
        data,
      });

      const toAccount = getAssociatedTokenAddressSync(USDC_MINT, publicKey, false, TOKEN_PROGRAM_ID);
      const createAtaIxs: TransactionInstruction[] = [];
      if (toAccount) {
        const info = await connection.getAccountInfo(toAccount);
        if (!info) {
          const ataIx = createAssociatedTokenAccountInstruction(
            publicKey,
            toAccount,
            publicKey,
            USDC_MINT,
            TOKEN_PROGRAM_ID
          );
          createAtaIxs.push(ataIx);
        }
      }

      const tx = new Transaction().add(...createAtaIxs, ix);
      const sig = await wallet.sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });

      await confirmTransaction(connection, sig);
      await api.registerClaim(roundId, sig);

      setProofData((prev) => ({
        ...prev,
        [roundId]: { ...(prev[roundId] || {}), claimed: true },
      }));
      mutateDividends?.();
      // 🎉 Gold confetti on successful claim
      const claimAmt = proofData[roundId]?.amount;
      triggerEffect("dividend", claimAmt ? `🎉 ${formatUSDC(claimAmt)} USDC claimed!` : "🎉 Dividend claimed!", sig);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.error("Claim failed:", msg);
      setActionError(`Claim failed: ${msg}`);
    } finally {
      setClaiming(null);
    }
  }

  async function handlePrepare(roundId: string) {
    setPreparing(roundId);
    setActionError(null);
    try {
      await api.prepareDividendRound(roundId);
      if (!creator?.id) return;
      let completed = false;
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const fresh = await api.getDividendRounds(creator.id);
        await mutateDividends?.();
        const round = (fresh?.rounds || []).find((r: any) => r.id === roundId);
        if (round?.status === "SNAPSHOT_DONE") {
          completed = true;
          break;
        }
      }
      if (!completed) {
        setActionError("Snapshot is still processing. Please refresh the page in a moment.");
      }
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.error("Prepare failed:", msg);
      setActionError(`Prepare failed: ${msg}`);
    } finally {
      setPreparing(null);
    }
  }

  async function handleFund(round: any) {
    if (!publicKey || !wallet.sendTransaction || !creator) return;
    const roundId = round.id as string;
    setFunding(roundId);
    setActionError(null);
    try {
      const { instruction } = await api.getFundInstruction(roundId);
      if (!instruction) throw new Error("Failed to get fund instruction");

      const keys = instruction.keys.map((k: any) => ({
        pubkey: new PublicKey(k.pubkey),
        isSigner: k.isSigner,
        isWritable: k.isWritable,
      }));
      const programId = new PublicKey(instruction.programId);
      const data = Buffer.from(instruction.data, "base64");
      const ix = new TransactionInstruction({
        keys,
        programId,
        data,
      });

      const creatorUsdcAta = getAssociatedTokenAddressSync(
        USDC_MINT,
        publicKey,
        false,
        TOKEN_PROGRAM_ID
      );
      const createAtaIxs: TransactionInstruction[] = [];
      const ataInfo = await connection.getAccountInfo(creatorUsdcAta);
      if (!ataInfo) {
        createAtaIxs.push(
          createAssociatedTokenAccountInstruction(
            publicKey,
            creatorUsdcAta,
            publicKey,
            USDC_MINT,
            TOKEN_PROGRAM_ID
          )
        );
      }

      const tx = new Transaction().add(...createAtaIxs, ix);
      const sig = await wallet.sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });

      await confirmTransaction(connection, sig);
      await api.fundDividendRound(roundId, sig);
      mutateDividends?.();
      triggerEffect("dividend", "💰 Dividends funded! Holders can now claim.", sig);
      triggerEffect("vesting", "🔓 Vesting tranche released — creator shares unlocked!", sig);
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.error("Fund failed:", msg);
      setActionError(`Funding failed: ${msg}`);
    } finally {
      setFunding(null);
    }
  }

  async function handleStartRound(e: React.FormEvent) {
    e.preventDefault();
    if (!creator?.id || starting) return;
    const { quarter, year, declaredRevenueUsdc } = newRoundForm;
    if (!declaredRevenueUsdc.trim()) return;
    const amount = Math.round(parseFloat(declaredRevenueUsdc) * 10 ** USDC_DECIMALS);
    if (!Number.isFinite(amount) || amount <= 0) return;

    const q = Math.max(1, Math.min(4, Math.floor(Number(quarter)))) || 1;
    const [startSuffix, endSuffix] = QUARTER_DATES[q];
    const periodStart = `${year}-${startSuffix}`;
    const periodEnd = `${year}-${endSuffix}`;
    const payoutPct = creator.offeredPct ?? 10;

    setStarting(true);
    setActionError(null);
    try {
      await api.startDividendRound({
        creatorId: creator.id,
        quarter: q,
        year,
        periodStart,
        periodEnd,
        payoutPct: Math.max(0, Math.min(100, payoutPct)) | 0,
        declaredRevenueUsdc: String(amount),
      });
      setShowNewRound(false);
      setNewRoundForm({
        quarter: Math.floor(new Date().getMonth() / 3) + 1,
        year: new Date().getFullYear(),
        declaredRevenueUsdc: "",
      });
      mutateDividends?.();
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      console.error("Start round failed:", msg);
      setActionError(`Failed to start round: ${msg}`);
    } finally {
      setStarting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-white/10 rounded w-48" />
          <div className="h-32 bg-white/5 rounded-xl" />
          <div className="h-32 bg-white/5 rounded-xl" />
        </div>
      </div>
    );
  }

  const rounds = dividendData?.rounds || [];

  return (
    <>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="flex items-center gap-3 mb-8">
          <Link
            href={`/creators/${encodeURIComponent(params?.handle ?? "")}`}
            className="text-white/50 hover:text-white transition"
          >
            &larr; @{params.handle}
          </Link>
          <span className="text-white/20">/</span>
          <h1 className="text-2xl font-bold">Dividends</h1>
        </div>

        {actionError && (
          <div className="mb-4 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm flex items-start gap-2">
            <span className="shrink-0 mt-0.5">&#9888;</span>
            <div className="flex-1">
              <p>{actionError}</p>
              <button
                onClick={() => setActionError(null)}
                className="text-red-300 hover:text-white text-xs mt-1 underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {isCreator && (
          <section className="card mb-8">
            <h2 className="text-lg font-semibold mb-4">Creator: Manage dividend rounds</h2>
            <p className="text-white/60 text-sm mb-4">
              Start a round at least every quarter (or earlier to test). Prepare runs the holder snapshot and creates the on-chain distributor. Then fund it with USDC so holders can claim.
            </p>
            {!showNewRound ? (
              <button
                type="button"
                onClick={() => setShowNewRound(true)}
                className="btn-primary"
              >
                Start new dividend round
              </button>
            ) : (
              <form onSubmit={handleStartRound} className="space-y-4">
                {/* Quarter + Year */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm text-white/60 mb-1">Quarter</label>
                    <select
                      value={newRoundForm.quarter}
                      onChange={(e) =>
                        setNewRoundForm((f) => ({
                          ...f,
                          quarter: parseInt(e.target.value, 10),
                        }))
                      }
                      className="input w-full"
                    >
                      {[1, 2, 3, 4].map((q) => (
                        <option key={q} value={q}>
                          Q{q}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm text-white/60 mb-1">Year</label>
                    <input
                      type="number"
                      min={2020}
                      max={2030}
                      value={newRoundForm.year}
                      onChange={(e) =>
                        setNewRoundForm((f) => ({
                          ...f,
                          year: parseInt(e.target.value, 10) || f.year,
                        }))
                      }
                      className="input w-full"
                    />
                  </div>
                </div>

                {/* Auto-derived period (read-only) */}
                <div className="rounded-lg p-3" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
                  <p className="text-[10px] text-white/40 uppercase tracking-widest mb-1">Period</p>
                  <p className="text-sm text-white/80 font-mono">
                    {newRoundForm.year}-{QUARTER_DATES[newRoundForm.quarter]?.[0]} &nbsp;→&nbsp; {newRoundForm.year}-{QUARTER_DATES[newRoundForm.quarter]?.[1]}
                  </p>
                </div>

                {/* Declared revenue + payout preview */}
                <div>
                  <label className="block text-sm text-white/60 mb-1">
                    Declared revenue this period (USDC)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    placeholder="e.g. 1000"
                    value={newRoundForm.declaredRevenueUsdc}
                    onChange={(e) =>
                      setNewRoundForm((f) => ({
                        ...f,
                        declaredRevenueUsdc: e.target.value,
                      }))
                    }
                    className="input w-full"
                  />
                </div>

                {/* Payout % (read-only from offeredPct) + Total payout preview */}
                <div className="rounded-lg p-3 space-y-2" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-white/40 uppercase tracking-widest">Payout to shareholders</span>
                    <span className="text-sm font-bold text-neon-cyan">{creator?.offeredPct ?? 10}%</span>
                  </div>
                  {(() => {
                    const rev = parseFloat(newRoundForm.declaredRevenueUsdc) || 0;
                    const pct = creator?.offeredPct ?? 10;
                    const total = rev * pct / 100;
                    if (rev <= 0) return null;
                    return (
                      <div className="flex items-center justify-between border-t border-white/5 pt-2">
                        <span className="text-[10px] text-white/40 uppercase tracking-widest">Total payout</span>
                        <span className="text-sm font-bold text-white">${total.toFixed(2)} USDC</span>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex gap-2">
                  <button type="submit" disabled={starting} className="btn-primary">
                    {starting ? "Creating…" : "Create round"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewRound(false)}
                    className="btn-secondary"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        <section>
          <h2 className="text-lg font-semibold mb-4">
            {isCreator ? "Your rounds" : "Dividend rounds"}
          </h2>
          {rounds.length === 0 ? (
            <div className="card text-center py-12">
              <p className="text-white/50">
                No dividend rounds yet for this creator
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {rounds.map((round: any) => (
                <div key={round.id} className="card">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <h3 className="font-semibold text-lg">
                        Q{round.quarter} {round.year}
                      </h3>
                      <StatusBadge status={round.status} />
                    </div>
                    {round.claimEndAt && (
                      <span className="text-sm text-white/40">
                        {countdown(round.claimEndAt)} left to claim
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm mb-4">
                    <div>
                      <div className="text-white/40">Revenue</div>
                      <div className="font-medium">
                        {round.verifiedRevenueUsdc
                          ? formatUSDC(round.verifiedRevenueUsdc)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-white/40">Payout %</div>
                      <div className="font-medium">
                        {round.payoutPct != null ? `${round.payoutPct}%` : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-white/40">Total payout</div>
                      <div className="font-medium">
                        {round.totalPayoutUsdc
                          ? formatUSDC(round.totalPayoutUsdc)
                          : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-white/40">Period</div>
                      <div className="font-medium">
                        {round.periodStart && round.periodEnd
                          ? `${new Date(round.periodStart).toLocaleDateString()} – ${new Date(round.periodEnd).toLocaleDateString()}`
                          : "—"}
                      </div>
                    </div>
                  </div>

                  {isCreator && (
                    <div className="pt-4 border-t border-white/10 flex flex-wrap gap-2">
                      {round.status === "PENDING" && (
                        <button
                          onClick={() => handlePrepare(round.id)}
                          disabled={!!preparing}
                          className="btn-primary text-sm"
                        >
                          {preparing === round.id
                            ? "Preparing…"
                            : "Prepare (snapshot + create distributor)"}
                        </button>
                      )}
                      {round.status === "SNAPSHOT_DONE" && (
                        <button
                          onClick={() => handleFund(round)}
                          disabled={!!funding}
                          className="btn-primary text-sm"
                        >
                          {funding === round.id
                            ? "Funding…"
                            : "Fund with USDC"}
                        </button>
                      )}
                      {round.status === "FUNDED" && (
                        <span className="text-green-400 text-sm">
                          Funded — holders can claim
                        </span>
                      )}
                    </div>
                  )}

                  {publicKey && !isCreator && round.status === "FUNDED" && (
                    <div className="mt-4 pt-4 border-t border-white/10">
                      {!proofData[round.id] ? (
                        <button
                          onClick={() => loadProof(round.id)}
                          className="btn-secondary text-sm"
                        >
                          Check my allocation
                        </button>
                      ) : proofData[round.id].error ? (
                        <p className="text-white/40 text-sm">
                          {proofData[round.id].error}
                        </p>
                      ) : (
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div>
                            <span className="text-white/50 text-sm">
                              Your claim:{" "}
                            </span>
                            <span className="font-semibold">
                              {formatUSDC(proofData[round.id].amount)}
                            </span>
                          </div>
                          {proofData[round.id].claimed ? (
                            <span className="badge-green">Claimed</span>
                          ) : (
                            <button
                              disabled={claiming === round.id}
                              onClick={() => handleClaim(round)}
                              className="btn-primary text-sm"
                            >
                              {claiming === round.id
                                ? "Claiming…"
                                : "Claim USDC"}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {tradePortal}
    </>
  );
}
