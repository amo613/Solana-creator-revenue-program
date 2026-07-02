"use client";

import { useState } from "react";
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
  createCloseAccountInstruction,
  NATIVE_MINT,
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

type FilterTab = "all" | "claimable" | "claimed";

export default function DividendsPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading: creatorLoading } = useCreator(params?.handle ?? "");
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
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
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

      const ix = new TransactionInstruction({ keys, programId, data });

      // Default (creator-didn't-pay) rounds pay out in wSOL; normal rounds in USDC.
      const isSolRound = round.currency === "SOL";
      const payoutMint = isSolRound ? NATIVE_MINT : USDC_MINT;

      const toAccount = getAssociatedTokenAddressSync(payoutMint, publicKey, false, TOKEN_PROGRAM_ID);
      const preIxs: TransactionInstruction[] = [];
      const info = await connection.getAccountInfo(toAccount);
      if (!info) {
        preIxs.push(
          createAssociatedTokenAccountInstruction(publicKey, toAccount, publicKey, payoutMint, TOKEN_PROGRAM_ID)
        );
      }

      const postIxs: TransactionInstruction[] = [];
      // Unwrap: closing the wSOL ATA returns the claimed wrapped SOL as native SOL.
      if (isSolRound) {
        postIxs.push(createCloseAccountInstruction(toAccount, publicKey, publicKey));
      }

      const tx = new Transaction().add(...preIxs, ix, ...postIxs);
      const sig = await wallet.sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });

      await confirmTransaction(connection, sig);
      await api.registerClaim(roundId, sig);

      setProofData((prev) => ({ ...prev, [roundId]: { ...(prev[roundId] || {}), claimed: true } }));
      mutateDividends?.();
      const claimAmt = proofData[roundId]?.amount;
      triggerEffect(
        "dividend",
        isSolRound
          ? "🎉 Dividend claimed in SOL!"
          : claimAmt
            ? `🎉 ${formatUSDC(claimAmt)} USDC claimed!`
            : "🎉 Dividend claimed!",
        sig
      );
    } catch (err: any) {
      const msg = err?.message ?? String(err);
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
        mutateDividends?.();
        const round = (fresh?.rounds || []).find((r: any) => r.id === roundId);
        if (round?.status === "SNAPSHOT_DONE") { completed = true; break; }
      }
      if (!completed) setActionError("Snapshot is still processing. Please refresh the page in a moment.");
    } catch (err: any) {
      setActionError(`Prepare failed: ${err?.message ?? String(err)}`);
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
      const ix = new TransactionInstruction({ keys, programId, data });

      const creatorUsdcAta = getAssociatedTokenAddressSync(USDC_MINT, publicKey, false, TOKEN_PROGRAM_ID);
      const createAtaIxs: TransactionInstruction[] = [];
      const ataInfo = await connection.getAccountInfo(creatorUsdcAta);
      if (!ataInfo) {
        createAtaIxs.push(
          createAssociatedTokenAccountInstruction(publicKey, creatorUsdcAta, publicKey, USDC_MINT, TOKEN_PROGRAM_ID)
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
      setActionError(`Funding failed: ${err?.message ?? String(err)}`);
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
      setActionError(`Failed to start round: ${err?.message ?? String(err)}`);
    } finally {
      setStarting(false);
    }
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="animate-pulse space-y-4">
          <div className="h-5 rounded w-40" style={{ background: "var(--bg-3)" }} />
          <div className="h-24 rounded-xl" style={{ background: "var(--bg-2)" }} />
          <div className="h-40 rounded-xl" style={{ background: "var(--bg-2)" }} />
        </div>
      </div>
    );
  }

  const rounds = dividendData?.rounds || [];

  // Compute aggregate stats from round data
  const fundedRounds = rounds.filter((r: any) => r.status === "FUNDED" || r.status === "CLAIM_EXPIRED");
  const totalRevenue = fundedRounds.reduce((s: number, r: any) => s + (Number(r.verifiedRevenueUsdc) || 0), 0);
  const totalPaid = fundedRounds.reduce((s: number, r: any) => s + (Number(r.totalPayoutUsdc) || 0), 0);
  const avgPayoutPct = fundedRounds.length > 0
    ? fundedRounds.reduce((s: number, r: any) => s + (r.payoutPct ?? 0), 0) / fundedRounds.length
    : null;

  // Filter rounds for tab. DEFAULTED rounds are funded in wSOL and claimable like FUNDED ones.
  const isClaimableStatus = (s: string) => s === "FUNDED" || s === "DEFAULTED";
  // §5b: the claim window closes once claimEndAt passes (backend rejects late claims, dividends.ts:414).
  // The DB status is never flipped to CLAIM_EXPIRED, so we derive expiry from claimEndAt to keep the UI honest.
  const isExpired = (r: any) => !!r.claimEndAt && new Date(r.claimEndAt).getTime() <= Date.now();
  const filteredRounds = rounds.filter((r: any) => {
    if (filterTab === "claimable") return isClaimableStatus(r.status) && !isExpired(r) && !proofData[r.id]?.claimed;
    if (filterTab === "claimed") return r.status === "CLAIM_EXPIRED" || isExpired(r) || proofData[r.id]?.claimed === true;
    return true;
  });

  const FILTER_TABS: { id: FilterTab; label: string }[] = [
    { id: "all", label: "All" },
    { id: "claimable", label: "Claimable" },
    { id: "claimed", label: "Expired / Claimed" },
  ];

  return (
    <>
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">

        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-8 text-sm">
          <Link
            href={`/creators/${encodeURIComponent(params?.handle ?? "")}`}
            className="transition-colors"
            style={{ color: "var(--ink-2)" }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink-0)")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-2)")}
          >
            ← @{params.handle}
          </Link>
          <span style={{ color: "var(--ink-3)" }}>/</span>
          <span
            className="text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-full"
            style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)" }}
          >
            Dividends
          </span>
        </div>

        {/* Aggregate stats strip */}
        {fundedRounds.length > 0 && (
          <div
            className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-8 rounded-xl p-4"
            style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
          >
            {[
              { label: "Total Revenue", value: totalRevenue > 0 ? formatUSDC(totalRevenue) : "—" },
              { label: "Total Paid Out", value: totalPaid > 0 ? formatUSDC(totalPaid) : "—" },
              { label: "Avg Payout %", value: avgPayoutPct != null ? `${avgPayoutPct.toFixed(1)}%` : "—" },
            ].map(({ label, value }) => (
              <div key={label}>
                <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>{label}</div>
                <div className="text-base font-black font-mono text-white">{value}</div>
              </div>
            ))}
          </div>
        )}

        {/* Error banner */}
        {actionError && (
          <div
            className="mb-5 p-4 rounded-xl text-sm flex items-start gap-2"
            style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#f87171" }}
          >
            <span className="shrink-0 mt-0.5">⚠</span>
            <div className="flex-1">
              <p>{actionError}</p>
              <button onClick={() => setActionError(null)} className="text-xs mt-1 underline opacity-70 hover:opacity-100">
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Creator management section */}
        {isCreator && (
          <div
            className="rounded-xl p-5 mb-8"
            style={{ background: "var(--bg-1)", border: "1px solid rgba(210,255,58,0.12)" }}
          >
            <div className="flex items-center gap-2 mb-3">
              <span
                className="text-[9px] font-bold uppercase tracking-widest px-2 py-0.5 rounded"
                style={{ background: "rgba(210,255,58,0.08)", color: "var(--lime)", border: "1px solid rgba(210,255,58,0.15)" }}
              >
                Creator
              </span>
              <h2 className="text-sm font-bold text-white">Manage Dividend Rounds</h2>
            </div>
            <p className="text-xs mb-4" style={{ color: "var(--ink-2)" }}>
              Start a round, run the holder snapshot, then fund with USDC so holders can claim.
            </p>

            {!showNewRound ? (
              <button
                type="button"
                onClick={() => setShowNewRound(true)}
                className="px-4 py-2 rounded-lg text-sm font-bold transition-all"
                style={{ background: "var(--lime)", color: "#07080a" }}
              >
                Start new dividend round
              </button>
            ) : (
              <form onSubmit={handleStartRound} className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-2)" }}>Quarter</label>
                    <select
                      value={newRoundForm.quarter}
                      onChange={(e) => setNewRoundForm((f) => ({ ...f, quarter: parseInt(e.target.value, 10) }))}
                      className="w-full rounded-lg px-3 py-2.5 text-sm text-white outline-none"
                      style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)" }}
                    >
                      {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Q{q}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-2)" }}>Year</label>
                    <input
                      type="number" min={2020} max={2030}
                      value={newRoundForm.year}
                      onChange={(e) => setNewRoundForm((f) => ({ ...f, year: parseInt(e.target.value, 10) || f.year }))}
                      className="w-full rounded-lg px-3 py-2.5 text-sm text-white outline-none"
                      style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)" }}
                    />
                  </div>
                </div>

                <div className="rounded-lg p-3" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
                  <p className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>Period</p>
                  <p className="text-sm font-mono" style={{ color: "var(--ink-1)" }}>
                    {newRoundForm.year}-{QUARTER_DATES[newRoundForm.quarter]?.[0]} &nbsp;→&nbsp; {newRoundForm.year}-{QUARTER_DATES[newRoundForm.quarter]?.[1]}
                  </p>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "var(--ink-2)" }}>
                    Declared revenue this period (USDC)
                  </label>
                  <input
                    type="number" min={0} step="0.01" required placeholder="e.g. 1000"
                    value={newRoundForm.declaredRevenueUsdc}
                    onChange={(e) => setNewRoundForm((f) => ({ ...f, declaredRevenueUsdc: e.target.value }))}
                    className="w-full rounded-lg px-3 py-2.5 text-sm text-white outline-none"
                    style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)" }}
                  />
                </div>

                <div className="rounded-lg p-3 space-y-2" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Payout to shareholders</span>
                    <span className="text-sm font-bold" style={{ color: "var(--lime)" }}>{creator?.offeredPct ?? 10}%</span>
                  </div>
                  {(() => {
                    const rev = parseFloat(newRoundForm.declaredRevenueUsdc) || 0;
                    const pct = creator?.offeredPct ?? 10;
                    const total = rev * pct / 100;
                    if (rev <= 0) return null;
                    return (
                      <div className="flex items-center justify-between border-t pt-2" style={{ borderColor: "var(--line-1)" }}>
                        <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Total payout</span>
                        <span className="text-sm font-bold text-white">${total.toFixed(2)} USDC</span>
                      </div>
                    );
                  })()}
                </div>

                <div className="flex gap-2">
                  <button
                    type="submit" disabled={starting}
                    className="px-4 py-2 rounded-lg text-sm font-bold transition-all disabled:opacity-40"
                    style={{ background: "var(--lime)", color: "#07080a" }}
                  >
                    {starting ? "Creating…" : "Create round"}
                  </button>
                  <button
                    type="button" onClick={() => setShowNewRound(false)}
                    className="px-4 py-2 rounded-lg text-sm font-bold transition-all"
                    style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-1)" }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex items-center gap-1 mb-5 p-1 rounded-xl w-fit" style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)" }}>
          {FILTER_TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setFilterTab(t.id)}
              className="px-4 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all"
              style={filterTab === t.id
                ? { background: "var(--lime)", color: "#07080a" }
                : { color: "var(--ink-2)" }
              }
            >
              {t.label}
              {t.id === "claimable" && rounds.filter((r: any) => isClaimableStatus(r.status) && !isExpired(r) && !proofData[r.id]?.claimed).length > 0 && (
                <span
                  className="ml-1.5 px-1 py-0.5 rounded text-[8px]"
                  style={{ background: filterTab === t.id ? "rgba(7,8,10,0.3)" : "rgba(210,255,58,0.15)", color: filterTab === t.id ? "#07080a" : "var(--lime)" }}
                >
                  {rounds.filter((r: any) => isClaimableStatus(r.status) && !isExpired(r) && !proofData[r.id]?.claimed).length}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Rounds list */}
        {filteredRounds.length === 0 ? (
          <div
            className="rounded-xl text-center py-16"
            style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)" }}
          >
            <div
              className="w-12 h-12 rounded-full mx-auto mb-3 flex items-center justify-center"
              style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.12)" }}
            >
              <span className="material-symbols-outlined text-xl" style={{ color: "var(--lime)" }}>payments</span>
            </div>
            <p className="text-sm" style={{ color: "var(--ink-2)" }}>
              {filterTab === "all" ? "No dividend rounds yet" : `No ${filterTab} rounds`}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRounds.map((round: any) => (
              <div
                key={round.id}
                className="rounded-xl overflow-hidden"
                style={{ background: "var(--bg-1)", border: round.status === "FUNDED" ? "1px solid rgba(210,255,58,0.15)" : "1px solid var(--line-1)" }}
              >
                {/* Card header */}
                <div
                  className="flex items-center justify-between px-5 py-3.5 border-b"
                  style={{
                    borderColor: "var(--line-1)",
                    background: round.status === "FUNDED" ? "rgba(210,255,58,0.04)" : "transparent",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-white">Q{round.quarter} {round.year}</span>
                    <StatusBadge status={round.status} />
                  </div>
                  {round.claimEndAt && (
                    <span className="text-[10px] font-mono" style={{ color: "var(--ink-2)" }}>
                      {countdown(round.claimEndAt)} left to claim
                    </span>
                  )}
                </div>

                {/* Stats grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0" style={{ borderColor: "var(--line-1)" }}>
                  {[
                    { label: "Revenue", value: round.verifiedRevenueUsdc ? formatUSDC(round.verifiedRevenueUsdc) : "—" },
                    { label: "Payout %", value: round.payoutPct != null ? `${round.payoutPct}%` : "—" },
                    { label: "Total Payout", value: round.totalPayoutUsdc ? formatUSDC(round.totalPayoutUsdc) : "—" },
                    {
                      label: "Period",
                      value: round.periodStart && round.periodEnd
                        ? `${new Date(round.periodStart).toLocaleDateString("en", { month: "short", year: "2-digit" })} – ${new Date(round.periodEnd).toLocaleDateString("en", { month: "short", year: "2-digit" })}`
                        : "—",
                    },
                  ].map(({ label, value }) => (
                    <div key={label} className="px-4 py-3" style={{ borderColor: "var(--line-1)" }}>
                      <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "var(--ink-3)" }}>{label}</div>
                      <div className="text-sm font-mono font-semibold text-white">{value}</div>
                    </div>
                  ))}
                </div>

                {/* Creator actions */}
                {isCreator && (
                  <div className="px-5 py-3.5 border-t flex flex-wrap gap-2" style={{ borderColor: "var(--line-1)" }}>
                    {round.status === "PENDING" && (
                      <button
                        onClick={() => handlePrepare(round.id)}
                        disabled={!!preparing}
                        className="px-4 py-2 rounded-lg text-xs font-bold transition-all disabled:opacity-40"
                        style={{ background: "var(--lime)", color: "#07080a" }}
                      >
                        {preparing === round.id ? "Preparing…" : "Prepare (snapshot + distributor)"}
                      </button>
                    )}
                    {round.status === "SNAPSHOT_DONE" && (
                      <button
                        onClick={() => handleFund(round)}
                        disabled={!!funding}
                        className="px-4 py-2 rounded-lg text-xs font-bold transition-all disabled:opacity-40"
                        style={{ background: "var(--lime)", color: "#07080a" }}
                      >
                        {funding === round.id ? "Funding…" : "Fund with USDC"}
                      </button>
                    )}
                    {round.status === "FUNDED" && (
                      <span className="text-xs font-bold" style={{ color: "var(--up)" }}>✓ Funded — holders can claim</span>
                    )}
                    {round.status === "DEFAULTED" && (
                      <span className="text-xs font-bold" style={{ color: "#fbbf24" }}>⚠ Creator did not pay — dividend paid in SOL instead of USDC</span>
                    )}
                  </div>
                )}

                {/* Investor claim section */}
                {publicKey && !isCreator && isClaimableStatus(round.status) && (
                  <div className="px-5 py-3.5 border-t" style={{ borderColor: "var(--line-1)", background: "rgba(210,255,58,0.02)" }}>
                    {round.status === "DEFAULTED" && (
                      <p className="text-[11px] mb-2" style={{ color: "#fbbf24" }}>The creator didn&apos;t fund USDC this month — your dividend is paid in SOL instead of USDC.</p>
                    )}
                    {!proofData[round.id] ? (
                      <button
                        onClick={() => loadProof(round.id)}
                        className="px-4 py-2 rounded-lg text-xs font-bold transition-all"
                        style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-1)" }}
                      >
                        Check my allocation
                      </button>
                    ) : proofData[round.id].error ? (
                      <p className="text-xs" style={{ color: "var(--ink-2)" }}>{proofData[round.id].error}</p>
                    ) : (
                      <div className="flex items-center justify-between flex-wrap gap-3">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-widest mr-2" style={{ color: "var(--ink-3)" }}>Your claim</span>
                          <span className="text-base font-black font-mono" style={{ color: "var(--lime)" }}>
                            {round.currency === "SOL"
                              ? `${(Number(proofData[round.id].amount) / 1e9).toFixed(4)} SOL`
                              : formatUSDC(proofData[round.id].amount)}
                          </span>
                        </div>
                        {proofData[round.id].claimed ? (
                          <span
                            className="text-[10px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-lg"
                            style={{ background: "rgba(61,220,151,0.1)", border: "1px solid rgba(61,220,151,0.25)", color: "var(--up)" }}
                          >
                            ✓ Claimed
                          </span>
                        ) : (
                          <button
                            disabled={claiming === round.id || isExpired(round)}
                            onClick={() => handleClaim(round)}
                            className="px-4 py-2 rounded-lg text-xs font-bold transition-all disabled:opacity-40"
                            style={{ background: "var(--lime)", color: "#07080a" }}
                          >
                            {isExpired(round) ? "Claim window closed" : claiming === round.id ? "Claiming…" : round.currency === "SOL" ? "Claim SOL" : "Claim USDC"}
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
      </div>
      {tradePortal}
    </>
  );
}
