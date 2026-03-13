"use client";

import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import { fetchAPI, type Creator } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";

interface PendingMilestone {
  id: string;
  title: string;
  metricType: string;
  targetValue: string;
  deadline: string;
  windowEndsAt: string;
  canComplete: boolean;
  totalVotes: number;
  creator: { handle: string; displayName: string };
}

export default function AdminPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [adminDenied, setAdminDenied] = useState(false);
  const [pendingMilestones, setPendingMilestones] = useState<PendingMilestone[]>([]);
  const [milestoneLoading, setMilestoneLoading] = useState<string | null>(null);

  const loadCreators = useCallback(async () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setAdminDenied(false);
    try {
      const [creatorsData, milestonesData] = await Promise.all([
        fetchAPI<{ creators: Creator[] }>("/api/admin/creators?page=1&limit=100"),
        fetchAPI<{ milestones: PendingMilestone[] }>("/api/admin/milestones/pending").catch(() => ({ milestones: [] })),
      ]);
      setCreators(creatorsData.creators);
      setPendingMilestones(milestonesData.milestones);
    } catch (err: any) {
      if (err.message?.includes("403") || err.message?.toLowerCase().includes("admin")) {
        setAdminDenied(true);
        setCreators([]);
      } else {
        console.error("Failed to load admin creators:", err instanceof Error ? err.message : err);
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
      await fetchAPI(`/api/admin/creators/${id}/verify`, {
        method: "POST",
        body: JSON.stringify({ verifiedRevenueCents: 500000, notes: "Manual verification" }),
      });
      setMessage({ text: "Creator verified", type: "success" });
      loadCreators();
    } catch (err: unknown) {
      console.error("Admin verifyCreator failed:", err instanceof Error ? err.message : err);
      setMessage({ text: "Failed to verify creator. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function createToken(id: string, handle: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await fetchAPI(`/api/admin/creators/${id}/create-token`, {
        method: "POST",
        body: JSON.stringify({ handle, symbol: handle.slice(0, 10).toUpperCase() }),
      });
      setMessage({ text: "Token created", type: "success" });
      loadCreators();
    } catch (err: unknown) {
      console.error("Admin createToken failed:", err instanceof Error ? err.message : err);
      setMessage({ text: "Failed to create token. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function setPrice(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      const res = await fetchAPI<{ valuation?: { ipoPricePerShareLamports?: number; totalValuationUsd?: number } }>(
        `/api/admin/creators/${id}/set-price`,
        { method: "POST", body: JSON.stringify({}) }
      );
      setMessage({
        text: `Price set: ${res.valuation?.ipoPricePerShareLamports} lamports/share. Valuation: $${Math.floor(res.valuation?.totalValuationUsd || 0)}`,
        type: "success",
      });
      loadCreators();
    } catch (err: unknown) {
      console.error("Admin setPrice failed:", err instanceof Error ? err.message : err);
      setMessage({ text: "Failed to set IPO price. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  async function launchIpo(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await fetchAPI(`/api/admin/creators/${id}/launch-ipo`, {
        method: "POST",
        body: JSON.stringify({ durationSeconds: 2 * 60 }),
      });
      setMessage({ text: "IPO launched!", type: "success" });
      loadCreators();
    } catch (err: unknown) {
      console.error("Admin launchIpo failed:", err instanceof Error ? err.message : err);
      setMessage({ text: "Failed to launch IPO. Check logs for details.", type: "error" });
    } finally {
      setActionLoading(null);
    }
  }

  if (!connected) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="glass-panel rounded-2xl text-center py-20 border border-white/5">
          <p className="text-white/40">Connect your admin wallet to continue</p>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="glass-panel rounded-2xl text-center py-20 border border-white/5">
          <p className="text-white/40 mb-6">Authenticate with your wallet</p>
          <button onClick={login} disabled={authLoading} className="btn-primary">
            {authLoading ? "Signing…" : "Sign & Authenticate"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">

      {/* Header */}
      <div className="rounded-2xl p-6 relative overflow-hidden" style={{ background: "rgba(8,8,22,0.95)", border: "1px solid rgba(139,92,246,0.2)" }}>
        <div className="absolute -top-20 -right-20 w-56 h-56 rounded-full opacity-20 blur-3xl pointer-events-none" style={{ background: "radial-gradient(circle, #8B5CF6, transparent)" }} />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(139,92,246,0.7)" }}>Platform</div>
            <h1 className="text-2xl font-black text-white">Admin Panel</h1>
            <p className="text-white/35 text-sm mt-0.5">Manage creators, verify revenue, launch IPOs</p>
          </div>
          <button
            onClick={loadCreators}
            className="text-[11px] font-bold px-4 py-2 rounded-xl transition-all"
            style={{ background: "rgba(139,92,246,0.1)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Message */}
      {message && (
        <div
          className="rounded-xl px-5 py-3.5 text-sm font-medium"
          style={message.type === "success"
            ? { background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.25)", color: "#00ff88" }
            : { background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "#f87171" }
          }
        >
          {message.text}
        </div>
      )}

      {/* Milestone Verification */}
      {(
        <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(251,191,36,0.2)" }}>
          <div className="flex items-center gap-2 px-6 py-4 border-b border-white/[0.06]">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fbbf24", boxShadow: "0 0 8px #fbbf24", display: "inline-block" }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Milestone Verification</span>
            <span className="ml-auto text-[10px] text-amber-400/60 font-mono">{pendingMilestones.length} pending</span>
          </div>
          <div className="divide-y divide-white/[0.04]">
            {pendingMilestones.length === 0 && (
              <div className="px-6 py-5 text-[12px] text-white/25 text-center">No accepted milestones yet</div>
            )}
            {pendingMilestones.map((m) => {
              const deadline = new Date(m.deadline);
              const isPast = Date.now() >= deadline.getTime();
              return (
                <div key={m.id} className="flex flex-col sm:flex-row sm:items-center gap-4 px-6 py-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-sm font-bold text-white/90">{m.title}</span>
                      <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                        style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }}>ACCEPTED</span>
                    </div>
                    <div className="text-[11px] text-white/35">
                      @{m.creator.handle} · {m.metricType.toLowerCase().replace(/_/g, " ")} → {Number(m.targetValue).toLocaleString()}
                      {" · "}
                      {isPast
                        ? <span className="text-amber-400/60">Deadline passed — {deadline.toLocaleString()}</span>
                        : <span className="text-white/30">Deadline — {deadline.toLocaleString()}</span>
                      }
                      {" · "}{m.totalVotes} votes
                    </div>
                  </div>
                  {Date.now() > new Date(m.windowEndsAt).getTime() ? (
                    <span
                      className="text-[11px] font-bold px-4 py-2 rounded-xl flex-shrink-0"
                      style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#f87171" }}
                    >
                      Window Expired
                    </span>
                  ) : (
                    <button
                      disabled={milestoneLoading === m.id}
                      onClick={async () => {
                        setMilestoneLoading(m.id);
                        try {
                          const res = await fetchAPI<{ success: boolean; vestingTx?: string | null; vestingError?: string | null }>(
                            `/api/admin/milestones/${m.id}/complete`, { method: "POST", body: JSON.stringify({}) }
                          );
                          if (res.vestingError) {
                            setMessage({ text: `Milestone COMPLETED ✓ — Vesting release failed: ${res.vestingError}`, type: "error" });
                          } else {
                            setMessage({ text: `Milestone "${m.title}" COMPLETED — vesting tranche released ✓`, type: "success" });
                          }
                          loadCreators();
                        } catch (e: any) {
                          setMessage({ text: e?.message || "Failed to complete milestone", type: "error" });
                        } finally {
                          setMilestoneLoading(null);
                        }
                      }}
                      className="text-[11px] font-bold px-4 py-2 rounded-xl transition-all disabled:opacity-40 flex-shrink-0"
                      style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }}
                    >
                      {milestoneLoading === m.id ? "Completing…" : "Mark Completed"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Creators list */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.15)" }}>
        {/* Header */}
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block", flexShrink: 0 }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Creators</span>
          {!loading && !adminDenied && (
            <span className="ml-auto text-[10px] text-violet-400/50 font-mono">{creators.length} registered</span>
          )}
        </div>

        {loading ? (
          <div className="divide-y divide-white/[0.04]">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-5 py-4">
                <div className="w-10 h-10 rounded-full bg-white/5 animate-pulse flex-shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 bg-white/5 rounded animate-pulse w-36" />
                  <div className="h-2.5 bg-white/5 rounded animate-pulse w-24" />
                </div>
                <div className="h-3 bg-white/5 rounded animate-pulse w-20" />
              </div>
            ))}
          </div>
        ) : adminDenied ? (
          <div className="px-5 py-12 text-center">
            <p className="text-amber-400 font-medium mb-1">Admin access required</p>
            <p className="text-white/35 text-sm">Connect with the platform admin wallet.</p>
          </div>
        ) : creators.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-white/30 text-sm">No creators registered yet</p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {creators.map((creator) => (
              <div key={creator.id} className="flex flex-col lg:flex-row lg:items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors">
                {/* Info */}
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black shrink-0"
                    style={{ background: "linear-gradient(135deg, #8B5CF6, #00f2ff)" }}>
                    {creator.avatarUrl ? (
                      <img
                        src={creator.avatarUrl}
                        alt={creator.displayName}
                        className="w-full h-full rounded-full object-cover"
                      />
                    ) : (
                      (creator.handle ?? "")[0]?.toUpperCase() || "?"
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-0.5">
                      <span className="font-bold text-sm text-white">{creator.displayName}</span>
                      <span className="text-white/30 text-[11px] font-mono">@{creator.handle}</span>
                      <StatusBadge status={creator.status} />
                    </div>
                    <div className="text-[10px] text-white/20 font-mono truncate">{creator.walletAddress}</div>
                  </div>
                </div>

                {/* Stats */}
                <div className="flex items-center gap-5 lg:gap-6 text-center flex-shrink-0">
                  {[
                    { label: "Float", value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—" },
                    { label: "Revenue", value: creator.declaredMonthlyRevenueCents ? `$${(Number(creator.declaredMonthlyRevenueCents) / 100).toLocaleString()}` : "—" },
                    { label: "Token", value: creator.tokenMint ? "✓" : "—", link: creator.tokenMint ? solscanTokenUrl(creator.tokenMint!) : null },
                  ].map(({ label, value, link }) => (
                    <div key={label} className="text-center">
                      <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-0.5">{label}</div>
                      {link ? (
                        <a href={link} target="_blank" rel="noopener noreferrer" className="text-sm font-bold" style={{ color: "#00f2ff" }}>{value}</a>
                      ) : (
                        <div className="text-sm font-bold text-white/60">{value}</div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Actions */}
                <div className="flex gap-2 shrink-0 flex-wrap">
                  {creator.status === "PENDING_VERIFICATION" && (
                    <button onClick={() => verifyCreator(creator.id)} disabled={actionLoading === creator.id}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                      style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }}>
                      {actionLoading === creator.id ? "…" : "Verify"}
                    </button>
                  )}
                  {creator.status === "REVENUE_VERIFIED" && !creator.tokenMint && (
                    <button onClick={() => createToken(creator.id, creator.handle)} disabled={actionLoading === creator.id}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                      style={{ background: "rgba(139,92,246,0.1)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}>
                      {actionLoading === creator.id ? "…" : "Create Token"}
                    </button>
                  )}
                  {creator.status === "REVENUE_VERIFIED" && creator.tokenMint && (
                    <button onClick={() => setPrice(creator.id)} disabled={actionLoading === creator.id}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                      style={{ background: "rgba(0,242,255,0.1)", border: "1px solid rgba(0,242,255,0.3)", color: "#00f2ff" }}>
                      {actionLoading === creator.id ? "…" : "Set Price"}
                    </button>
                  )}
                  {creator.status === "VERIFIED_READY_FOR_IPO" && (
                    <button onClick={() => launchIpo(creator.id)} disabled={actionLoading === creator.id}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all disabled:opacity-40"
                      style={{ background: "linear-gradient(135deg, #00ff88, #00c853)", color: "#000" }}>
                      {actionLoading === creator.id ? "…" : "Launch IPO"}
                    </button>
                  )}
                  {creator.status === "IPO_ACTIVE" && (
                    <div className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: "#00ff88" }}>
                      <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: "#00ff88" }} />
                      IPO Live
                    </div>
                  )}
                  {creator.status === "LISTED" && (
                    <div className="text-[11px] font-bold" style={{ color: "#8B5CF6" }}>Trading Live</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Workflow guide */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(255,255,255,0.05)" }}>
        <div className="px-6 py-4 border-b border-white/[0.06]">
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/30">Admin Workflow</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.05]">
          {[
            { step: "1", label: "Pending", desc: "Creator registered. Review revenue proof and click Verify.", color: "#fbbf24" },
            { step: "2", label: "Set Price", desc: "Create token on-chain, then set IPO price from valuation.", color: "#00f2ff" },
            { step: "3", label: "Launch IPO", desc: "Start the presale. Investors buy at fixed price.", color: "#00ff88" },
            { step: "4", label: "Listed", desc: "IPO ended, Raydium pool live, free trading begins.", color: "#8B5CF6" },
          ].map(({ step, label, desc, color }) => (
            <div key={step} className="px-5 py-4">
              <div className="text-[9px] font-black uppercase tracking-wider mb-1" style={{ color: `${color}70` }}>Step {step}</div>
              <div className="text-sm font-bold text-white mb-1">{label}</div>
              <p className="text-[11px] text-white/35 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
