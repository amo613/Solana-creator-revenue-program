"use client";

import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import Image from "next/image";
import { useAuth } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import { fetchAPI, adminSetReferralPct, adminListReferrers, type Creator, type AdminReferrerRow } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";
import AdminDisputes from "@/components/marketplace/AdminDisputes";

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
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCreators, setTotalCreators] = useState(0);
  // Referral partners
  const [referrers, setReferrers] = useState<AdminReferrerRow[]>([]);
  const [refWallet, setRefWallet] = useState("");
  const [refPct, setRefPct] = useState("2.5");
  const [refLabel, setRefLabel] = useState("");
  const [refSaving, setRefSaving] = useState(false);

  const loadCreators = useCallback(async (p: number) => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setAdminDenied(false);
    setLoading(true);
    try {
      const [creatorsData, milestonesData] = await Promise.all([
        fetchAPI<{ creators: Creator[]; total: number; pages: number }>(`/api/admin/creators?page=${p}&limit=100`),
        fetchAPI<{ milestones: PendingMilestone[] }>("/api/admin/milestones/pending").catch(() => ({ milestones: [] })),
      ]);
      setCreators(creatorsData.creators);
      setTotalPages(creatorsData.pages ?? 1);
      setTotalCreators(creatorsData.total ?? creatorsData.creators.length);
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
    loadCreators(page);
  }, [authenticated, page]);

  const loadReferrers = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await adminListReferrers();
      setReferrers(res.referrers);
    } catch { /* non-fatal */ }
  }, [authenticated]);

  useEffect(() => {
    loadReferrers();
  }, [loadReferrers]);

  async function setPartner() {
    const pctNum = parseFloat(refPct);
    if (!refWallet.trim() || isNaN(pctNum) || pctNum < 0 || pctNum > 2.5) {
      setMessage({ text: "Enter a valid wallet and a percent between 0 and 2.5", type: "error" });
      return;
    }
    setRefSaving(true);
    try {
      const bps = Math.round(pctNum * 100);
      const res = await adminSetReferralPct(refWallet.trim(), bps, refLabel.trim() || undefined);
      setMessage({ text: `Partner rate set: ${refWallet.slice(0, 6)}… → ${res.pctBps / 100}% (code ${res.code})`, type: "success" });
      setRefWallet("");
      setRefLabel("");
      loadReferrers();
    } catch (e: any) {
      setMessage({ text: e?.message ?? "Failed to set partner rate", type: "error" });
    } finally {
      setRefSaving(false);
    }
  }

  async function verifyCreator(id: string) {
    setActionLoading(id);
    setMessage(null);
    try {
      await fetchAPI(`/api/admin/creators/${id}/verify`, {
        method: "POST",
      });
      setMessage({ text: "Creator verified", type: "success" });
      loadCreators(page);
    } catch (err: unknown) {
      console.error("Admin verifyCreator failed:", err instanceof Error ? err.message : err);
      setMessage({ text: "Failed to verify creator. Check logs for details.", type: "error" });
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
            onClick={() => loadCreators(page)}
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

      {/* Referral Partners */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(139,92,246,0.2)" }}>
        <div className="flex items-center gap-2 px-6 py-4 border-b border-white/[0.06]">
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6", display: "inline-block" }} />
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Referral Partners</span>
          <span className="ml-auto text-[10px] text-white/30 font-mono">{referrers.filter((r) => r.isPartner).length} partners</span>
        </div>
        <div className="px-6 py-5 space-y-4">
          <p className="text-[11px] text-white/35">
            Set a custom referral rate (max 2.5% = the platform&apos;s full IPO cut) for a wallet. Applies to future IPOs of creators this wallet refers — does not change already-earned referrals.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={refWallet}
              onChange={(e) => setRefWallet(e.target.value)}
              placeholder="Wallet address"
              className="flex-1 bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white/80 outline-none font-mono"
            />
            <input
              value={refPct}
              onChange={(e) => setRefPct(e.target.value)}
              placeholder="%"
              type="number"
              step="0.1"
              min="0"
              max="2.5"
              className="w-full sm:w-24 bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white/80 outline-none font-mono"
            />
            <input
              value={refLabel}
              onChange={(e) => setRefLabel(e.target.value)}
              placeholder="Label (optional)"
              className="w-full sm:w-44 bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-sm text-white/80 outline-none"
            />
            <button
              onClick={setPartner}
              disabled={refSaving}
              className="text-[12px] font-bold px-4 py-2 rounded-lg transition-all disabled:opacity-50 flex-shrink-0"
              style={{ background: "rgba(139,92,246,0.15)", border: "1px solid rgba(139,92,246,0.35)", color: "#8B5CF6" }}
            >
              {refSaving ? "Saving…" : "Set rate"}
            </button>
          </div>
          {referrers.length > 0 && (
            <div className="divide-y divide-white/[0.04] rounded-xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
              {referrers.map((r) => (
                <div key={r.wallet} className="flex items-center gap-3 px-4 py-2.5 text-[12px] flex-wrap">
                  <span className="font-mono text-white/70">{r.wallet.slice(0, 6)}…{r.wallet.slice(-4)}</span>
                  <span className="font-mono text-[11px] text-white/30">{r.code}</span>
                  {r.label && <span className="text-white/40">{r.label}</span>}
                  <span className="ml-auto font-mono" style={{ color: r.isPartner ? "#8B5CF6" : "rgba(255,255,255,0.4)" }}>{r.pctBps / 100}%</span>
                  <span className="font-mono text-white/30">{r.referredCount} ref</span>
                  <span className="font-mono" style={{ color: "var(--lime)" }}>{(Number(r.totalPaidLamports) / 1e9).toFixed(3)} SOL paid</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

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
                          loadCreators(page);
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
            <span className="ml-auto text-[10px] text-violet-400/50 font-mono">{totalCreators} registered</span>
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
                      <Image
                        src={creator.avatarUrl}
                        alt={creator.displayName}
                        width={36} height={36}
                        className="w-full h-full rounded-full object-cover"
                        unoptimized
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
                <div className="flex items-start gap-5 lg:gap-6 text-center flex-shrink-0">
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
                  {/* Revenue proof files */}
                  {Array.isArray((creator as any).revenueProofUrls) && (creator as any).revenueProofUrls.length > 0 && (
                    <div className="text-left">
                      <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-1">Proofs</div>
                      <div className="flex flex-col gap-1">
                        {((creator as any).revenueProofUrls as string[]).map((url: string, i: number) => (
                          <a
                            key={i}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1.5 text-[10px] font-semibold transition-colors"
                            style={{ color: "rgba(0,242,255,0.6)" }}
                            onMouseEnter={(e) => { (e.currentTarget as HTMLAnchorElement).style.color = "#00f2ff"; }}
                            onMouseLeave={(e) => { (e.currentTarget as HTMLAnchorElement).style.color = "rgba(0,242,255,0.6)"; }}
                          >
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                              <polyline points="14 2 14 8 20 8"/>
                            </svg>
                            File {i + 1}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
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
                  {creator.status === "REVENUE_VERIFIED" && (
                    <div className="text-[11px] font-bold px-3 py-1.5 rounded-lg"
                      style={{ background: "rgba(0,255,136,0.06)", border: "1px solid rgba(0,255,136,0.2)", color: "rgba(0,255,136,0.6)" }}>
                      ✓ Verified
                    </div>
                  )}
                  {creator.status === "VERIFIED_READY_FOR_IPO" && (
                    <div className="text-[11px] font-bold px-3 py-1.5 rounded-lg"
                      style={{ background: "rgba(0,242,255,0.06)", border: "1px solid rgba(0,242,255,0.2)", color: "rgba(0,242,255,0.6)" }}>
                      IPO Ready
                    </div>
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

      {/* Pagination */}
      {!loading && !adminDenied && totalPages > 1 && (
        <div className="flex items-center justify-between gap-4 px-1">
          <span className="text-[11px] text-white/30 font-mono">
            Page {page} of {totalPages} · {totalCreators} creators
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1}
              className="text-[11px] font-bold px-4 py-2 rounded-xl transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ background: "rgba(139,92,246,0.1)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}
            >
              ← Prev
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
              .reduce<(number | "…")[]>((acc, p, i, arr) => {
                if (i > 0 && (p as number) - (arr[i - 1] as number) > 1) acc.push("…");
                acc.push(p);
                return acc;
              }, [])
              .map((p, i) =>
                p === "…" ? (
                  <span key={`ellipsis-${i}`} className="text-[11px] text-white/20 px-1">…</span>
                ) : (
                  <button
                    key={p}
                    onClick={() => setPage(p as number)}
                    className="text-[11px] font-bold w-8 h-8 rounded-lg transition-all"
                    style={
                      page === p
                        ? { background: "rgba(139,92,246,0.25)", border: "1px solid rgba(139,92,246,0.6)", color: "#c4b5fd" }
                        : { background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.15)", color: "rgba(139,92,246,0.5)" }
                    }
                  >
                    {p}
                  </button>
                )
              )}
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="text-[11px] font-bold px-4 py-2 rounded-xl transition-all disabled:opacity-30 disabled:cursor-not-allowed"
              style={{ background: "rgba(139,92,246,0.1)", border: "1px solid rgba(139,92,246,0.3)", color: "#8B5CF6" }}
            >
              Next →
            </button>
          </div>
        </div>
      )}

      {/* Workflow guide */}
      <div className="rounded-2xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(255,255,255,0.05)" }}>
        <div className="px-6 py-4 border-b border-white/[0.06]">
          <span className="text-[11px] font-bold uppercase tracking-widest text-white/30">Admin Workflow</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.05]">
          {[
            { step: "1", label: "Pending", desc: "Creator registered. Review their profile and social metrics, then click Verify.", color: "#fbbf24" },
            { step: "2", label: "Verified", desc: "Creator is verified. They create their token, set IPO price, and launch on their own dashboard.", color: "#00f2ff" },
            { step: "3", label: "IPO Active", desc: "Creator launched IPO. Investors buy at fixed price until sold out or deadline.", color: "#00ff88" },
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

      {/* Marketplace disputes — one admin panel for both markets (locked) */}
      <AdminDisputes />
    </div>
  );
}
