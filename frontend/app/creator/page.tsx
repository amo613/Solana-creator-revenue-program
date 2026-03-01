"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth, useCreatorMe } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import * as api from "@/lib/api";

export default function CreatorDashboardPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const { data: creator, loading: creatorLoading, error: creatorError, refetch } = useCreatorMe();
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleCreateToken = async () => {
    if (!creator) return;
    setActionLoading("create-token");
    setActionError(null);
    try {
      const symbol = (creator.handle ?? "").slice(0, 10).toUpperCase() || "CREATOR";
      await api.createTokenForCreator(creator.id, creator.handle ?? "", symbol);
      await refetch();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Create token failed");
    } finally {
      setActionLoading(null);
    }
  };

  const handleSetPrice = async () => {
    if (!creator) return;
    setActionLoading("set-price");
    setActionError(null);
    try {
      await api.calculateAndSetPrice(creator.id);
      await refetch();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Set price failed");
    } finally {
      setActionLoading(null);
    }
  };

  const handleLaunchIpo = async () => {
    if (!creator) return;
    setActionLoading("launch-ipo");
    setActionError(null);
    try {
      await api.launchIpo(creator.id);
      await refetch();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Launch IPO failed");
    } finally {
      setActionLoading(null);
    }
  };

  if (!connected) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">Connect your wallet to view your creator dashboard.</p>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">Sign a message to authenticate</p>
          <button onClick={login} disabled={authLoading} className="btn-primary">
            {authLoading ? "Signing..." : "Sign & Authenticate"}
          </button>
        </div>
      </div>
    );
  }

  if (creatorLoading) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <p className="text-white/50">Loading…</p>
        </div>
      </div>
    );
  }

  if (creatorError || !creator) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">Du bist noch kein Creator.</p>
          <Link href="/creator-onboarding/step-1" className="btn-primary">
            List yourself
          </Link>
        </div>
      </div>
    );
  }

  const showCreateToken =
    creator.status === "REVENUE_VERIFIED" && !creator.tokenMint;
  const showSetPrice =
    !!creator.tokenMint && creator.status !== "VERIFIED_READY_FOR_IPO" && creator.status !== "IPO_ACTIVE" && creator.status !== "LISTED";
  const showLaunchIpo = creator.status === "VERIFIED_READY_FOR_IPO";

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <h1 className="text-2xl font-bold mb-2">Creator Dashboard</h1>
      <p className="text-white/50 mb-6">Verifizierung & IPO</p>

      <div className="card space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-white/50 text-sm">Status</p>
            <StatusBadge status={creator.status} />
          </div>
          <div className="text-right text-sm text-white/50">
            @{creator.handle}
          </div>
        </div>

        {actionError && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-sm text-red-400">
            {actionError}
          </div>
        )}

        <div className="space-y-3">
          {showCreateToken && (
            <div>
              <button
                onClick={handleCreateToken}
                disabled={actionLoading !== null}
                className="btn-primary w-full"
              >
                {actionLoading === "create-token" ? "Creating…" : "Create Token"}
              </button>
            </div>
          )}
          {showSetPrice && (
            <div>
              <button
                onClick={handleSetPrice}
                disabled={actionLoading !== null}
                className="btn-primary w-full"
              >
                {actionLoading === "set-price" ? "Setting…" : "Set IPO Price"}
              </button>
            </div>
          )}
          {showLaunchIpo && (
            <div>
              <button
                onClick={handleLaunchIpo}
                disabled={actionLoading !== null}
                className="btn-primary w-full"
              >
                {actionLoading === "launch-ipo" ? "Launching…" : "Launch IPO"}
              </button>
            </div>
          )}
          {!showCreateToken && !showSetPrice && !showLaunchIpo && (
            <p className="text-white/40 text-sm">
              All steps complete or not applicable for your current status.
            </p>
          )}
        </div>

        <div className="pt-4 border-t border-white/10">
          <Link
            href={`/creators/${encodeURIComponent(creator.handle ?? "")}`}
            className="text-primary-400 hover:underline text-sm"
          >
            Öffentliche Profilseite
          </Link>
        </div>
      </div>
    </div>
  );
}
