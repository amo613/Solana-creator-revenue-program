"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";
import * as api from "@/lib/api";

type UploadState = "idle" | "uploading" | "done" | "error";

interface ConnectedStats {
  subscribers: number;
  engagementRate: number;
  platform: "YOUTUBE" | "TWITTER" | "TIKTOK";
}

function formatStat(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

function Step2Content() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [youtubeConnected, setYoutubeConnected] = useState(false);
  const [xConnected, setXConnected] = useState(false);
  const [tiktokConnected, setTiktokConnected] = useState(false);
  const [connectedStats, setConnectedStats] = useState<ConnectedStats | null>(null);

  // Avatar state
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const stored = localStorage.getItem("onboarding");
    if (!stored) {
      router.push("/creator-onboarding/step-1");
      return;
    }
    let data: any;
    try {
      data = JSON.parse(stored);
    } catch {
      router.push("/creator-onboarding/step-1");
      return;
    }
    setOnboarding(data);

    const status = searchParams?.get("status");

    // Always fetch creator to determine which platforms are connected
    if (data.handle) {
      api.getCreator(data.handle)
        .then((creator) => {
          const platforms = (creator.metrics ?? []).map((m: any) => m.platform);
          const hasYouTube = platforms.includes("YOUTUBE");
          const hasTwitter = platforms.includes("TWITTER");
          const hasTikTok = platforms.includes("TIKTOK");

          setYoutubeConnected(hasYouTube);
          setXConnected(hasTwitter);
          setTiktokConnected(hasTikTok || !!creator.tiktokOpenId);

          // Stats flash for the platform just connected
          const flashPlatform =
            status === "x_success" ? "TWITTER" :
            status === "tiktok_success" ? "TIKTOK" :
            status === "success" ? "YOUTUBE" : null;
          if (flashPlatform) {
            const latest = (creator.metrics ?? []).find((m: any) => m.platform === flashPlatform);
            if (latest) {
              setConnectedStats({
                subscribers: Number(latest.subscribers),
                engagementRate: latest.engagementRate,
                platform: flashPlatform as "YOUTUBE" | "TWITTER" | "TIKTOK",
              });
            }
          }
        })
        .catch(() => {
          // Fallback: use status param only
          if (status === "success") setYoutubeConnected(true);
          if (status === "x_success") setXConnected(true);
          if (status === "tiktok_success") setTiktokConnected(true);
        });
    } else {
      if (status === "success") setYoutubeConnected(true);
      if (status === "x_success") setXConnected(true);
      if (status === "tiktok_success") setTiktokConnected(true);
    }
  }, [router, searchParams]);

  const handleFileSelect = useCallback(async (file: File) => {
    const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!ALLOWED_TYPES.has(file.type)) {
      setUploadError("Please select a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError("Image must be under 10 MB.");
      return;
    }

    setUploadError("");
    setUploadState("uploading");

    const reader = new FileReader();
    reader.onload = (e) => setAvatarPreview(e.target?.result as string);
    reader.readAsDataURL(file);

    try {
      await api.uploadAvatar(file);
      setUploadState("done");
    } catch (err: any) {
      setUploadState("error");
      setUploadError(err.message || "Upload failed. Please try again.");
    }
  }, []);

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleFileSelect(file);
    e.target.value = "";
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelect(file);
  }

  function handleConnectYouTube() {
    if (!onboarding?.creatorId) return;
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-youtube`;
  }

  function handleConnectX() {
    if (!onboarding?.creatorId) return;
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-x`;
  }

  function handleConnectTikTok() {
    if (!onboarding?.creatorId) return;
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${onboarding.creatorId}/connect-tiktok`;
  }

  function handleNext() {
    router.push("/creator-onboarding/step-3");
  }

  const atLeastOneConnected = youtubeConnected || xConnected || tiktokConnected;

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={2} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Connect Socials</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 2 of 4 — Link your platforms to auto-import your stats</p>
      </div>

      <div className="space-y-4">
        {/* ── Avatar Upload Panel ────────────────────────────────────────────── */}
        <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(139,92,246,0.12)" }}>
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
            <span className="font-bold text-base text-white tracking-tight">Profile Picture</span>
            <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-white/20">Optional</span>
          </div>

          <div className="p-6">
            <div className="flex items-center gap-5">
              {/* Avatar ring preview */}
              <div
                className="flex-shrink-0 w-20 h-20 rounded-full p-[2px] relative cursor-pointer"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: uploadState === "done"
                    ? "linear-gradient(135deg, #00f2ff, #8B5CF6)"
                    : "linear-gradient(135deg, rgba(139,92,246,0.25), rgba(0,242,255,0.25))",
                  boxShadow: uploadState === "done" ? "0 0 20px rgba(0,242,255,0.3)" : "none",
                  transition: "box-shadow 0.3s",
                }}
              >
                <div className="w-full h-full rounded-full overflow-hidden bg-[#0a0a14] flex items-center justify-center">
                  {avatarPreview ? (
                    <img src={avatarPreview} alt="Avatar preview" className="w-full h-full object-cover" />
                  ) : (
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                      <circle cx="12" cy="7" r="4"/>
                    </svg>
                  )}
                </div>
                {uploadState === "uploading" && (
                  <div className="absolute inset-[2px] rounded-full flex items-center justify-center" style={{ background: "rgba(10,10,20,0.8)" }}>
                    <svg className="animate-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00f2ff" strokeWidth="2.5">
                      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                    </svg>
                  </div>
                )}
                {uploadState === "done" && (
                  <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#0a0a14]"
                    style={{ background: "#00ff88", boxShadow: "0 0 8px #00ff88" }}>
                    <svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="#000" strokeWidth="2.5">
                      <polyline points="1.5,6 4.5,9 10.5,3"/>
                    </svg>
                  </div>
                )}
              </div>

              {/* Drop zone */}
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                className="flex-1 rounded-xl flex flex-col items-center justify-center gap-1.5 py-5 cursor-pointer transition-all"
                style={{
                  background: dragOver ? "rgba(0,242,255,0.05)" : "rgba(255,255,255,0.02)",
                  border: `1px dashed ${dragOver ? "rgba(0,242,255,0.45)" : uploadState === "done" ? "rgba(0,255,136,0.3)" : uploadState === "error" ? "rgba(239,68,68,0.3)" : "rgba(255,255,255,0.08)"}`,
                  boxShadow: dragOver ? "0 0 20px rgba(0,242,255,0.08)" : "none",
                  transition: "all 0.2s",
                }}
              >
                {uploadState === "uploading" ? (
                  <span className="text-[11px] text-cyan-400 font-semibold">Uploading…</span>
                ) : uploadState === "done" ? (
                  <>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#00ff88" strokeWidth="2">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                    <span className="text-[11px] font-semibold" style={{ color: "#00ff88" }}>Uploaded!</span>
                    <span className="text-[10px] text-white/25 hover:text-white/45 transition-colors"
                      onClick={(e) => { e.stopPropagation(); setAvatarPreview(null); setUploadState("idle"); setUploadError(""); }}>
                      Click to change
                    </span>
                  </>
                ) : (
                  <>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                      <polyline points="17 8 12 3 7 8"/>
                      <line x1="12" y1="3" x2="12" y2="15"/>
                    </svg>
                    <span className="text-[11px] text-white/30">Drop image or <span className="text-cyan-400/70">click to upload</span></span>
                    <span className="text-[9px] text-white/18">JPG, PNG, WebP · max 10 MB</span>
                  </>
                )}
              </div>

              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onFileChange} />
            </div>
            {uploadError && <p className="text-[11px] text-red-400 mt-3 ml-1">{uploadError}</p>}
          </div>
        </div>

        {/* ── Social Platforms Panel ───────────────────────────────────────────── */}
        <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
            <span className="font-bold text-base text-white tracking-tight">Social Verification</span>
            <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-white/20">Min. 1 required</span>
          </div>

          <div className="p-5 space-y-3">
            {/* What we import — info row */}
            <div className="rounded-xl p-3.5 flex flex-wrap gap-x-5 gap-y-2" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.05)" }}>
              {[
                { icon: "group", label: "Followers / Subscribers" },
                { icon: "trending_up", label: "Revenue data" },
                { icon: "bar_chart", label: "Engagement rate" },
              ].map(({ icon, label }) => (
                <div key={label} className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-sm" style={{ color: "#00f2ff", fontSize: "14px" }}>{icon}</span>
                  <span className="text-[11px] text-white/40">{label}</span>
                </div>
              ))}
            </div>

            {/* ── YouTube Card ── */}
            <PlatformCard
              name="YouTube"
              description="Subscribers, views, revenue & CPM"
              connected={youtubeConnected}
              onConnect={handleConnectYouTube}
              icon={
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/>
                </svg>
              }
              accentColor="#FF0000"
              accentGlow="rgba(255,0,0,0.25)"
              connectedLabel="YouTube connected — analytics synced"
              stats={youtubeConnected && connectedStats?.platform === "YOUTUBE" ? connectedStats : null}
            />

            {/* ── X / Twitter Card ── */}
            <PlatformCard
              name="X / Twitter"
              description="Followers, engagement & tweet reach"
              connected={xConnected}
              onConnect={handleConnectX}
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                </svg>
              }
              accentColor="#E7E9EA"
              accentGlow="rgba(231,233,234,0.15)"
              connectedLabel="X / Twitter connected — metrics synced"
              stats={xConnected && connectedStats?.platform === "TWITTER" ? connectedStats : null}
            />

            {/* ── TikTok Card ── */}
            <PlatformCard
              name="TikTok"
              description="Followers, video views & engagement"
              connected={tiktokConnected}
              onConnect={handleConnectTikTok}
              icon={
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V9.15a8.19 8.19 0 004.79 1.54V7.24a4.85 4.85 0 01-1.02-.55z"/>
                </svg>
              }
              accentColor="#FF0050"
              accentGlow="rgba(255,0,80,0.2)"
              connectedLabel="TikTok connected — metrics synced"
              stats={tiktokConnected && connectedStats?.platform === "TIKTOK" ? connectedStats : null}
            />

            <p className="text-[10px] text-white/20 text-center pt-1">
              Read-only access via official APIs · We never post on your behalf
            </p>

            {/* Navigation */}
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => router.push("/creator-onboarding/step-1")}
                className="flex-1 py-3 rounded-xl font-bold text-sm text-white/50 transition-all"
                style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.15)"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(255,255,255,0.08)"; }}
              >
                ← Back
              </button>
              <button
                onClick={handleNext}
                disabled={!atLeastOneConnected}
                className="flex-1 py-3 rounded-xl font-black text-sm tracking-wide transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                style={{
                  background: atLeastOneConnected ? "linear-gradient(135deg, #8B5CF6, #00f2ff)" : "rgba(255,255,255,0.05)",
                  color: atLeastOneConnected ? "#000" : "rgba(255,255,255,0.3)",
                  boxShadow: atLeastOneConnected ? "0 0 20px rgba(139,92,246,0.35)" : "none",
                }}
              >
                Continue to Step 3 →
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Platform Card Component ───────────────────────────────────────────────────

function PlatformCard({
  name,
  description,
  connected,
  onConnect,
  icon,
  accentColor,
  accentGlow,
  connectedLabel,
  stats,
}: {
  name: string;
  description: string;
  connected: boolean;
  onConnect: () => void;
  icon: React.ReactNode;
  accentColor: string;
  accentGlow: string;
  connectedLabel: string;
  stats?: ConnectedStats | null;
}) {
  return (
    <div
      className="rounded-xl overflow-hidden transition-all"
      style={{
        background: connected ? "rgba(0,255,136,0.04)" : "rgba(255,255,255,0.03)",
        border: connected ? "1px solid rgba(0,255,136,0.2)" : "1px solid rgba(255,255,255,0.07)",
        boxShadow: connected ? "0 0 16px rgba(0,255,136,0.06)" : "none",
      }}
    >
      {/* Main row */}
      <div className="p-4 flex items-center gap-4">
        {/* Platform icon */}
        <div
          className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{
            background: connected ? "rgba(0,255,136,0.1)" : "rgba(255,255,255,0.06)",
            border: connected ? "1px solid rgba(0,255,136,0.25)" : "1px solid rgba(255,255,255,0.1)",
            color: connected ? "#00ff88" : accentColor,
          }}
        >
          {icon}
        </div>

        {/* Text */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-white">{name}</span>
            {connected && (
              <span
                className="text-[9px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded-full"
                style={{ background: "rgba(0,255,136,0.15)", color: "#00ff88" }}
              >
                Connected
              </span>
            )}
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: connected ? "rgba(0,255,136,0.6)" : "rgba(255,255,255,0.3)" }}>
            {connected ? connectedLabel : description}
          </p>
        </div>

        {/* Action */}
        {connected ? (
          <div
            className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(0,255,136,0.15)", border: "1px solid rgba(0,255,136,0.3)" }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#00ff88" strokeWidth="2.5">
              <polyline points="1.5,6 4.5,9 10.5,3"/>
            </svg>
          </div>
        ) : (
          <button
            onClick={onConnect}
            className="flex-shrink-0 px-4 py-2 rounded-lg text-[12px] font-black tracking-wide transition-all"
            style={{
              background: `linear-gradient(135deg, ${accentColor}22, ${accentColor}11)`,
              border: `1px solid ${accentColor}33`,
              color: accentColor,
              boxShadow: `0 0 12px ${accentGlow}`,
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = `0 0 20px ${accentGlow}`; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = `0 0 12px ${accentGlow}`; }}
          >
            Connect
          </button>
        )}
      </div>

      {/* Stats flash — shown only right after connect */}
      {connected && stats && (
        <div
          className="px-4 pb-4 grid grid-cols-2 gap-2"
        >
          <div
            className="rounded-lg px-3 py-2.5 flex items-center gap-2.5"
            style={{ background: "rgba(0,255,136,0.05)", border: "1px solid rgba(0,255,136,0.12)" }}
          >
            <span className="material-symbols-outlined text-sm flex-shrink-0" style={{ fontSize: "14px", color: "#00ff88", fontFamily: "Material Symbols Outlined" }}>group</span>
            <div>
              <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "rgba(0,255,136,0.45)" }}>
                {stats.platform === "YOUTUBE" ? "Subscribers" : "Followers"}
              </div>
              <div className="text-sm font-black font-mono" style={{ color: "#00ff88" }}>
                {formatStat(stats.subscribers)}
              </div>
            </div>
          </div>
          <div
            className="rounded-lg px-3 py-2.5 flex items-center gap-2.5"
            style={{ background: "rgba(0,242,255,0.05)", border: "1px solid rgba(0,242,255,0.12)" }}
          >
            <span className="material-symbols-outlined text-sm flex-shrink-0" style={{ fontSize: "14px", color: "#00f2ff", fontFamily: "Material Symbols Outlined" }}>trending_up</span>
            <div>
              <div className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "rgba(0,242,255,0.45)" }}>Engagement</div>
              <div className="text-sm font-black font-mono" style={{ color: "#00f2ff" }}>
                {(stats.engagementRate * 100).toFixed(2)}%
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OnboardingStep2() {
  return (
    <Suspense fallback={
      <div className="max-w-xl mx-auto px-4 py-10">
        <div className="glass-panel rounded-2xl p-8 animate-pulse border border-white/5">
          <div className="h-4 bg-white/10 rounded w-1/3 mb-4" />
          <div className="h-32 bg-white/5 rounded-xl" />
        </div>
      </div>
    }>
      <Step2Content />
    </Suspense>
  );
}
