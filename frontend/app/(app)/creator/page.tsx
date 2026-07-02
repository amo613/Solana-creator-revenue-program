"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth, useCreatorMe, useAnnouncements, useMilestones, useCreatorEarnings, useCountUp, useSolPrice, useAvatarUpload } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import TrustBadges from "@/components/TrustBadges";
import * as api from "@/lib/api";

const STATUS_STEPS: Record<string, number> = {
  DRAFT: 0,
  PENDING_VERIFICATION: 1,
  REVENUE_VERIFIED: 2,
  VERIFIED_READY_FOR_IPO: 3,
  IPO_ACTIVE: 4,
  LISTED: 5,
};

function StepIndicator({ current }: { current: string }) {
  const steps = [
    { key: "PENDING_VERIFICATION", label: "Pending" },
    { key: "REVENUE_VERIFIED", label: "Verified" },
    { key: "VERIFIED_READY_FOR_IPO", label: "Ready" },
    { key: "IPO_ACTIVE", label: "IPO Live" },
    { key: "LISTED", label: "Listed" },
  ];
  const currentIdx = STATUS_STEPS[current] ?? 0;

  return (
    <div className="flex items-center w-full">
      {steps.map((step, i) => {
        const done = STATUS_STEPS[step.key] < currentIdx;
        const active = step.key === current;
        return (
          <div key={step.key} className="flex items-center flex-1">
            <div className="flex flex-col items-center flex-1">
              <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-black mb-1"
                style={{
                  background: done ? "rgba(210,255,58,0.12)" : active ? "rgba(210,255,58,0.15)" : "rgba(255,255,255,0.04)",
                  border: done ? "1px solid rgba(210,255,58,0.35)" : active ? "1px solid rgba(210,255,58,0.6)" : "1px solid rgba(255,255,255,0.08)",
                  boxShadow: active ? "0 0 12px rgba(210,255,58,0.2)" : "none",
                  color: done ? "#d2ff3a" : active ? "#d2ff3a" : "rgba(255,255,255,0.2)",
                }}
              >
                {done ? "✓" : i + 1}
              </div>
              <span
                className="text-[9px] font-bold uppercase tracking-widest leading-tight text-center"
                style={{ color: done ? "rgba(210,255,58,0.5)" : active ? "rgba(210,255,58,0.8)" : "rgba(255,255,255,0.2)" }}
              >
                {step.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className="h-px flex-1 mx-1 mb-4 rounded-full"
                style={{ background: done ? "rgba(210,255,58,0.3)" : "rgba(255,255,255,0.06)" }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function CreatorDashboardPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const { data: creator, loading: creatorLoading, error: creatorError, refetch } = useCreatorMe();
  const avatar = useAvatarUpload(() => { refetch(); });
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [retentionTier, setRetentionTier] = useState<"none" | "high">("none");

  const [showPreLaunchForm, setShowPreLaunchForm] = useState(false);
  const [preLaunchDate, setPreLaunchDate] = useState("");
  const [preLaunchTagline, setPreLaunchTagline] = useState("");
  const { announcements, refetch: refetchAnnouncements } = useAnnouncements(creator?.handle ?? null);
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annMinShares, setAnnMinShares] = useState("");
  const [annSaving, setAnnSaving] = useState(false);
  const [annMsg, setAnnMsg] = useState<string | null>(null);

  // Community links
  const [discordLink, setDiscordLink] = useState("");
  const [telegramLink, setTelegramLink] = useState("");
  const [communityMinShares, setCommunityMinShares] = useState("");
  const [discussionMinShares, setDiscussionMinShares] = useState("");
  const [commSaving, setCommSaving] = useState(false);
  const [commMsg, setCommMsg] = useState<string | null>(null);

  // Milestones
  const { data: milestonesData, refetch: refetchMilestones } = useMilestones(creator?.handle ?? null);

  // Fee earnings
  const creatorExists = !!creator && (creator.status === "IPO_ACTIVE" || creator.status === "LISTED");
  const { data: earnings, loading: earningsLoading } = useCreatorEarnings(creatorExists);
  const solUsdPrice = useSolPrice();
  const animatedIpo = useCountUp(earnings?.ipoReceivedSol ?? null, 800);
  const animatedFees = useCountUp(earnings?.feeEscrowSol ?? null, 800);
  const animatedRetained = useCountUp(earnings?.retainedRemainingSol ?? null, 800);
  const animatedTotal = useCountUp(earnings?.totalValueSol ?? null, 900);
  const [msTitle, setMsTitle] = useState("");
  const [msDesc, setMsDesc] = useState("");
  const [msMetric, setMsMetric] = useState("SUBSCRIBERS");
  const [msTarget, setMsTarget] = useState("");
  const [msDeadline, setMsDeadline] = useState("");
  const [msSaving, setMsSaving] = useState(false);
  const [msMsg, setMsMsg] = useState<string | null>(null);

  // Populate community link fields from existing creator data when loaded
  useEffect(() => {
    if (!creator) return;
    setDiscordLink(creator.discordLink ?? "");
    setTelegramLink(creator.telegramLink ?? "");
    setCommunityMinShares(
      creator.communityMinShares != null
        ? String(creator.communityMinShares)
        : ""
    );
    setDiscussionMinShares(
      creator.discussionMinShares != null
        ? String(creator.discussionMinShares)
        : ""
    );
  }, [creator?.id]);

  const handleCreateToken = async () => {
    if (!creator) return;
    setActionLoading("create-token"); setActionError(null);
    try {
      const symbol = (creator.handle ?? "").slice(0, 10).toUpperCase() || "CREATOR";
      await api.createTokenForCreator(creator.id, creator.handle ?? "", symbol);
      await refetch();
    } catch (e) { setActionError(e instanceof Error ? e.message : "Create token failed"); }
    finally { setActionLoading(null); }
  };

  const handleSetPrice = async () => {
    if (!creator) return;
    setActionLoading("set-price"); setActionError(null);
    try { await api.calculateAndSetPrice(creator.id); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Set price failed"); }
    finally { setActionLoading(null); }
  };

  const handleLaunchIpo = async () => {
    if (!creator) return;
    setActionLoading("launch-ipo"); setActionError(null);
    try { await api.launchIpo(creator.id, { retentionTier }); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Launch IPO failed"); }
    finally { setActionLoading(null); }
  };

  const handleSchedulePreLaunch = async () => {
    if (!creator || !preLaunchDate) return;
    setActionLoading("schedule-prelaunch"); setActionError(null);
    try {
      await api.schedulePreLaunch(creator.id, new Date(preLaunchDate).toISOString(), preLaunchTagline || undefined, retentionTier);
      setShowPreLaunchForm(false);
      await refetch();
    } catch (e) { setActionError(e instanceof Error ? e.message : "Scheduling failed"); }
    finally { setActionLoading(null); }
  };

  const handleCancelPreLaunch = async () => {
    if (!creator) return;
    if (!confirm("Cancel pre-launch? This cannot be undone.")) return;
    setActionLoading("cancel-prelaunch"); setActionError(null);
    try { await api.cancelPreLaunch(creator.id); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Cancel failed"); }
    finally { setActionLoading(null); }
  };

  const EmptyState = ({ icon, text, children }: { icon: string; text: string; children?: React.ReactNode }) => (
    <div className="max-w-lg mx-auto px-4 py-16">
      <div className="panel rounded-2xl text-center py-14 px-8" style={{ border: "1px solid rgba(210,255,58,0.1)" }}>
        <div className="w-14 h-14 rounded-full mx-auto mb-4 flex items-center justify-center"
          style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}>
          <span className="material-symbols-outlined text-2xl" style={{ fontFamily: "Material Symbols Outlined", color: "rgba(210,255,58,0.5)" }}>{icon}</span>
        </div>
        <p className="text-white/40 text-sm mb-5">{text}</p>
        {children}
      </div>
    </div>
  );

  if (!connected) return <EmptyState icon="account_balance_wallet" text="Connect your wallet to view your creator dashboard." />;
  if (!authenticated) return (
    <EmptyState icon="lock_open" text="Sign a message to authenticate your wallet.">
      <button onClick={async () => { await login(); await refetch(); }} disabled={authLoading} className="btn-primary">
        {authLoading ? "Signing..." : "Sign & Authenticate"}
      </button>
    </EmptyState>
  );
  if (creatorLoading) return <EmptyState icon="hourglass_empty" text="Loading your dashboard…" />;
  if (creatorError || !creator) return (
    <EmptyState icon="add_circle" text="You are not listed as a creator yet.">
      <Link href="/creator-onboarding/step-1" className="btn-primary">List yourself</Link>
    </EmptyState>
  );

  if (creator.status === "DRAFT") return (
    <EmptyState icon="edit_note" text="Your application is incomplete. Finish all 4 steps to submit for review.">
      <Link href="/creator-onboarding/step-1" className="btn-primary">Continue Application →</Link>
    </EmptyState>
  );

  if (creator.status === "IPO_FAILED") return (
    <EmptyState
      icon="undo"
      text="Your IPO didn't reach its 70% minimum, so it was cancelled — no payout and no listing. The investors who took part can reclaim their SOL on the IPO page. Reach out if you'd like to relaunch."
    />
  );

  const showCreateToken = creator.status === "REVENUE_VERIFIED" && !creator.tokenMint;
  const showSetPrice = !!creator.tokenMint
    && creator.status !== "VERIFIED_READY_FOR_IPO"
    && creator.status !== "IPO_ACTIVE"
    && creator.status !== "LISTED";
  const showLaunchOptions = creator.status === "VERIFIED_READY_FOR_IPO";
  const preLaunchActive = creator.preLaunchEnabled && creator.preLaunchAt;
  const minDateTime = new Date(Date.now() + 30 * 60 * 1000).toISOString().slice(0, 16);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-0)" }}>
      {/* Hero header — matches IPO Launchpad pattern */}
      <div className="grid-bg border-b" style={{ borderColor: "var(--line-1)" }}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 relative z-10">
          <div
            className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest mb-4 px-2.5 py-1 rounded-full"
            style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.18)", color: "var(--lime)" }}
          >
            / Creator Dashboard
          </div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white leading-[1.05] mb-3">
            Your{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>
              command center.
            </em>
          </h1>
          <p className="text-base" style={{ color: "var(--ink-2)", maxWidth: 460 }}>
            Verification &amp; IPO Control Panel
          </p>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className={creatorExists ? "grid grid-cols-1 lg:grid-cols-2 gap-5 items-start" : "max-w-2xl"}>
      {/* Left column */}
      <div className="space-y-5">

      {/* Identity card */}
      <div className="rounded-2xl p-5 relative overflow-hidden"
        style={{ background: "rgba(12,12,24,0.9)", border: "1px solid rgba(210,255,58,0.12)" }}>
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: "radial-gradient(ellipse at top left, rgba(210,255,58,0.05) 0%, transparent 60%)" }} />
        <div className="relative z-10 flex items-center gap-4 mb-5">
          <button
            type="button"
            onClick={avatar.open}
            title={avatar.state === "uploading" ? "Uploading…" : "Change profile photo"}
            className="w-14 h-14 rounded-full p-[2px] flex-shrink-0 relative group"
            style={{ background: "linear-gradient(135deg, rgba(210,255,58,0.4), #d2ff3a)", cursor: avatar.state === "uploading" ? "wait" : "pointer", border: "none" }}
          >
            <div className="w-full h-full rounded-full flex items-center justify-center text-xl font-black text-white overflow-hidden" style={{ background: "var(--bg-1)" }}>
              {(avatar.preview || creator.avatarUrl) ? (
                // eslint-disable-next-line @next/next/no-img-element -- supports the live data-URL preview + sidesteps next/image host config
                <img
                  src={avatar.preview || creator.avatarUrl || ""}
                  alt={creator.displayName}
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                (creator.handle ?? "?")[0]?.toUpperCase()
              )}
            </div>
            <span
              className="absolute inset-0 rounded-full flex items-center justify-center text-[9px] font-bold text-white opacity-0 group-hover:opacity-100 transition-opacity"
              style={{ background: "rgba(0,0,0,0.55)" }}
            >
              {avatar.state === "uploading" ? "…" : "Change"}
            </span>
            <input ref={avatar.inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={avatar.onFileChange} style={{ display: "none" }} />
          </button>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span className="font-bold text-white text-base">{creator.displayName}</span>
              <StatusBadge status={creator.status} />
            </div>
            <span className="text-white/35 text-sm font-mono">@{creator.handle}</span>
            {avatar.state === "error" && avatar.error && (
              <div className="text-[11px] mt-0.5" style={{ color: "var(--down)" }}>{avatar.error}</div>
            )}
            <div className="mt-1.5">
              <TrustBadges signals={creator} size="sm" max={4} />
            </div>
          </div>
          <Link
            href={`/creators/${encodeURIComponent(creator.handle ?? "")}`}
            className="text-[11px] px-3 py-1.5 rounded-lg font-medium transition-all flex-shrink-0"
            style={{ background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)", color: "rgba(210,255,58,0.7)" }}
          >
            View Profile ↗
          </Link>
        </div>

        {/* Step progress */}
        <div className="relative z-10 pt-4 border-t border-white/[0.06]">
          <StepIndicator current={creator.status} />
        </div>
      </div>

      {/* Action panel */}
      <div className="rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
        <div className="px-5 py-4 flex items-center gap-2 border-b border-white/[0.06]"
          style={{ background: "rgba(0,0,0,0.3)" }}>
          <div className="w-1.5 h-4 rounded-full" style={{ background: "#d2ff3a", boxShadow: "0 0 8px rgba(210,255,58,0.5)" }} />
          <span className="font-bold text-sm text-white tracking-tight">Next Steps</span>
        </div>

        <div className="p-5 space-y-4" style={{ background: "rgba(12,12,24,0.8)" }}>
          {actionError && (
            <div className="rounded-xl p-3 text-sm text-red-400"
              style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}>
              {actionError}
            </div>
          )}

          {showCreateToken && (
            <div className="rounded-xl p-4 space-y-3"
              style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.12)" }}>
              <p className="font-semibold text-sm" style={{ color: "var(--lime)" }}>Create your Token</p>
              <p className="text-white/30 text-xs">Mint your SPL Token-2022 on Solana. 1,000,000,000 shares will be created.</p>
              <button onClick={handleCreateToken} disabled={actionLoading !== null} className="btn-primary w-full">
                {actionLoading === "create-token" ? "Creating…" : "Create Token"}
              </button>
            </div>
          )}

          {showSetPrice && (
            <div className="rounded-xl p-4 space-y-3"
              style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.12)" }}>
              <p className="font-semibold text-sm" style={{ color: "var(--lime)" }}>Set IPO Price</p>
              <p className="text-white/30 text-xs">The valuation algorithm calculates the fair IPO price based on your verified metrics.</p>
              <button onClick={handleSetPrice} disabled={actionLoading !== null} className="btn-primary w-full">
                {actionLoading === "set-price" ? "Calculating…" : "Set IPO Price"}
              </button>
            </div>
          )}

          {showLaunchOptions && !preLaunchActive && (
            <div className="space-y-3">
              {/* Shared IPO-proceeds choice — applies to launching now AND scheduling a pre-launch. */}
              <div className="rounded-xl p-4 space-y-2"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}>
                <p className="text-white/50 text-[11px] font-semibold uppercase tracking-wider">
                  How do you want your IPO proceeds?
                </p>
                {([
                  {
                    id: "none" as const,
                    title: "Take 100% now",
                    desc: "Standard. All your share of the raise is paid out immediately.",
                  },
                  {
                    id: "high" as const,
                    title: "Keep 50% in escrow → High-Trust 🛡",
                    desc: "Half is released 25% per quarter as you pay dividends (forfeited to your holders if you don't). Earns a High-Trust badge and better listing.",
                  },
                ]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRetentionTier(opt.id)}
                    className="w-full text-left rounded-lg p-3 transition-all"
                    style={{
                      background: retentionTier === opt.id ? "rgba(0,255,136,0.08)" : "rgba(255,255,255,0.02)",
                      border:
                        retentionTier === opt.id
                          ? "1px solid rgba(0,255,136,0.4)"
                          : "1px solid rgba(255,255,255,0.08)",
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span style={{ color: retentionTier === opt.id ? "#00ff88" : "rgba(255,255,255,0.3)" }}>
                        {retentionTier === opt.id ? "●" : "○"}
                      </span>
                      <span className="text-white/90 text-sm font-semibold">{opt.title}</span>
                    </div>
                    <p className="text-white/35 text-[11px] mt-1 ml-5">{opt.desc}</p>
                  </button>
                ))}
                <p className="text-white/25 text-[10px]">Applies whether you launch now or schedule a pre-launch.</p>
              </div>

              <div className="rounded-xl p-4 space-y-3"
                style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.15)" }}>
                <div className="flex items-center gap-2">
                  <span>🚀</span>
                  <p className="text-neon-green/80 font-semibold text-sm">Launch IPO Now</p>
                </div>
                <p className="text-white/30 text-xs">Start the IPO immediately. Investors can buy shares at the fixed price.</p>

                <button onClick={handleLaunchIpo} disabled={actionLoading !== null} className="btn-primary w-full">
                  {actionLoading === "launch-ipo" ? "Launching…" : "Start IPO Now"}
                </button>
              </div>

              <div className="rounded-xl p-4 space-y-3"
                style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.08)" }}>
                <div className="flex items-center gap-2">
                  <span>⏳</span>
                  <p className="text-white/60 font-semibold text-sm">Schedule Pre-Launch</p>
                </div>
                <p className="text-white/30 text-xs">Create a hype page with countdown. Subscribers get notified when IPO goes live.</p>

                {!showPreLaunchForm ? (
                  <button onClick={() => setShowPreLaunchForm(true)}
                    className="w-full py-2 px-4 rounded-lg text-white/50 text-sm font-medium transition-all hover:text-white/70"
                    style={{ border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.03)" }}>
                    Schedule Pre-Launch
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Launch Date &amp; Time *</label>
                      <input type="datetime-local"
                        className="w-full rounded-lg px-3 py-2 text-white text-sm outline-none"
                        style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                        min={minDateTime} value={preLaunchDate}
                        onChange={(e) => setPreLaunchDate(e.target.value)} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Tagline (optional)</label>
                      <input type="text" maxLength={200}
                        placeholder="Sei dabei wenn ich an die Börse gehe!"
                        className="w-full rounded-lg px-3 py-2 text-white text-sm outline-none placeholder:text-white/20"
                        style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                        value={preLaunchTagline} onChange={(e) => setPreLaunchTagline(e.target.value)} />
                    </div>
                    <div className="flex gap-2">
                      <button onClick={handleSchedulePreLaunch}
                        disabled={!preLaunchDate || actionLoading !== null}
                        className="btn-primary flex-1 text-sm">
                        {actionLoading === "schedule-prelaunch" ? "Scheduling…" : "Activate Pre-Launch"}
                      </button>
                      <button onClick={() => setShowPreLaunchForm(false)}
                        className="px-4 py-2 text-white/30 hover:text-white/50 text-sm rounded-lg transition-colors"
                        style={{ border: "1px solid rgba(255,255,255,0.06)" }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {preLaunchActive && (
            <div className="rounded-xl p-4 space-y-3"
              style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.15)" }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
                  <p className="font-semibold text-sm" style={{ color: "var(--lime)" }}>Pre-Launch Active</p>
                </div>
                <span className="text-[10px] text-white/25">Auto-starts at countdown</span>
              </div>
              <div className="text-xs text-white/40 font-mono">
                {new Date(creator.preLaunchAt!).toLocaleString("de-DE", {
                  weekday: "short", day: "2-digit", month: "short",
                  year: "numeric", hour: "2-digit", minute: "2-digit",
                })}
              </div>
              <div className="flex gap-2 flex-wrap">
                <Link href={`/pre-launch/${encodeURIComponent(creator.handle ?? "")}`} target="_blank"
                  className="text-sm px-3 py-1.5 rounded-lg transition-all"
                  style={{ color: "rgba(210,255,58,0.7)", border: "1px solid rgba(210,255,58,0.2)", background: "rgba(210,255,58,0.05)" }}>
                  View Hype Page ↗
                </Link>
                <button onClick={handleCancelPreLaunch} disabled={actionLoading !== null}
                  className="text-red-400/60 text-sm hover:text-red-400 px-3 py-1.5 rounded-lg transition-all"
                  style={{ border: "1px solid rgba(239,68,68,0.15)", background: "rgba(239,68,68,0.04)" }}>
                  {actionLoading === "cancel-prelaunch" ? "Cancelling…" : "Cancel Pre-Launch"}
                </button>
              </div>
            </div>
          )}

          {!showCreateToken && !showSetPrice && !showLaunchOptions && !preLaunchActive && (
            <div className="text-center py-8">
              <div className="w-10 h-10 rounded-full mx-auto mb-3 flex items-center justify-center"
                style={{ background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.15)" }}>
                <span className="material-symbols-outlined text-lg" style={{ fontFamily: "Material Symbols Outlined", color: "#00ff88" }}>check_circle</span>
              </div>
              <p className="text-white/30 text-sm">All steps complete for your current status.</p>
            </div>
          )}
        </div>
      </div>

      {/* ── Fee Earnings ────────────────────────────────────────────────────── */}
      {creatorExists && (
        <div className="rounded-2xl p-5 relative overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(210,255,58,0.1)" }}>
          {/* Corner glow */}
          <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full blur-2xl pointer-events-none" style={{ background: "rgba(210,255,58,0.06)" }} />
          <div className="relative z-10">
            <div className="flex items-center gap-2 mb-4">
              <span className="material-symbols-outlined text-[18px]" style={{ color: "rgba(210,255,58,0.6)" }}>payments</span>
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Fee Earnings</span>
            </div>

            {/* 3 stat cards */}
            <div className="grid grid-cols-3 gap-3 mb-4">
              {/* IPO Proceeds — what actually reached the wallet (share − still-retained) */}
              <div
                className="rounded-xl p-3.5 relative overflow-hidden group cursor-default"
                style={{ background: "rgba(210,255,58,0.04)", border: "1px solid rgba(210,255,58,0.15)" }}
                title="What actually reached your wallet from the IPO presale. High-trust creators keep part retained on-chain — it releases 25% per quarter as you pay dividends."
              >
                <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(210,255,58,0.5)" }}>IPO Proceeds</p>
                <p className="text-lg font-bold font-mono text-white">
                  {earningsLoading ? <span className="animate-pulse text-white/20">···</span>
                    : animatedIpo !== null ? `${animatedIpo.toFixed(4)} SOL` : "— SOL"}
                </p>
                {solUsdPrice && animatedIpo !== null && (
                  <p className="text-[10px] text-white/30 mt-0.5">~${(animatedIpo * solUsdPrice).toFixed(0)} USD</p>
                )}
                {earnings && earnings.retainedRemainingSol > 0 ? (
                  <p className="text-[10px] text-neon-cyan/40 mt-1">+{earnings.retainedRemainingSol.toFixed(2)} SOL retained</p>
                ) : earnings && earnings.totalValueSol > 0 ? (
                  <p className="text-[10px] text-neon-cyan/40 mt-1">
                    {((earnings.ipoReceivedSol / earnings.totalValueSol) * 100).toFixed(1)}% of total
                  </p>
                ) : null}
              </div>

              {/* Trading Fees — accrued in escrow, released on a paid dividend (A1) */}
              <div
                className="rounded-xl p-3.5 relative overflow-hidden group cursor-default"
                style={{ background: "rgba(139,92,246,0.05)", border: "1px solid rgba(139,92,246,0.18)" }}
                title="Your 30% share of trading fees accrues on-chain in escrow. Released to you when you pay your quarterly dividend — paid out to your holders if you miss the deadline."
              >
                <div className="flex items-center gap-1.5 mb-1">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">Trading Fees</p>
                  <span className="text-[8px] font-bold uppercase tracking-wider px-1 py-px rounded" style={{ background: "rgba(139,92,246,0.18)", color: "#c4b5fd" }}>accrued</span>
                </div>
                <p className="text-lg font-bold font-mono text-white">
                  {earningsLoading ? <span className="animate-pulse text-white/20">···</span>
                    : animatedFees !== null ? `${animatedFees.toFixed(4)} SOL` : "— SOL"}
                </p>
                {solUsdPrice && animatedFees !== null && (
                  <p className="text-[10px] text-white/30 mt-0.5">~${(animatedFees * solUsdPrice).toFixed(0)} USD</p>
                )}
                <p className="text-[10px] mt-1" style={{ color: "rgba(196,181,253,0.65)" }}>↻ Yours on dividend payout</p>
              </div>

              {/* Total value — received + accrued + retained */}
              <div
                className="rounded-xl p-3.5 relative overflow-hidden"
                style={{ background: "rgba(12,12,24,0.8)", boxShadow: "0 0 0 1px rgba(210,255,58,0.2), 0 0 20px rgba(210,255,58,0.04)" }}
                title="Everything attributable to you: IPO proceeds received + accrued trading fees + retained IPO still held."
              >
                <div className="absolute -top-3 -right-3 w-12 h-12 rounded-full blur-xl pointer-events-none" style={{ background: "rgba(210,255,58,0.08)" }} />
                <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 mb-1">Total Value</p>
                <p className="text-xl font-bold font-mono text-white">
                  {earningsLoading ? <span className="animate-pulse text-white/20">···</span>
                    : animatedTotal !== null ? `${animatedTotal.toFixed(4)} SOL` : "— SOL"}
                </p>
                {solUsdPrice && animatedTotal !== null && (
                  <p className="text-[10px] text-white/30 mt-0.5">~${(animatedTotal * solUsdPrice).toFixed(0)} USD</p>
                )}
                <p className="text-[10px] text-white/20 mt-1">received + accrued + retained</p>
              </div>
            </div>

            {/* Split bar — received vs accrued-fees vs retained */}
            {earnings && earnings.totalValueSol > 0 && (
              <div className="space-y-1.5">
                <div className="w-full h-1.5 rounded-full overflow-hidden flex" style={{ background: "rgba(255,255,255,0.05)" }}>
                  <div className="h-full transition-all duration-700 ease-out" style={{ width: `${(earnings.ipoReceivedSol / earnings.totalValueSol) * 100}%`, background: "#d2ff3a" }} />
                  <div className="h-full transition-all duration-700 ease-out" style={{ width: `${(earnings.feeEscrowSol / earnings.totalValueSol) * 100}%`, background: "#8b5cf6" }} />
                  <div className="h-full transition-all duration-700 ease-out" style={{ width: `${(earnings.retainedRemainingSol / earnings.totalValueSol) * 100}%`, background: "rgba(96,165,250,0.6)" }} />
                </div>
                <div className="flex items-center gap-3 text-[10px] text-white/30 flex-wrap">
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ background: "#d2ff3a" }} />IPO received</span>
                  <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ background: "#8b5cf6" }} />Fees (accrued)</span>
                  {earnings.retainedRemainingSol > 0 && (
                    <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full inline-block" style={{ background: "rgba(96,165,250,0.6)" }} />Retained</span>
                  )}
                </div>
              </div>
            )}

            {/* New-model hint: pay → unlock; default → forfeit to holders + token burn */}
            <div className="mt-3 rounded-lg px-3 py-2 text-[11px] leading-relaxed" style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.15)", color: "rgba(255,255,255,0.55)" }}>
              <span style={{ color: "#c4b5fd" }}>↻ Pay your quarterly dividend</span> to release your accrued fees{earnings && earnings.retainedRemainingSol > 0 ? " and the next retained tranche" : ""} to your wallet. Miss the deadline (10 days after quarter-end) and they go to your holders instead — plus 5% of your locked tokens are burned.
            </div>
          </div>
        </div>
      )}

      </div>{/* end left column */}

      {/* Right column */}
      {creatorExists && (
      <div className="space-y-5">

        {/* ── Announcements Panel ─────────────────────────────────────────────── */}
        <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.9)", border: "1px solid rgba(255,255,255,0.08)" }}>
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#d2ff3a", boxShadow: "0 0 8px rgba(210,255,58,0.5)" }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/50">Post Update to Holders</span>
          </div>

          <div className="p-5 space-y-3">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-white/30 block mb-1.5">Title (max 100 chars)</label>
              <input
                type="text"
                maxLength={100}
                placeholder="e.g. Q1 Revenue Update"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-white/30 block mb-1.5">Message (max 2000 chars)</label>
              <textarea
                maxLength={2000}
                rows={4}
                placeholder="Write your update for shareholders…"
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none resize-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
              <div className="text-[10px] text-white/20 text-right mt-0.5">{annBody.length}/2000</div>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-widest text-white/30 block mb-1.5">Min Shares Required (optional)</label>
              <input
                type="number"
                min="0"
                placeholder="Leave empty for public update"
                value={annMinShares}
                onChange={(e) => setAnnMinShares(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
            </div>

            {annMsg && (
              <div className={`text-[11px] px-3 py-2 rounded-lg font-medium ${annMsg.startsWith("✅") ? "text-neon-green" : "text-red-400"}`}
                style={{ background: annMsg.startsWith("✅") ? "rgba(0,255,136,0.08)" : "rgba(239,68,68,0.08)", border: `1px solid ${annMsg.startsWith("✅") ? "rgba(0,255,136,0.2)" : "rgba(239,68,68,0.2)"}` }}>
                {annMsg}
              </div>
            )}

            <button
              disabled={annSaving || !annTitle.trim() || !annBody.trim()}
              onClick={async () => {
                if (!creator.handle || !annTitle.trim() || !annBody.trim()) return;
                setAnnSaving(true);
                setAnnMsg(null);
                try {
                  await api.createAnnouncement(creator.handle, {
                    title: annTitle.trim(),
                    body: annBody.trim(),
                    ...(annMinShares ? { minSharesRequired: parseInt(annMinShares, 10) || 0 } : {}),
                  });
                  setAnnMsg("✅ Update posted to your holders!");
                  setAnnTitle("");
                  setAnnBody("");
                  setAnnMinShares("");
                  refetchAnnouncements();
                } catch (e: any) {
                  setAnnMsg(e?.message || "Failed to post update");
                } finally {
                  setAnnSaving(false);
                }
              }}
              className="w-full py-2.5 rounded-xl text-sm font-bold transition-all disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, #d2ff3a, #b8e832)", boxShadow: "0 0 20px rgba(210,255,58,0.2)", color: "#000" }}
            >
              {annSaving ? "Posting…" : "Post Update"}
            </button>
          </div>

          {/* Recent announcements */}
          {announcements.length > 0 && (
            <div className="border-t border-white/[0.06] divide-y divide-white/[0.04]">
              <div className="px-5 py-2 text-[10px] font-bold uppercase tracking-widest text-white/25">Recent Posts</div>
              {announcements.slice(0, 3).map((ann) => (
                <div key={ann.id} className="flex items-start gap-3 px-5 py-3 group hover:bg-white/[0.02] transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-semibold text-white/80 mb-0.5">{ann.title}</div>
                    <div className="text-[11px] text-white/35 truncate">{ann.body}</div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="text-[10px] text-white/20 font-mono">
                      {new Date(ann.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </span>
                    <button
                      onClick={async () => {
                        try {
                          await api.deleteAnnouncement(creator.handle, ann.id);
                          refetchAnnouncements();
                        } catch (e: any) {
                          setAnnMsg(e?.message || "Failed to delete announcement");
                        }
                      }}
                      className="opacity-0 group-hover:opacity-100 transition-opacity text-white/25 hover:text-red-400"
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ── Community Links ─────────────────────────────────────────────────── */}
        <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(210,255,58,0.12)" }}>
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#d2ff3a", boxShadow: "0 0 8px rgba(210,255,58,0.5)", display: "inline-block" }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Community Links</span>
          </div>
          <div className="p-5 space-y-3">
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Discord Invite URL</label>
              <input
                type="url"
                placeholder="https://discord.gg/..."
                value={discordLink}
                onChange={(e) => setDiscordLink(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(88,101,242,0.08)", border: "1px solid rgba(88,101,242,0.25)" }}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Telegram Group URL</label>
              <input
                type="url"
                placeholder="https://t.me/..."
                value={telegramLink}
                onChange={(e) => setTelegramLink(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(0,136,204,0.08)", border: "1px solid rgba(0,136,204,0.25)" }}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Min Shares to Access Community (0 = public)</label>
              <input
                type="number"
                min="0"
                placeholder="e.g. 50000"
                value={communityMinShares}
                onChange={(e) => setCommunityMinShares(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm font-mono text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Min Shares to Post in Discussion (1 = any holder)</label>
              <input
                type="number"
                min="1"
                placeholder="e.g. 100000"
                value={discussionMinShares}
                onChange={(e) => setDiscussionMinShares(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm font-mono text-white placeholder-white/20 outline-none"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
            </div>
            {commMsg && (
              <div className={`text-[11px] px-3 py-2 rounded-lg ${commMsg.startsWith("✅") ? "text-neon-green" : "text-red-400"}`}
                style={{ background: commMsg.startsWith("✅") ? "rgba(0,255,136,0.08)" : "rgba(239,68,68,0.08)" }}>
                {commMsg}
              </div>
            )}
            <button
              disabled={commSaving}
              onClick={async () => {
                const parsedCommShares = communityMinShares ? parseInt(communityMinShares, 10) : null;
                if (communityMinShares && (isNaN(parsedCommShares!) || parsedCommShares! < 0)) {
                  setCommMsg("Min shares must be a positive number");
                  return;
                }
                const parsedDiscShares = discussionMinShares ? parseInt(discussionMinShares, 10) : null;
                if (discussionMinShares && (isNaN(parsedDiscShares!) || parsedDiscShares! < 1)) {
                  setCommMsg("Discussion min shares must be at least 1");
                  return;
                }
                setCommSaving(true); setCommMsg(null);
                let commTimer: ReturnType<typeof setTimeout> | null = null;
                try {
                  await api.updateCommunityLinks({
                    discordLink: discordLink || undefined,
                    telegramLink: telegramLink || undefined,
                    communityMinShares: parsedCommShares,
                    discussionMinShares: parsedDiscShares,
                  });
                  setCommMsg("✅ Saved!");
                  commTimer = setTimeout(() => setCommMsg(null), 3000);
                } catch (e: any) {
                  if (commTimer) clearTimeout(commTimer);
                  setCommMsg(e?.message || "Failed to save");
                } finally {
                  setCommSaving(false);
                }
              }}
              className="w-full py-2.5 rounded-lg text-sm font-bold transition-all disabled:opacity-40"
              style={{ background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)", color: "#d2ff3a" }}
            >
              {commSaving ? "Saving…" : "Save Community Links"}
            </button>
          </div>
        </div>

        {/* ── Milestones ──────────────────────────────────────────────────────── */}
        <div className="rounded-xl overflow-hidden" style={{ background: "rgba(6,6,16,0.85)", border: "1px solid rgba(251,191,36,0.15)" }}>
          <div className="flex items-center gap-2 px-5 py-3.5 border-b border-white/[0.06]">
            <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#fbbf24", boxShadow: "0 0 8px #fbbf24", display: "inline-block" }} />
            <span className="text-[11px] font-bold uppercase tracking-widest text-white/40">Milestones & Goals</span>
          </div>
          <div className="p-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Title</label>
                <input
                  type="text"
                  placeholder="Reach 1M subscribers"
                  value={msTitle}
                  onChange={(e) => setMsTitle(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Metric</label>
                <select
                  value={msMetric}
                  onChange={(e) => setMsMetric(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm text-white outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                >
                  <option value="SUBSCRIBERS">Subscribers</option>
                  <option value="AVG_VIEWS">Avg Views</option>
                  <option value="WATCH_TIME_HOURS">Watch Time (h)</option>
                  <option value="REVENUE_USD">Revenue (USD)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Target Value</label>
                <input
                  type="number"
                  min="1"
                  placeholder="1000000"
                  value={msTarget}
                  onChange={(e) => setMsTarget(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm font-mono text-white placeholder-white/20 outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Deadline (date &amp; time)</label>
                <input
                  type="datetime-local"
                  value={msDeadline}
                  onChange={(e) => setMsDeadline(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg text-sm text-white outline-none"
                  style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-1.5">Description (optional)</label>
              <textarea
                rows={2}
                placeholder="Additional context for shareholders…"
                value={msDesc}
                onChange={(e) => setMsDesc(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg text-sm text-white placeholder-white/20 outline-none resize-none"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
              />
            </div>
            {msMsg && (
              <div className={`text-[11px] px-3 py-2 rounded-lg ${msMsg.startsWith("✅") ? "text-neon-green" : "text-red-400"}`}
                style={{ background: msMsg.startsWith("✅") ? "rgba(0,255,136,0.08)" : "rgba(239,68,68,0.08)" }}>
                {msMsg}
              </div>
            )}
            <button
              disabled={msSaving || !msTitle || !msTarget || !msDeadline}
              onClick={async () => {
                const parsedTarget = Number(msTarget);
                const parsedDeadline = new Date(msDeadline);
                if (isNaN(parsedTarget) || parsedTarget <= 0) {
                  setMsMsg("Target value must be a positive number");
                  return;
                }
                if (isNaN(parsedDeadline.getTime())) {
                  setMsMsg("Deadline is not a valid date");
                  return;
                }
                setMsSaving(true); setMsMsg(null);
                try {
                  await api.createMilestone({
                    title: msTitle,
                    description: msDesc || undefined,
                    metricType: msMetric,
                    targetValue: parsedTarget,
                    deadline: parsedDeadline.toISOString(),
                  });
                  setMsMsg("✅ Milestone created!");
                  setMsTitle(""); setMsDesc(""); setMsTarget(""); setMsDeadline("");
                  refetchMilestones();
                } catch (e: any) {
                  setMsMsg(e?.message || "Failed to create milestone");
                } finally {
                  setMsSaving(false);
                }
              }}
              className="w-full py-2.5 rounded-lg text-sm font-bold transition-all disabled:opacity-40"
              style={{ background: "rgba(251,191,36,0.1)", border: "1px solid rgba(251,191,36,0.3)", color: "#fbbf24" }}
            >
              {msSaving ? "Creating…" : "Create Milestone"}
            </button>

            {/* Existing milestones list */}
            {milestonesData && milestonesData.milestones.length > 0 && (
              <div className="border-t border-white/[0.06] pt-3 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-widest text-white/25 mb-2">Your Milestones</div>
                {milestonesData.milestones.map((m) => {
                  const statusColor: Record<string, string> = { VOTING: "#fbbf24", ACCEPTED: "#00ff88", REJECTED: "#f87171", COMPLETED: "#00f2ff", FAILED: "#6b7280" };
                  return (
                    <div key={m.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-semibold text-white/80 truncate">{m.title}</div>
                        <div className="text-[10px] text-white/30 font-mono">{m.totalVotes} vote{m.totalVotes !== 1 ? "s" : ""} · {new Date(m.deadline).toLocaleDateString()}</div>
                      </div>
                      <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded flex-shrink-0"
                        style={{ background: `${statusColor[m.status]}18`, border: `1px solid ${statusColor[m.status]}40`, color: statusColor[m.status] }}>
                        {m.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

      </div>
      )}

      </div>
      </div>
    </div>
  );
}
