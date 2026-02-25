"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useCreator, useDividends } from "@/lib/hooks";
import { formatUSDC, countdown } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";
import * as api from "@/lib/api";

export default function DividendsPage({
  params,
}: {
  params: { handle: string };
}) {
  const { data: creator, loading: creatorLoading } = useCreator(params?.handle ?? "");
  const { data: dividendData, loading: divLoading } = useDividends(
    creator?.id ?? null
  );
  const { publicKey } = useWallet();
  const [claiming, setClaiming] = useState<string | null>(null);
  const [proofData, setProofData] = useState<Record<string, any>>({});

  const loading = creatorLoading || divLoading;

  async function loadProof(roundId: string) {
    if (!publicKey) return;
    try {
      const proof = await api.getMerkleProof(roundId, publicKey.toBase58());
      setProofData((prev) => ({ ...prev, [roundId]: proof }));
    } catch (err: any) {
      console.error("Failed to load Merkle proof:", err?.message ?? err);
      setProofData((prev) => ({
        ...prev,
        [roundId]: { error: "Failed to load claim proof. Please try again." },
      }));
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
                    {countdown(round.claimEndAt)} left
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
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
                    {round.payoutPct ? `${round.payoutPct}%` : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-white/40">Total Payout</div>
                  <div className="font-medium">
                    {round.totalPayoutUsdc
                      ? formatUSDC(round.totalPayoutUsdc)
                      : "—"}
                  </div>
                </div>
                <div>
                  <div className="text-white/40">Period</div>
                  <div className="font-medium">
                    {new Date(round.periodStart).toLocaleDateString()} –{" "}
                    {new Date(round.periodEnd).toLocaleDateString()}
                  </div>
                </div>
              </div>

              {publicKey && round.status === "FUNDED" && (
                <div className="mt-4 pt-4 border-t border-white/10">
                  {!proofData[round.id] ? (
                    <button
                      onClick={() => loadProof(round.id)}
                      className="btn-secondary text-sm"
                    >
                      Check My Allocation
                    </button>
                  ) : proofData[round.id].error ? (
                    <p className="text-white/40 text-sm">
                      {proofData[round.id].error}
                    </p>
                  ) : (
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-white/50 text-sm">
                          Your claim:
                        </span>{" "}
                        <span className="font-semibold">
                          {formatUSDC(proofData[round.id].amount)}
                        </span>
                      </div>
                      {proofData[round.id].claimed ? (
                        <span className="badge-green">Claimed</span>
                      ) : (
                        <button
                          disabled={claiming === round.id}
                          className="btn-primary text-sm"
                        >
                          {claiming === round.id
                            ? "Claiming..."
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
    </div>
  );
}
