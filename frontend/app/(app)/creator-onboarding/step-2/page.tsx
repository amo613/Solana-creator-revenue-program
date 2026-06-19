"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";
import * as api from "@/lib/api";

type UploadState = "idle" | "uploading" | "done" | "error";

interface ConnectedStats {
  subscribers: number;
  engagementRate: number;
  platform: "YOUTUBE" | "TWITTER" | "TIKTOK" | "INSTAGRAM";
}

function formatStat(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 10, fontWeight: 700,
  textTransform: "uppercase", letterSpacing: "0.12em",
  color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8,
};

const inputStyle: React.CSSProperties = {
  width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-2)",
  borderRadius: 10, padding: "12px 16px", fontSize: 14,
  color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-mono)",
  transition: "border-color 0.15s",
};

function PanelHeader({ dot = "lime", title, badge }: { dot?: "lime" | "green"; title: string; badge?: string }) {
  return (
    <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ width: 6, height: 6, borderRadius: "50%", background: dot === "green" ? "var(--up)" : "var(--lime)", boxShadow: `0 0 6px ${dot === "green" ? "rgba(61,220,151,0.5)" : "rgba(210,255,58,0.5)"}` }} />
      <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>{title}</span>
      {badge && <span style={{ marginLeft: "auto", fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{badge}</span>}
    </div>
  );
}

