"use client";

import { useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/lib/hooks";
import * as api from "@/lib/api";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";

export default function OnboardingStep1() {
  const router = useRouter();
  const { publicKey, connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [category, setCategory] = useState("Lifestyle");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleNext() {
    if (!handle || !displayName) {
      setError("Please fill in all fields");
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(handle)) {
      setError("Handle can only contain letters, numbers, and underscores");
      return;
    }
    if (!agreedToTerms) {
      setError("Please accept the Terms of Service and Privacy Policy to continue");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const creator = await api.initCreator({ handle, displayName, category });
      localStorage.setItem(
        "onboarding",
        JSON.stringify({ handle, displayName, creatorId: creator.id })
      );
      router.push("/creator-onboarding/step-2");
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <OnboardingProgressBar currentStep={1} />

      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-1 h-7 rounded-full" style={{ background: "linear-gradient(180deg, #8B5CF6, #00f2ff)", boxShadow: "0 0 12px rgba(139,92,246,0.5)" }} />
          <h1 className="text-2xl font-black tracking-tight logo-shimmer">Create Your Profile</h1>
        </div>
        <p className="text-white/35 text-sm ml-4">Step 1 of 4 — Set up your creator identity</p>
      </div>

      {!connected ? (
        <div className="glass-panel rounded-2xl text-center py-14" style={{ border: "1px solid rgba(0,242,255,0.12)" }}>
          <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
            style={{ background: "rgba(0,242,255,0.06)", border: "1px solid rgba(0,242,255,0.15)" }}>
            <span className="material-symbols-outlined text-3xl" style={{ fontFamily: "Material Symbols Outlined", color: "#00f2ff" }}>account_balance_wallet</span>
          </div>
          <p className="text-white/40 text-sm mb-1">Connect your Solana wallet to get started</p>
          <p className="text-white/20 text-xs">Your wallet is your identity on-chain</p>
        </div>
      ) : !authenticated ? (
        <div className="glass-panel rounded-2xl text-center py-14" style={{ border: "1px solid rgba(139,92,246,0.15)" }}>
          <div className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
            style={{ background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
            <span className="material-symbols-outlined text-3xl" style={{ fontFamily: "Material Symbols Outlined", color: "#8B5CF6" }}>shield_lock</span>
          </div>
          <p className="text-white/50 text-sm mb-5">Sign a message to authenticate your wallet</p>
          <button
            onClick={login}
            disabled={authLoading}
            className="btn-primary px-8 py-3 disabled:opacity-50"
          >
            {authLoading ? "Signing…" : "Sign & Authenticate"}
          </button>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden" style={{ border: "1px solid rgba(255,255,255,0.07)" }}>
          {/* Panel header */}
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2" style={{ background: "rgba(0,0,0,0.25)" }}>
            <div className="w-1.5 h-4 rounded-full" style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }} />
            <span className="font-bold text-base text-white tracking-tight">Identity Setup</span>
          </div>

          <div className="p-6 space-y-5">
            {/* Handle */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">
                Creator Handle
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-4 text-white/25 font-mono text-sm select-none">@</span>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => { setHandle(e.target.value); setError(""); }}
                  placeholder="mrbeast"
                  className="w-full rounded-xl pl-8 pr-4 py-3.5 text-sm font-mono text-white outline-none transition-all"
                  style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.08)" }}
                  onFocus={(e) => { e.target.style.borderColor = "rgba(139,92,246,0.5)"; e.target.style.boxShadow = "0 0 16px rgba(139,92,246,0.1)"; }}
                  onBlur={(e) => { e.target.style.borderColor = "rgba(255,255,255,0.08)"; e.target.style.boxShadow = "none"; }}
                />
              </div>
              <p className="text-[10px] text-white/20 mt-1.5 ml-1">Letters, numbers, underscores only</p>
            </div>

            {/* Display Name */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => { setDisplayName(e.target.value); setError(""); }}
                placeholder="MrBeast"
                className="w-full rounded-xl px-4 py-3.5 text-sm text-white outline-none transition-all"
                style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.08)" }}
                onFocus={(e) => { e.target.style.borderColor = "rgba(139,92,246,0.5)"; e.target.style.boxShadow = "0 0 16px rgba(139,92,246,0.1)"; }}
                onBlur={(e) => { e.target.style.borderColor = "rgba(255,255,255,0.08)"; e.target.style.boxShadow = "none"; }}
              />
            </div>

            {/* Category */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl px-4 py-3.5 text-sm text-white outline-none transition-all appearance-none cursor-pointer"
                style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.08)" }}
                onFocus={(e) => { e.target.style.borderColor = "rgba(139,92,246,0.5)"; e.target.style.boxShadow = "0 0 16px rgba(139,92,246,0.1)"; }}
                onBlur={(e) => { e.target.style.borderColor = "rgba(255,255,255,0.08)"; e.target.style.boxShadow = "none"; }}
              >
                {["Gaming", "Finance", "Lifestyle", "Fitness", "Music", "Education", "Tech", "Entertainment", "Beauty", "Food", "Travel", "Comedy", "News", "Science", "Art", "Other"].map((cat) => (
                  <option key={cat} value={cat} className="bg-[#0a0a14] text-white">{cat}</option>
                ))}
              </select>
              <p className="text-[10px] text-white/20 mt-1.5 ml-1">Choose the category that best describes your content</p>
            </div>

            {/* Wallet */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-white/30 mb-2">
                Wallet Address
              </label>
              <div
                className="rounded-xl px-4 py-3 font-mono text-xs text-white/40 break-all"
                style={{ background: "rgba(0,242,255,0.03)", border: "1px solid rgba(0,242,255,0.1)" }}
              >
                {publicKey?.toBase58()}
              </div>
            </div>

            {/* AGB / Privacy checkbox */}
            <label
              className="flex items-start gap-3 cursor-pointer group"
              onClick={() => { setAgreedToTerms((v) => !v); setError(""); }}
            >
              <div
                className="mt-0.5 w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center transition-all"
                style={{
                  background: agreedToTerms ? "rgba(139,92,246,0.25)" : "rgba(0,0,0,0.3)",
                  border: agreedToTerms ? "1.5px solid rgba(139,92,246,0.7)" : "1.5px solid rgba(255,255,255,0.12)",
                  boxShadow: agreedToTerms ? "0 0 10px rgba(139,92,246,0.2)" : "none",
                }}
              >
                {agreedToTerms && (
                  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="#8B5CF6" strokeWidth="2.5">
                    <polyline points="1.5,6 4.5,9 10.5,3"/>
                  </svg>
                )}
              </div>
              <span className="text-[11px] text-white/40 leading-relaxed group-hover:text-white/55 transition-colors select-none">
                I have read and agree to the{" "}
                <a href="/terms" target="_blank" rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-purple-400/70 hover:text-purple-300 transition-colors underline underline-offset-2">
                  Terms of Service
                </a>
                {" "}and the{" "}
                <a href="/privacy" target="_blank" rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="text-purple-400/70 hover:text-purple-300 transition-colors underline underline-offset-2">
                  Privacy Policy
                </a>
                . I confirm I am at least 18 years old.
              </span>
            </label>

            {error && (
              <div className="rounded-xl px-4 py-3 text-sm text-red-400" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}>
                {error}
              </div>
            )}

            <button
              onClick={handleNext}
              disabled={saving || !handle || !displayName || !agreedToTerms}
              className="w-full py-3.5 rounded-xl font-black text-black text-sm tracking-wide transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              style={{
                background: "linear-gradient(135deg, #8B5CF6, #00f2ff)",
                boxShadow: handle && displayName && agreedToTerms && !saving ? "0 0 24px rgba(139,92,246,0.4)" : "none",
              }}
            >
              {saving ? "Saving…" : "Continue to Step 2 →"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
