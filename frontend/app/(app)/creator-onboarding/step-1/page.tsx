"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivy } from "@privy-io/react-auth";
import { useAuth } from "@/lib/hooks";
import * as api from "@/lib/api";
import OnboardingProgressBar from "@/components/OnboardingProgressBar";

const inputStyle: React.CSSProperties = {
  width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-2)",
  borderRadius: 10, padding: "12px 16px", fontSize: 14,
  color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-sans)",
  transition: "border-color 0.15s",
};

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 10, fontWeight: 700,
  textTransform: "uppercase", letterSpacing: "0.12em",
  color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8,
};

const CATEGORIES = ["Gaming","Finance","Lifestyle","Fitness","Music","Education","Tech","Entertainment","Beauty","Food","Travel","Comedy","News","Science","Art","Other"];

export default function OnboardingStep1() {
  const router = useRouter();
  const { publicKey, connected } = useWallet();
  const { user: privyUser } = usePrivy();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [category, setCategory] = useState("Lifestyle");
  const [notificationEmail, setNotificationEmail] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Referral attribution (who referred this creator). Locked if they arrived via link.
  const [attribution, setAttribution] = useState<{ locked: boolean; code?: string | null; referredBy?: string } | null>(null);
  const [refInput, setRefInput] = useState("");
  const [refMsg, setRefMsg] = useState("");

  // Resolve the referral binding once authenticated. A ?ref= in the URL (arrived via
  // link) is bound immediately and locked; otherwise the field is editable once.
  useEffect(() => {
    if (!authenticated) return;
    const urlRef = typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("ref")
      : null;
    (async () => {
      try {
        // Fetch first. useAuth already binds the ?ref on auth, so this is normally
        // already locked → no duplicate attribute call. Only if it isn't bound yet
        // (race) AND we have a urlRef do we bind here, then re-fetch — keeps the
        // locked field deterministic on the onboarding page without redundant calls.
        let attr = await api.getMyAttribution();
        if (!attr.locked && urlRef) {
          try { await api.attributeReferral(urlRef.trim().toUpperCase(), true); } catch {}
          attr = await api.getMyAttribution();
        }
        setAttribution(attr);
      } catch {
        setAttribution({ locked: false });
      }
    })();
  }, [authenticated]);

  // Prefill the notification email from the Privy login (email or linked Google)
  // so a Privy user doesn't retype what we already have verified. Fills an empty
  // field once — never clobbers what the user typed.
  const prefilledEmail = useRef(false);
  useEffect(() => {
    if (prefilledEmail.current) return;
    const privyEmail = privyUser?.email?.address ?? privyUser?.google?.email ?? null;
    if (privyEmail && !notificationEmail) {
      setNotificationEmail(privyEmail);
      prefilledEmail.current = true;
    }
  }, [privyUser, notificationEmail]);

  async function submitManualRef() {
    const code = refInput.trim().toUpperCase();
    if (!code) return;
    try {
      await api.attributeReferral(code, false);
      setAttribution(await api.getMyAttribution());
      setRefMsg("");
    } catch (e: any) {
      const m = String(e?.message ?? "");
      setRefMsg(m.includes("Invalid") ? "Code not found" : m.includes("yourself") ? "You can't refer yourself" : "Could not apply code");
    }
  }

  async function handleNext() {
    if (!handle || !displayName) { setError("Please fill in all fields"); return; }
    if (!/^[a-zA-Z0-9_]+$/.test(handle)) { setError("Handle can only contain letters, numbers, and underscores"); return; }
    if (!notificationEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notificationEmail)) {
      setError("Please enter a valid notification email — we use it for IPO, verification and dividend updates");
      return;
    }
    if (!agreedToTerms) { setError("Please accept the Terms of Service and Privacy Policy to continue"); return; }
    setSaving(true); setError("");
    try {
      // Carry an agency invite-link token (set by /agency/invite/[token]) through init (§F1.5).
      let agencyInviteToken: string | undefined;
      try { agencyInviteToken = JSON.parse(localStorage.getItem("onboarding") || "{}")?.agencyInviteToken || undefined; } catch { /* ignore */ }
      const creator = await api.initCreator({ handle, displayName, category, notificationEmail, agencyInviteToken });
      localStorage.setItem("onboarding", JSON.stringify({ handle, displayName, creatorId: creator.id, ...(agencyInviteToken ? { agencyInviteToken } : {}) }));
      router.push("/creator-onboarding/step-2");
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setSaving(false);
    }
  }

  const canContinue = handle && displayName && notificationEmail && agreedToTerms && !saving;

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
        <OnboardingProgressBar currentStep={1} />

        {/* Step header */}
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Creator Onboarding — Step 1 of 4
          </div>
          <h1 style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Create your{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>profile.</em>
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10, marginBottom: 0 }}>Set up your creator identity on-chain</p>
        </div>

        {!connected ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "var(--lime)" }}>account_balance_wallet</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Connect your Solana wallet</p>
            <p style={{ color: "var(--ink-3)", fontSize: 13 }}>Your wallet is your identity on-chain</p>
          </div>
        ) : !authenticated ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "#8B5CF6" }}>shield_lock</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 16 }}>Sign a message to authenticate your wallet</p>
            <button
              onClick={login}
              disabled={authLoading}
              style={{ background: "var(--lime)", color: "#07080a", border: "none", borderRadius: 10, padding: "12px 32px", fontWeight: 800, fontSize: 14, cursor: "pointer", opacity: authLoading ? 0.5 : 1 }}
            >
              {authLoading ? "Signing…" : "Sign & Authenticate"}
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Identity form */}
            <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
              <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
                <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>Identity Setup</span>
              </div>
              <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 20 }}>

                {/* Handle */}
                <div>
                  <label style={labelStyle}>Creator Handle</label>
                  <div style={{ position: "relative" }}>
                    <span style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 14, userSelect: "none" }}>@</span>
                    <input
                      type="text"
                      value={handle}
                      onChange={(e) => { setHandle(e.target.value); setError(""); }}
                      placeholder="mrbeast"
                      style={{ ...inputStyle, paddingLeft: 32, fontFamily: "var(--font-mono)" }}
                      onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                      onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                    />
                  </div>
                  <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>Letters, numbers, underscores only</p>
                </div>

                {/* Display Name */}
                <div>
                  <label style={labelStyle}>Display Name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => { setDisplayName(e.target.value); setError(""); }}
                    placeholder="MrBeast"
                    style={inputStyle}
                    onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                    onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                  />
                </div>

                {/* Category */}
                <div>
                  <label style={labelStyle}>Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    style={{ ...inputStyle, appearance: "none", cursor: "pointer" }}
                    onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                    onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} style={{ background: "var(--bg-1)" }}>{cat}</option>
                    ))}
                  </select>
                  <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>Choose the category that best describes your content</p>
                </div>

                {/* Notification Email */}
                <div>
                  <label style={labelStyle}>Notification Email</label>
                  <input
                    type="email"
                    value={notificationEmail}
                    onChange={(e) => { setNotificationEmail(e.target.value); setError(""); }}
                    placeholder="you@example.com"
                    style={inputStyle}
                    onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                    onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                  />
                  <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>
                    We notify you about verification, IPO launch, dividends & defaults. You can change this later.
                  </p>
                </div>

                {/* Wallet */}
                <div>
                  <label style={labelStyle}>Wallet Address</label>
                  <div style={{ background: "rgba(210,255,58,0.03)", border: "1px solid rgba(210,255,58,0.08)", borderRadius: 10, padding: "10px 16px", fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-2)", wordBreak: "break-all" }}>
                    {publicKey?.toBase58()}
                  </div>
                </div>

                {/* Referred by */}
                <div>
                  <label style={labelStyle}>Referred by {attribution?.locked ? "" : "(optional)"}</label>
                  {attribution?.locked ? (
                    <div style={{ background: "rgba(139,92,246,0.06)", border: "1px solid rgba(139,92,246,0.2)", borderRadius: 10, padding: "10px 16px", fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-2)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span>{attribution.code ? attribution.code : (attribution.referredBy ? `${attribution.referredBy.slice(0, 6)}…${attribution.referredBy.slice(-4)}` : "—")}</span>
                      <span style={{ fontSize: 11, color: "#8B5CF6" }} title="Locked — set from your referral link">🔒</span>
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={refInput}
                        onChange={(e) => { setRefInput(e.target.value.toUpperCase()); setRefMsg(""); }}
                        onBlur={submitManualRef}
                        placeholder="Referral code"
                        style={{ ...inputStyle, fontFamily: "var(--font-mono)", letterSpacing: "0.08em" }}
                        onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                      />
                      <p style={{ fontSize: 10, color: refMsg ? "var(--down)" : "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>
                        {refMsg || "Optional — enter a code if someone referred you. Locks once set."}
                      </p>
                    </>
                  )}
                </div>

                {/* Terms */}
                <div
                  style={{ display: "flex", alignItems: "flex-start", gap: 12, cursor: "pointer" }}
                  onClick={() => { setAgreedToTerms((v) => !v); setError(""); }}
                >
                  <div style={{
                    marginTop: 2, width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    background: agreedToTerms ? "rgba(210,255,58,0.15)" : "var(--bg-2)",
                    border: agreedToTerms ? "1.5px solid var(--lime)" : "1.5px solid var(--line-2)",
                    transition: "all 0.15s",
                  }}>
                    {agreedToTerms && (
                      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="#07080a" strokeWidth="2.5">
                        <polyline points="1.5,6 4.5,9 10.5,3"/>
                      </svg>
                    )}
                  </div>
                  <span style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.6, userSelect: "none" }}>
                    I have read and agree to the{" "}
                    <a href="/terms" target="_blank" rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: "var(--lime)", textDecoration: "underline", textUnderlineOffset: 2 }}
                    >Terms of Service</a>
                    {" "}and the{" "}
                    <a href="/privacy" target="_blank" rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: "var(--lime)", textDecoration: "underline", textUnderlineOffset: 2 }}
                    >Privacy Policy</a>
                    . I confirm I am at least 18 years old.
                  </span>
                </div>

                {error && (
                  <div style={{ background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.2)", borderRadius: 10, padding: "12px 16px", fontSize: 13, color: "var(--down)" }}>
                    {error}
                  </div>
                )}

                <button
                  onClick={handleNext}
                  disabled={!canContinue}
                  style={{
                    width: "100%", padding: "14px", borderRadius: 10, fontWeight: 800,
                    fontSize: 14, border: "none", cursor: canContinue ? "pointer" : "not-allowed",
                    background: canContinue ? "var(--lime)" : "var(--bg-3)",
                    color: canContinue ? "#07080a" : "var(--ink-3)",
                    transition: "all 0.15s",
                  }}
                >
                  {saving ? "Saving…" : "Continue to Step 2 →"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
