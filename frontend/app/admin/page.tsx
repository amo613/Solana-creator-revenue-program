"use client";

import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/lib/hooks";
import { formatNumber } from "@/lib/format";
import StatusBadge from "@/components/StatusBadge";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/csrf_token=([^;]+)/);
  return match ? match[1].trim() : null;
}

async function adminFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (["POST", "PUT", "DELETE", "PATCH"].includes(method)) {
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    headers,
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Error ${res.status}`);
  }
  return res.json();
}

interface Creator {
  id: string;
  handle: string;
  displayName: string;
  walletAddress: string;
  status: string;
  offeredPct: number | null;
  declaredMonthlyRevenueCents: string | null;
  tokenMint: string | null;
  valuationUsd: string | null;
  ipoPricePerShareLamports: string | null;
  createdAt: string;
}

export default function AdminPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const [adminDenied, setAdminDenied] = useState(false);

  const loadCreators = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setAdminDenied(false);
    try {
      const data = await adminFetch<{ creators: Creator[] }>(
        "/api/admin/creators?page=1&limit=100"
      );
      setCreators(data.creators);
    } catch (err: any) {
      if (err.message?.includes("403") || err.message?.toLowerCase().includes("admin")) {
        setAdminDenied(true);
        setCreators([]);
      } else {
        console.error("Failed to load admin creators:", err?.message ?? err);
      }
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    loadCreators();
  }, [loadCreators]);

  async function verifyCreator(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await adminFetch(`/api/admin/creators/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({ verifiedRevenueCents: 500000, notes: "Manual verification" }),
      });
      setMessage({ text: "Creator verified", type: "success" });
      loadCreators();
    } catch (err: any) {
      console.error("Admin verifyCreator failed:", err?.message ?? err);
      setMessage({ text: "Failed to verify creator. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function createToken(id: string, handle: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await adminFetch(`/api/admin/creators/${id}/create-token`, {
        method: "POST",
        body: JSON.stringify({ handle, symbol: handle.slice(0, 10).toUpperCase() }),
      });
      setMessage({ text: "Token created", type: "success" });
      loadCreators();
    } catch (err: any) {
      console.error("Admin createToken failed:", err?.message ?? err);
      setMessage({ text: "Failed to create token. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function setPrice(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      const res = await adminFetch<any>(`/api/admin/creators/${id}/set-price`, {
        method: "POST",
        body: JSON.stringify({}), // send empty JSON body to satisfy Fastify parser
      });
      setMessage({
        text: `Price set: ${res.valuation?.ipoPricePerShareLamports} lamports/share. Valuation: $${Math.floor(res.valuation?.totalValuationUsd || 0)}`,
        type: "success",
      });
      loadCreators();
    } catch (err: any) {
      console.error("Admin setPrice failed:", err?.message ?? err);
      setMessage({ text: "Failed to set IPO price. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function launchIpo(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await adminFetch(`/api/admin/creators/${id}/launch-ipo`, {
        method: "POST",
        body: JSON.stringify({ durationSeconds: 7 * 24 * 60 * 60 }),
      });
      setMessage({ text: "IPO launched!", type: "success" });
      loadCreators();
    } catch (err: any) {
      console.error("Admin launchIpo failed:", err?.message ?? err);
      setMessage({ text: "Failed to launch IPO. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  if (!connected) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10">
        <h1 className="text-3xl font-bold mb-4">Admin Dashboard</h1>
        <div className="card text-center py-12">
          <p className="text-white/50">Connect your admin wallet to continue</p>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-10">
        <h1 className="text-3xl font-bold mb-4">Admin Dashboard</h1>
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">Authenticate with your wallet</p>
          <button onClick={login} disabled={authLoading} className="btn-primary">
            {authLoading ? "Signing..." : "Sign & Authenticate"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-10">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold">Admin Dashboard</h1>
          <p className="text-white/50 mt-1">Manage creators, verify revenue, launch IPOs</p>
        </div>
        <button onClick={loadCreators} className="btn-secondary text-sm">
          Refresh
        </button>
      </div>

      {message && (
        <div
          className={`mb-6 p-4 rounded-lg text-sm ${
            message.type === "success"
              ? "bg-green-500/10 border border-green-500/20 text-green-400"
              : "bg-red-500/10 border border-red-500/20 text-red-400"
          }`}
        >
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="card animate-pulse h-24" />
          ))}
        </div>
      ) : adminDenied ? (
        <div className="card text-center py-12 border-amber-500/30">
          <p className="text-amber-400 font-medium">Admin access required</p>
          <p className="text-white/50 text-sm mt-1">
            Connect with the platform admin wallet to view and manage creators.
          </p>
        </div>
      ) : creators.length === 0 ? (
        <div className="card text-center py-12">
          <p className="text-white/50">No creators registered yet</p>
        </div>
      ) : (
        <div className="space-y-4">
          {creators.map((creator) => (
            <div key={creator.id} className="card">
              <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                {/* Info */}
                <div className="flex items-center gap-4 flex-1">
                  <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-lg font-bold shrink-0">
                    {(creator.handle ?? "")[0]?.toUpperCase() || "?"}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold">{creator.displayName}</h3>
                      <span className="text-white/40 text-sm">@{creator.handle}</span>
                      <StatusBadge status={creator.status} />
                    </div>
                    <div className="text-xs text-white/30 font-mono truncate">
                      {creator.walletAddress}
                    </div>
                  </div>
                </div>

                {/* Stats */}
                <div className="grid grid-cols-3 gap-4 text-center text-sm lg:w-72">
                  <div>
                    <div className="text-white/40 text-xs">Offered</div>
                    <div className="font-medium">{creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}</div>
                  </div>
                  <div>
                    <div className="text-white/40 text-xs">Revenue</div>
                    <div className="font-medium">
                      {creator.declaredMonthlyRevenueCents
                        ? `$${(Number(creator.declaredMonthlyRevenueCents) / 100).toLocaleString()}`
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-white/40 text-xs">Token</div>
                    <div className="font-medium">
                      {creator.tokenMint ? (
                        <a
                          href={`https://solscan.io/token/${creator.tokenMint}?cluster=devnet`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary-400 hover:underline"
                        >
                          View
                        </a>
                      ) : (
                        "—"
                      )}
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-2 shrink-0 flex-wrap">
                  {creator.status === "PENDING_VERIFICATION" && (
                    <button
                      onClick={() => verifyCreator(creator.id)}
                      disabled={actionLoading === creator.id}
                      className="btn-primary text-sm"
                    >
                      {actionLoading === creator.id ? "..." : "Verify"}
                    </button>
                  )}
                  {creator.status === "REVENUE_VERIFIED" && !creator.tokenMint && (
                    <button
                      onClick={() => createToken(creator.id, creator.handle)}
                      disabled={actionLoading === creator.id}
                      className="btn-secondary text-sm"
                    >
                      {actionLoading === creator.id ? "..." : "Create Token"}
                    </button>
                  )}
                  {creator.status === "REVENUE_VERIFIED" && creator.tokenMint && (
                    <button
                      onClick={() => setPrice(creator.id)}
                      disabled={actionLoading === creator.id}
                      className="btn-primary text-sm"
                    >
                      {actionLoading === creator.id ? "..." : "Set Price"}
                    </button>
                  )}
                  {creator.status === "VERIFIED_READY_FOR_IPO" && (
                    <button
                      onClick={() => launchIpo(creator.id)}
                      disabled={actionLoading === creator.id}
                      className="btn-primary text-sm"
                    >
                      {actionLoading === creator.id ? "..." : "Launch IPO"}
                    </button>
                  )}
                  {creator.status === "IPO_ACTIVE" && (
                    <span className="text-green-400 text-sm flex items-center gap-1">
                      <span className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                      IPO Running
                    </span>
                  )}
                  {creator.status === "LISTED" && (
                    <span className="text-purple-400 text-sm">Trading Live</span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Workflow explanation */}
      <div className="card mt-8 bg-white/[0.02]">
        <h3 className="font-semibold mb-3">Admin Workflow</h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-sm">
          <div className="space-y-1">
            <div className="badge-yellow">1. Pending</div>
            <p className="text-white/40">Creator registered. Review revenue proof and click Verify.</p>
          </div>
          <div className="space-y-1">
            <div className="badge-blue">2. Set Price</div>
            <p className="text-white/40">Create token on-chain, then set IPO price based on valuation.</p>
          </div>
          <div className="space-y-1">
            <div className="badge-green">3. Launch IPO</div>
            <p className="text-white/40">Start the presale. Investors can buy at fixed price.</p>
          </div>
          <div className="space-y-1">
            <div className="badge-purple">4. Listed</div>
            <p className="text-white/40">IPO ended, Raydium pool created, free trading begins.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
