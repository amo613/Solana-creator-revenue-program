"use client";

import { Suspense, useState, useEffect, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";
import * as api from "@/lib/api";

type UploadState = "idle" | "uploading" | "done" | "error";

function Step2Content() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [onboarding, setOnboarding] = useState<any>(null);
  const [connected, setConnected] = useState(false);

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

    if (searchParams?.get("status") === "success") {
      setConnected(true);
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

    // FileReader for CSP-safe data: URI preview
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

  function handleNext() {
    router.push("/creator-onboarding/step-3");
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={2} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Connect Socials</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 2 of 4 — Link your YouTube to auto-import your stats</p>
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

                {/* Uploading spinner */}
                {uploadState === "uploading" && (
                  <div className="absolute inset-[2px] rounded-full flex items-center justify-center" style={{ background: "rgba(10,10,20,0.8)" }}>
                    <svg className="animate-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00f2ff" strokeWidth="2.5">
                      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                    </svg>
                  </div>
                )}

                {/* Done checkmark */}
                {uploadState === "done" && (
                  <div
                    className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#0a0a14]"
                    style={{ background: "#00ff88", boxShadow: "0 0 8px #00ff88" }}
                  >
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
                  border: `1px dashed ${
                    dragOver
                      ? "rgba(0,242,255,0.45)"
                      : uploadState === "done"
                      ? "rgba(0,255,136,0.3)"
                      : uploadState === "error"
                      ? "rgba(239,68,68,0.3)"
                      : "rgba(255,255,255,0.08)"
                  }`,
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
                    <span
                      className="text-[10px] text-white/25 hover:text-white/45 transition-colors"
                      onClick={(e) => { e.stopPropagation(); setAvatarPreview(null); setUploadState("idle"); setUploadError(""); }}
                    >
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
                    <span className="text-[11px] text-white/30">
                      Drop image or <span className="text-cyan-400/70">click to upload</span>
                    </span>
                    <span className="text-[9px] text-white/18">JPG, PNG, WebP · max 10 MB</span>
                  </>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={onFileChange}
              />
            </div>

            {uploadError && (
              <p className="text-[11px] text-red-400 mt-3 ml-1">{uploadError}</p>
            )}
          </div>
        </div>

        {/* ── YouTube / Social Connect Panel ──────────────────────────────────── */}
        <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
          {/* Panel header */}
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
            <span className="font-bold text-base text-white tracking-tight">Social Verification</span>
          </div>

          <div className="p-6 space-y-6">
            {connected ? (
              /* Connected state */
              <div className="text-center py-6">
                <div
                  className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
                  style={{ background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", boxShadow: "0 0 24px rgba(0,255,136,0.15)" }}
                >
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                    <path d="M5 13l4 4L19 7" stroke="#00ff88" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <h2 className="text-xl font-black text-white mb-2">YouTube Connected!</h2>
                <p className="text-white/40 text-sm">Your analytics have been successfully synced.</p>

                {/* Stats preview */}
                <div className="grid grid-cols-3 gap-3 mt-6">
                  {["Subscribers", "Avg Views", "Engagement"].map((label) => (
                    <div key={label} className="rounded-xl px-3 py-3 text-center"
                      style={{ background: "rgba(0,255,136,0.04)", border: "1px solid rgba(0,255,136,0.1)" }}>
                      <div className="text-[9px] font-bold uppercase tracking-widest mb-1" style={{ color: "rgba(0,255,136,0.5)" }}>{label}</div>
                      <div className="text-sm font-mono font-semibold text-white">Synced</div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* Connect state */
              <div className="space-y-5">
                {/* What we use it for */}
                <div className="rounded-xl p-4 space-y-2.5" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)" }}>
                  <div className="text-[10px] font-bold uppercase tracking-widest text-white/25 mb-3">What we import</div>
                  {[
                    { icon: "group", label: "Subscriber count", desc: "Used for audience valuation" },
                    { icon: "play_circle", label: "Average monthly views", desc: "Determines influence score" },
                    { icon: "trending_up", label: "Revenue data", desc: "Basis for your IPO valuation" },
                  ].map(({ icon, label, desc }) => (
                    <div key={label} className="flex items-start gap-3">
                      <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5"
                        style={{ background: "rgba(0,242,255,0.08)", border: "1px solid rgba(0,242,255,0.15)" }}>
                        <span className="material-symbols-outlined text-sm" style={{ fontFamily: "Material Symbols Outlined", color: "#00f2ff", fontSize: "14px" }}>{icon}</span>
                      </div>
                      <div>
                        <div className="text-sm text-white/70 font-medium">{label}</div>
                        <div className="text-[11px] text-white/30">{desc}</div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* YouTube connect button */}
                <button
                  onClick={handleConnectYouTube}
                  className="w-full py-4 rounded-xl font-black text-white text-sm tracking-wide transition-all flex items-center justify-center gap-3"
                  style={{
                    background: "linear-gradient(135deg, rgba(255,0,0,0.8), rgba(200,0,0,0.9))",
                    border: "1px solid rgba(255,80,80,0.3)",
                    boxShadow: "0 0 20px rgba(255,0,0,0.2)",
                  }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = "0 0 30px rgba(255,0,0,0.35)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.boxShadow = "0 0 20px rgba(255,0,0,0.2)"; }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="white">
                    <path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/>
                  </svg>
                  Connect YouTube Account
                </button>

                <p className="text-[10px] text-white/20 text-center">
                  Read-only access via official YouTube Data API v3 · We never post on your behalf
                </p>
              </div>
            )}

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
                disabled={!connected}
                className="flex-1 py-3 rounded-xl font-black text-sm tracking-wide transition-all disabled:opacity-30 disabled:cursor-not-allowed"
                style={{
                  background: connected ? "linear-gradient(135deg, #8B5CF6, #00f2ff)" : "rgba(255,255,255,0.05)",
                  color: connected ? "#000" : "rgba(255,255,255,0.3)",
                  boxShadow: connected ? "0 0 20px rgba(139,92,246,0.35)" : "none",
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