function PlatformCard({ name, description, connected, onConnect, icon, accentColor, accentGlow, connectedLabel, stats, comingSoon, handleMode, handleValue, onHandleChange, onGenerate, generating, locked }: {
  name: string; description: string; connected: boolean; onConnect: () => void;
  icon: React.ReactNode; accentColor: string; accentGlow: string;
  connectedLabel: string; stats?: ConnectedStats | null; comingSoon?: boolean;
  // handle-mode (TikTok/Instagram): no OAuth — type a handle + Generate.
  handleMode?: boolean; handleValue?: string; onHandleChange?: (v: string) => void; onGenerate?: () => void; generating?: boolean;
  // locked: avatar upload in flight — connecting navigates away (window.location.href)
  // and would abort the upload mid-PUT, losing the image (avatar bug fix #1)
  locked?: boolean;
}) {
  return (
    <div style={{
      background: connected ? "rgba(61,220,151,0.04)" : "var(--bg-2)",
      border: connected ? "1px solid rgba(61,220,151,0.2)" : "1px solid var(--line-2)",
      borderRadius: 12, overflow: "hidden", transition: "border-color 0.15s",
    }}>
      <div style={{ padding: "14px 16px", display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{
          width: 40, height: 40, borderRadius: 10, flexShrink: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: connected ? "rgba(61,220,151,0.1)" : "var(--bg-3)",
          border: connected ? "1px solid rgba(61,220,151,0.25)" : "1px solid var(--line-2)",
          color: connected ? "var(--up)" : accentColor,
        }}>
          {icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 3 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink-0)" }}>{name}</span>
            {connected && (
              <span style={{ fontSize: 9, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em", padding: "2px 7px", borderRadius: 999, background: "rgba(61,220,151,0.12)", color: "var(--up)", fontFamily: "var(--font-mono)" }}>Connected</span>
            )}
            {!connected && comingSoon && (
              <span style={{ fontSize: 9, fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.1em", padding: "2px 7px", borderRadius: 999, background: "rgba(251,191,36,0.1)", color: "#fbbf24", fontFamily: "var(--font-mono)" }}>Soon</span>
            )}
          </div>
          <p style={{ fontSize: 11, color: connected ? "rgba(61,220,151,0.6)" : "var(--ink-3)", margin: 0 }}>
            {connected ? connectedLabel : description}
          </p>
        </div>
        {connected ? (
          <div style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(61,220,151,0.12)", border: "1px solid rgba(61,220,151,0.25)" }}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="var(--up)" strokeWidth="2.5">
              <polyline points="1.5,6 4.5,9 10.5,3"/>
            </svg>
          </div>
        ) : handleMode ? null : (
          <button
            onClick={comingSoon || locked ? undefined : onConnect}
            disabled={comingSoon || locked}
            style={{
              flexShrink: 0, padding: "8px 16px", borderRadius: 8, fontSize: 12, fontWeight: 800,
              cursor: comingSoon || locked ? "not-allowed" : "pointer", opacity: comingSoon ? 0.4 : locked ? 0.5 : 1,
              background: `${accentColor}18`, border: `1px solid ${accentColor}30`, color: accentColor,
              transition: "all 0.15s",
            }}
          >
            Connect
          </button>
        )}
      </div>
      {!connected && handleMode && (
        <div style={{ padding: "0 16px 14px", display: "flex", gap: 8 }}>
          <input value={handleValue ?? ""} onChange={(e) => onHandleChange?.(e.target.value)} placeholder="@handle" disabled={generating}
            style={{ flex: 1, background: "var(--bg-3)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "9px 12px", fontSize: 13, color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-mono)" }} />
          <button onClick={onGenerate} disabled={generating || !(handleValue ?? "").trim()}
            style={{ flexShrink: 0, padding: "9px 16px", borderRadius: 8, fontSize: 12, fontWeight: 800, cursor: generating ? "wait" : "pointer", opacity: generating || !(handleValue ?? "").trim() ? 0.5 : 1, background: `${accentColor}18`, border: `1px solid ${accentColor}30`, color: accentColor }}>
            {generating ? "Generating…" : "Generate"}
          </button>
        </div>
      )}
      {connected && stats && (
        <div style={{ padding: "0 16px 14px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div style={{ background: "rgba(61,220,151,0.05)", border: "1px solid rgba(61,220,151,0.12)", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10 }}>
            <span className="material-symbols-outlined" style={{ fontSize: 14, color: "var(--up)" }}>group</span>
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(61,220,151,0.5)", fontFamily: "var(--font-mono)" }}>
                {stats.platform === "YOUTUBE" ? "Subscribers" : "Followers"}
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--up)" }}>{formatStat(stats.subscribers)}</div>
            </div>
          </div>
          <div style={{ background: "rgba(210,255,58,0.05)", border: "1px solid rgba(210,255,58,0.12)", borderRadius: 8, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10 }}>
            <span className="material-symbols-outlined" style={{ fontSize: 14, color: "var(--lime)" }}>trending_up</span>
            <div>
              <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "rgba(210,255,58,0.45)", fontFamily: "var(--font-mono)" }}>Engagement</div>
              <div style={{ fontSize: 14, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)" }}>{(stats.engagementRate * 100).toFixed(2)}%</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Step2Content() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [youtubeConnected, setYoutubeConnected] = useState(false);
  const [xConnected, setXConnected] = useState(false);
  const [tiktokConnected, setTiktokConnected] = useState(false);
  const [igConnected, setIgConnected] = useState(false);
  const [connectedStats, setConnectedStats] = useState<ConnectedStats | null>(null);
  const [tiktokHandle, setTiktokHandle] = useState("");
  const [igHandle, setIgHandle] = useState("");
  const [genPlatform, setGenPlatform] = useState<"tiktok" | "instagram" | null>(null);
  const [genError, setGenError] = useState("");
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ytRevenueCents, setYtRevenueCents] = useState<number | null>(null);
  const [extraRevenue, setExtraRevenue] = useState("");
  const [proofFiles, setProofFiles] = useState<{ name: string; publicUrl: string }[]>([]);
  const [proofUploadState, setProofUploadState] = useState<"idle" | "uploading" | "error">("idle");
  const [proofUploadError, setProofUploadError] = useState("");
  const [revenueSaving, setRevenueSaving] = useState(false);
  const [revenueSaved, setRevenueSaved] = useState(false);
  const proofInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = localStorage.getItem("onboarding");
    if (!stored) { router.push("/creator-onboarding/step-1"); return; }
    let data: any;
    try { data = JSON.parse(stored); } catch { router.push("/creator-onboarding/step-1"); return; }
    setOnboarding(data);
    const status = searchParams?.get("status");
    if (data.handle) {
      api.getCreator(data.handle).then((creator) => {
        const platforms = (creator.metrics ?? []).map((m: any) => m.platform);
        setYoutubeConnected(platforms.includes("YOUTUBE"));
        setXConnected(platforms.includes("TWITTER"));
        setTiktokConnected(platforms.includes("TIKTOK") || !!creator.tiktokOpenId);
        setIgConnected(platforms.includes("INSTAGRAM"));
        const ytMetrics = (creator.metrics ?? []).find((m: any) => m.platform === "YOUTUBE");
        setYtRevenueCents(ytMetrics?.estimatedRevenueUsd != null ? Math.round(Number(ytMetrics.estimatedRevenueUsd) * 100) : 0);
        if (creator.declaredMonthlyRevenueCents) {
          const totalCents = Number(creator.declaredMonthlyRevenueCents);
          const ytCents = ytMetrics?.estimatedRevenueUsd != null ? Math.round(Number(ytMetrics.estimatedRevenueUsd) * 100) : 0;
          const extra = totalCents - ytCents;
          if (extra > 0) setExtraRevenue(String(Math.round(extra / 100)));
        }
        if (creator.avatarUrl) { setAvatarPreview(creator.avatarUrl); setUploadState("done"); }
        if (creator.revenueProofUrls?.length) {
          setProofFiles((creator.revenueProofUrls as string[]).map((url: string) => ({ name: url.split("/").pop() || "file", publicUrl: url })));
        }
        const flashPlatform = status === "x_success" ? "TWITTER" : status === "tiktok_success" ? "TIKTOK" : status === "success" ? "YOUTUBE" : null;
        if (flashPlatform) {
          const latest = (creator.metrics ?? []).find((m: any) => m.platform === flashPlatform);
          if (latest) setConnectedStats({ subscribers: Number(latest.subscribers), engagementRate: latest.engagementRate, platform: flashPlatform as any });
        }
      }).catch(() => {
        if (status === "success") setYoutubeConnected(true);
        if (status === "x_success") setXConnected(true);
        if (status === "tiktok_success") setTiktokConnected(true);
        setYtRevenueCents(0);
      });
    } else {
      if (status === "success") setYoutubeConnected(true);
      if (status === "x_success") setXConnected(true);
      if (status === "tiktok_success") setTiktokConnected(true);
      setYtRevenueCents(0);
    }
  }, [router, searchParams]);

  const handleFileSelect = useCallback(async (file: File) => {
    const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!ALLOWED.has(file.type)) { setUploadError("Please select a JPG, PNG, or WebP image."); return; }
    if (file.size > 10 * 1024 * 1024) { setUploadError("Image must be under 10 MB."); return; }
    setUploadError(""); setUploadState("uploading");
    const reader = new FileReader();
    reader.onload = (e) => setAvatarPreview(e.target?.result as string);
    reader.readAsDataURL(file);
    try { await api.uploadAvatar(file); setUploadState("done"); }
    catch (err: any) { setUploadState("error"); setUploadError(err.message || "Upload failed."); }
  }, []);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) { const f = e.target.files?.[0]; if (f) handleFileSelect(f); e.target.value = ""; }
  function onDrop(e: React.DragEvent) { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) handleFileSelect(f); }

  async function handleProofFileSelect(file: File) {
    const ALLOWED = new Set(["application/pdf","image/jpeg","image/png","image/webp"]);
    if (!ALLOWED.has(file.type)) { setProofUploadError("PDF, JPG, PNG, or WebP only."); return; }
    if (file.size > 10 * 1024 * 1024) { setProofUploadError("File must be under 10 MB."); return; }
    if (!onboarding?.creatorId) return;
    setProofUploadError(""); setProofUploadState("uploading");
    try {
      const { uploadUrl, publicUrl } = await api.getRevenueProofUploadUrl(onboarding.creatorId, file.type);
      const res = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
      setProofFiles((prev) => [...prev, { name: file.name, publicUrl }]);
      setProofUploadState("idle"); setRevenueSaved(false);
    } catch (err: any) { setProofUploadState("error"); setProofUploadError(err.message || "Upload failed."); }
  }

  function onProofFileChange(e: React.ChangeEvent<HTMLInputElement>) { const f = e.target.files?.[0]; if (f) handleProofFileSelect(f); e.target.value = ""; }
  function removeProofFile(idx: number) { setProofFiles((prev) => prev.filter((_, i) => i !== idx)); setRevenueSaved(false); }

  async function handleSaveRevenue() {
    if (!onboarding?.creatorId) return;
    setRevenueSaving(true);
    const ytCents = ytRevenueCents ?? 0;
    const extraCents = Math.round((parseFloat(extraRevenue) || 0) * 100);
    try {
      await api.saveRevenue(onboarding.creatorId, ytCents + extraCents, proofFiles.map((f) => f.publicUrl));
      setRevenueSaved(true);
    } catch (err: any) { setProofUploadError(err.message || "Save failed."); }
    finally { setRevenueSaving(false); }
  }

  // Navigating away (full-page OAuth redirect) while the avatar is still uploading
  // aborts the PUT/PATCH mid-flight → avatarUrl never persists (avatar bug fix #1).
  const uploading = uploadState === "uploading";
  function handleConnectYouTube() { if (uploading || !onboarding?.creatorId) return; const t = typeof window !== "undefined" ? localStorage.getItem("jwt_token") : null; window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-youtube${t ? `?token=${encodeURIComponent(t)}` : ""}`; }
  function handleConnectX() { if (uploading || !onboarding?.creatorId) return; const t = typeof window !== "undefined" ? localStorage.getItem("jwt_token") : null; window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-x${t ? `?token=${encodeURIComponent(t)}` : ""}`; }
  async function handleGenerate(platform: "tiktok" | "instagram") {
    if (uploading || !onboarding?.creatorId) return;
    const handle = (platform === "tiktok" ? tiktokHandle : igHandle).trim();
    if (!handle) return;
    setGenPlatform(platform); setGenError("");
    try {
      const r = await api.connectHandle(onboarding.creatorId, platform, handle);
      if (platform === "tiktok") setTiktokConnected(true); else setIgConnected(true);
      setConnectedStats({ subscribers: r.subscribers, engagementRate: r.engagementRate, platform: platform === "tiktok" ? "TIKTOK" : "INSTAGRAM" });
    } catch (e: any) { setGenError(e.message || "Could not fetch that profile — check the handle."); }
    finally { setGenPlatform(null); }
  }
  function handleNext() { if (uploading) return; router.push("/creator-onboarding/step-3"); }

  const atLeastOneConnected = youtubeConnected || xConnected || tiktokConnected || igConnected;
  const ytRevenueUsd = ytRevenueCents !== null ? ytRevenueCents / 100 : null;
  const extraRevenueNum = parseFloat(extraRevenue) || 0;
  const totalRevenueUsd = (ytRevenueUsd ?? 0) + extraRevenueNum;

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
        <OnboardingProgressBar currentStep={2} />

        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Creator Onboarding — Step 2 of 4
          </div>
          <h1 style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Connect your{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>socials.</em>
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10 }}>Link your platforms to auto-import your stats</p>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

          {/* Avatar */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <PanelHeader title="Profile Picture" badge="Optional" />
            <div style={{ padding: "20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    flexShrink: 0, width: 72, height: 72, borderRadius: "50%", cursor: "pointer", position: "relative",
                    padding: 2,
                    background: uploadState === "done" ? "linear-gradient(135deg, var(--lime), #8B5CF6)" : "linear-gradient(135deg, rgba(210,255,58,0.2), rgba(139,92,246,0.2))",
                  }}
                >
                  <div style={{ width: "100%", height: "100%", borderRadius: "50%", overflow: "hidden", background: "var(--bg-0)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Avatar" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--ink-3)" strokeWidth="1.5">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                      </svg>
                    )}
                  </div>
                  {uploadState === "uploading" && (
                    <div style={{ position: "absolute", inset: 2, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(7,8,10,0.8)" }}>
                      <div style={{ width: 18, height: 18, border: "2px solid var(--line-2)", borderTopColor: "var(--lime)", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
                    </div>
                  )}
                  {uploadState === "done" && (
                    <div style={{ position: "absolute", bottom: 0, right: 0, width: 18, height: 18, borderRadius: "50%", background: "var(--up)", border: "2px solid var(--bg-0)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="#000" strokeWidth="2.5"><polyline points="1.5,6 4.5,9 10.5,3"/></svg>
                    </div>
                  )}
                </div>
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  style={{
                    flex: 1, borderRadius: 10, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4,
                    padding: "20px 16px", cursor: "pointer",
                    background: dragOver ? "rgba(210,255,58,0.04)" : "var(--bg-2)",
                    border: `1px dashed ${dragOver ? "rgba(210,255,58,0.4)" : uploadState === "done" ? "rgba(61,220,151,0.3)" : uploadState === "error" ? "rgba(255,90,106,0.3)" : "var(--line-2)"}`,
                    transition: "all 0.2s",
                  }}
                >
                  {uploadState === "uploading" ? (
                    <span style={{ fontSize: 12, color: "var(--lime)" }}>Uploading…</span>
                  ) : uploadState === "done" ? (
                    <>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--up)" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
                      <span style={{ fontSize: 12, fontWeight: 600, color: "var(--up)" }}>Uploaded!</span>
                      <span style={{ fontSize: 10, color: "var(--ink-3)" }} onClick={(e) => { e.stopPropagation(); setAvatarPreview(null); setUploadState("idle"); setUploadError(""); }}>Click to change</span>
                    </>
                  ) : (
                    <>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ink-3)" strokeWidth="1.5">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                      </svg>
                      <span style={{ fontSize: 12, color: "var(--ink-2)" }}>Drop or <span style={{ color: "var(--lime)" }}>click to upload</span></span>
                      <span style={{ fontSize: 10, color: "var(--ink-3)" }}>JPG, PNG, WebP · max 10 MB</span>
                    </>
                  )}
                </div>
                <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={onFileChange} />
              </div>
              {uploadError && <p style={{ fontSize: 11, color: "var(--down)", marginTop: 8 }}>{uploadError}</p>}
            </div>
          </div>

          {/* Socials */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <PanelHeader title="Social Verification" badge="Min. 1 required" />
            <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 20, flexWrap: "wrap", padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10 }}>
                {[{ icon: "group", label: "Followers / Subscribers" }, { icon: "trending_up", label: "Revenue data" }, { icon: "bar_chart", label: "Engagement rate" }].map(({ icon, label }) => (
                  <div key={label} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 14, color: "var(--lime)" }}>{icon}</span>
                    <span style={{ fontSize: 11, color: "var(--ink-2)" }}>{label}</span>
                  </div>
                ))}
              </div>

              <PlatformCard name="YouTube" description="Subscribers, views, revenue & CPM" connected={youtubeConnected} onConnect={handleConnectYouTube} locked={uploading}
                icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/></svg>}
                accentColor="#FF0000" accentGlow="rgba(255,0,0,0.2)" connectedLabel="YouTube connected — analytics synced"
                stats={youtubeConnected && connectedStats?.platform === "YOUTUBE" ? connectedStats : null}
              />
              <PlatformCard name="X / Twitter" description="Followers, engagement & tweet reach" connected={xConnected} onConnect={handleConnectX} locked={uploading}
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>}
                accentColor="#E7E9EA" accentGlow="rgba(231,233,234,0.1)" connectedLabel="X / Twitter connected — metrics synced"
                stats={xConnected && connectedStats?.platform === "TWITTER" ? connectedStats : null}
              />
              <PlatformCard name="TikTok" description="Enter your @handle — we pull public stats" connected={tiktokConnected} onConnect={() => {}} locked={uploading}
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V9.15a8.19 8.19 0 004.79 1.54V7.24a4.85 4.85 0 01-1.02-.55z"/></svg>}
                accentColor="#FF0050" accentGlow="rgba(255,0,80,0.15)" connectedLabel="TikTok linked — stats imported"
                stats={tiktokConnected && connectedStats?.platform === "TIKTOK" ? connectedStats : null}
                handleMode handleValue={tiktokHandle} onHandleChange={setTiktokHandle} onGenerate={() => handleGenerate("tiktok")} generating={genPlatform === "tiktok"}
              />
              <PlatformCard name="Instagram" description="Enter your @handle — we pull public stats" connected={igConnected} onConnect={() => {}} locked={uploading}
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg>}
                accentColor="#E1306C" accentGlow="rgba(225,48,108,0.15)" connectedLabel="Instagram linked — stats imported"
                stats={igConnected && connectedStats?.platform === "INSTAGRAM" ? connectedStats : null}
                handleMode handleValue={igHandle} onHandleChange={setIgHandle} onGenerate={() => handleGenerate("instagram")} generating={genPlatform === "instagram"}
              />
              {uploading && (
                <p style={{ fontSize: 11, color: "var(--lime)", textAlign: "center", margin: 0 }}>
                  Profile picture is still uploading — connecting unlocks in a moment…
                </p>
              )}
              {genError && <p style={{ fontSize: 11, color: "var(--down)", textAlign: "center", margin: 0 }}>{genError}</p>}
              <p style={{ fontSize: 10, color: "var(--ink-3)", textAlign: "center", lineHeight: 1.6, margin: 0 }}>
                <strong style={{ color: "var(--ink-2)" }}>Why connect?</strong> We read <strong style={{ color: "var(--ink-2)" }}>public profile data only</strong> to confirm you own the account and show your verified stats + Klout Score on your own profile. YouTube &amp; X use official OAuth; TikTok &amp; Instagram use your public handle. <strong style={{ color: "var(--ink-2)" }}>We never post, message, or change anything.</strong>
              </p>
            </div>
          </div>

          {/* Revenue */}
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <PanelHeader title="Monthly Revenue" badge="Optional" />
            <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: 18 }}>
              <p style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.6, margin: 0 }}>Revenue data is used to calculate your valuation and IPO price. All figures are kept private until admin-verified.</p>

              <div>
                <label style={labelStyle}>YouTube Estimated Revenue</label>
                <div style={{ background: "rgba(255,0,0,0.04)", border: "1px solid rgba(255,0,0,0.12)", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="#FF0000" opacity={0.7}><path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/></svg>
                  <span style={{ flex: 1, fontSize: 14, color: "var(--ink-0)", fontFamily: "var(--font-mono)" }}>
                    {ytRevenueCents === null ? <span style={{ color: "var(--ink-3)" }}>Connect YouTube to auto-detect…</span> : (
                      <>${(ytRevenueCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}<span style={{ color: "var(--ink-3)", fontSize: 11, marginLeft: 6 }}>/ month — from YouTube Analytics</span></>
                    )}
                  </span>
                  <span style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", padding: "2px 8px", borderRadius: 999, background: "var(--bg-3)", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Auto</span>
                </div>
              </div>

              <div>
                <label style={labelStyle}>Additional Monthly Income</label>
                <div style={{ position: "relative" }}>
                  <span style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 14 }}>$</span>
                  <input type="number" min="0" step="1" value={extraRevenue} onChange={(e) => { setExtraRevenue(e.target.value); setRevenueSaved(false); }} placeholder="0"
                    style={{ ...inputStyle, paddingLeft: 32, paddingRight: 70 }}
                    onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                    onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                  />
                  <span style={{ position: "absolute", right: 16, top: "50%", transform: "translateY(-50%)", fontSize: 10, color: "var(--ink-3)" }}>/ month</span>
                </div>
                <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>Brand deals, Patreon, sponsorships, etc.</p>
              </div>

              {(ytRevenueCents !== null || extraRevenueNum > 0) && (
                <div style={{ background: "rgba(210,255,58,0.03)", border: "1px solid rgba(210,255,58,0.1)", borderRadius: 10, padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>Total Declared</span>
                  <span style={{ fontSize: 16, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)" }}>
                    ${totalRevenueUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span style={{ fontSize: 10, fontWeight: 400, color: "var(--ink-3)", marginLeft: 4 }}>/ month</span>
                  </span>
                </div>
              )}

              <div>
                <label style={labelStyle}>Revenue Proofs</label>
                <p style={{ fontSize: 11, color: "var(--ink-3)", marginBottom: 12 }}>Upload screenshots or PDFs from AdSense, brand deal contracts, Patreon exports, etc.</p>
                {proofFiles.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                    {proofFiles.map((f, i) => (
                      <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", background: "rgba(61,220,151,0.04)", border: "1px solid rgba(61,220,151,0.15)", borderRadius: 8 }}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--up)" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                        <span style={{ fontSize: 11, color: "var(--ink-1)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                        <button onClick={() => removeProofFile(i)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-3)", fontSize: 12 }}>✕</button>
                      </div>
                    ))}
                  </div>
                )}
                <button onClick={() => proofInputRef.current?.click()} disabled={proofUploadState === "uploading"}
                  style={{ width: "100%", padding: "12px", borderRadius: 10, background: "var(--bg-2)", border: "1px dashed var(--line-2)", color: "var(--ink-2)", fontSize: 12, fontWeight: 700, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, opacity: proofUploadState === "uploading" ? 0.4 : 1 }}>
                  {proofUploadState === "uploading" ? (
                    <><div style={{ width: 12, height: 12, border: "2px solid var(--line-2)", borderTopColor: "var(--lime)", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />Uploading…</>
                  ) : (
                    <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>Upload proof file</>
                  )}
                </button>
                <input ref={proofInputRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" style={{ display: "none" }} onChange={onProofFileChange} />
                {proofUploadError && <p style={{ fontSize: 11, color: "var(--down)", marginTop: 6 }}>{proofUploadError}</p>}
                <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 8, textAlign: "center" }}>PDF, JPG, PNG, WebP · max 10 MB · stored securely</p>
              </div>

              <button onClick={handleSaveRevenue} disabled={revenueSaving || ytRevenueCents === null}
                style={{
                  width: "100%", padding: "12px", borderRadius: 10, fontSize: 14, fontWeight: 700,
                  cursor: revenueSaving || ytRevenueCents === null ? "not-allowed" : "pointer",
                  opacity: revenueSaving || ytRevenueCents === null ? 0.3 : 1,
                  background: revenueSaved ? "rgba(61,220,151,0.08)" : "rgba(210,255,58,0.07)",
                  border: revenueSaved ? "1px solid rgba(61,220,151,0.25)" : "1px solid rgba(210,255,58,0.2)",
                  color: revenueSaved ? "var(--up)" : "var(--lime)",
                  display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
                }}>
                {revenueSaving ? <><div style={{ width: 12, height: 12, border: "2px solid currentColor", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />Saving…</>
                  : revenueSaved ? <><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1.5,6 4.5,9 10.5,3"/></svg>Saved</>
                  : "Save Revenue Info"}
              </button>
            </div>
          </div>

          {/* Nav */}
          <div style={{ display: "flex", gap: 12 }}>
            <button onClick={() => router.push("/creator-onboarding/step-1")}
              style={{ flex: 1, padding: "13px", borderRadius: 10, background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-2)", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
              ← Back
            </button>
            <button onClick={handleNext} disabled={!atLeastOneConnected || uploading}
              style={{ flex: 1, padding: "13px", borderRadius: 10, fontSize: 14, fontWeight: 800, cursor: atLeastOneConnected && !uploading ? "pointer" : "not-allowed", background: atLeastOneConnected && !uploading ? "var(--lime)" : "var(--bg-3)", color: atLeastOneConnected && !uploading ? "#07080a" : "var(--ink-3)", border: "none", opacity: atLeastOneConnected && !uploading ? 1 : 0.4 }}>
              {uploading ? "Uploading picture…" : "Continue to Step 3 →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OnboardingStep2() {
  return (
    <Suspense fallback={
      <div style={{ background: "var(--bg-0)", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 32, height: 32, border: "2px solid var(--line-2)", borderTopColor: "var(--lime)", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} />
      </div>
    }>
      <Step2Content />
    </Suspense>
  );
}
