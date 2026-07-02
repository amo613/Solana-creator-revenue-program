// frontend/app/(app)/agency-onboarding/page.tsx
"use client";

import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivy } from "@privy-io/react-auth";
import { useAuth } from "@/lib/hooks";
import { initAgency, uploadAgencyLogo } from "@/lib/agency";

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

export default function AgencyOnboarding() {
  const router = useRouter();
  const { publicKey, connected } = useWallet();
  const { user: privyUser } = usePrivy();
  const { authenticated, login, loading: authLoading } = useAuth();

  const [name, setName] = useState("");
  const [notificationEmail, setNotificationEmail] = useState("");
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Logo: R2 presigned upload, mirroring studio/page.tsx useLogoUpload (§20.6:
  // submit stays locked while uploadState === "uploading").
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [logoError, setLogoError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  // Email autofill — EXACT mirror of creator-onboarding/step-1/page.tsx:71–79.
  const prefilledEmail = useRef(false);
  useEffect(() => {
    if (prefilledEmail.current) return;
    const privyEmail = privyUser?.email?.address ?? privyUser?.google?.email ?? null;
    if (privyEmail && !notificationEmail) {
      setNotificationEmail(privyEmail);
      prefilledEmail.current = true;
    }
  }, [privyUser, notificationEmail]);

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setLogoError("JPG, PNG or WebP only."); setUploadState("error"); return; }
    if (file.size > 10 * 1024 * 1024) { setLogoError("Image must be under 10 MB."); setUploadState("error"); return; }
    setLogoError(""); setUploadState("uploading");
    const reader = new FileReader();
    reader.onload = (ev) => setLogoPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    try {
      const url = await uploadAgencyLogo(file);
      setLogoUrl(url); setUploadState("done");
    } catch (ex: any) {
      setLogoUrl(null); setUploadState("error"); setLogoError(ex.message || "Upload failed.");
    }
  }

  async function handleSubmit() {
    if (!name.trim()) { setError("Please enter your agency name"); return; }
    if (!notificationEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notificationEmail)) {
      setError("Please enter a valid email — we use it for invites, deals and payouts");
      return;
    }
    setSaving(true); setError("");
    try {
      await initAgency({ name: name.trim(), notificationEmail, bio: bio.trim() || undefined, logoUrl: logoUrl ?? undefined });
      // Tell the nav (useAgencyMe) the role changed so the Agency tab appears without a reload.
      if (typeof window !== "undefined") window.dispatchEvent(new Event("klout:auth-changed"));
      router.push("/marketplace/agency");
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setSaving(false);
    }
  }

  const canContinue = name.trim() && notificationEmail && uploadState !== "uploading" && !saving;

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "40px 24px 80px" }}>
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Agency Onboarding
          </div>
          <h1 style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Register your{" "}
            <em style={{ fontFamily: "Instrument Serif, Georgia, serif", fontStyle: "italic", color: "var(--lime)" }}>agency.</em>
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10, marginBottom: 0 }}>Represent multiple creators — invite them, act on their behalf.</p>
        </div>

        {!connected ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "var(--lime)" }}>account_balance_wallet</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Connect your Solana wallet</p>
            <p style={{ color: "var(--ink-3)", fontSize: 13 }}>Your wallet is your agency identity on-chain</p>
          </div>
        ) : !authenticated ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "#8B5CF6" }}>shield_lock</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 16 }}>Sign a message to authenticate your wallet</p>
            <button onClick={login} disabled={authLoading}
              style={{ background: "var(--lime)", color: "#07080a", border: "none", borderRadius: 10, padding: "12px 32px", fontWeight: 800, fontSize: 14, cursor: "pointer", opacity: authLoading ? 0.5 : 1 }}>
              {authLoading ? "Signing…" : "Sign & Authenticate"}
            </button>
          </div>
        ) : (
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)", display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>Agency Setup</span>
            </div>
            <div style={{ padding: "24px 20px", display: "flex", flexDirection: "column", gap: 20 }}>

              {/* Logo (optional, R2) */}
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div onClick={() => uploadState !== "uploading" && fileRef.current?.click()}
                  style={{ width: 64, height: 64, borderRadius: 14, cursor: uploadState === "uploading" ? "wait" : "pointer", overflow: "hidden", flexShrink: 0,
                    border: `1px dashed ${uploadState === "error" ? "var(--down)" : "var(--line-1)"}`, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-2)" }}>
                  {logoPreview
                    ? <img src={logoPreview} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "cover", opacity: uploadState === "uploading" ? 0.5 : 1 }} />
                    : <span style={{ fontSize: 22, color: "var(--ink-3)" }}>+</span>}
                </div>
                <div style={{ fontSize: 12, color: "var(--ink-3)", lineHeight: 1.5 }}>
                  Logo (optional) — JPG/PNG/WebP, max 10 MB.<br />
                  {uploadState === "uploading" && <span style={{ color: "var(--info)" }}>Uploading…</span>}
                  {uploadState === "done" && <span style={{ color: "var(--up)" }}>✓ Uploaded — click to change</span>}
                  {uploadState === "error" && <span style={{ color: "var(--down)" }}>{logoError || "Upload failed — try again"}</span>}
                </div>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onFileChange} style={{ display: "none" }} />
              </div>

              {/* Name */}
              <div>
                <label style={labelStyle}>Agency Name</label>
                <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="Night Media"
                  style={inputStyle} onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }} onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }} />
              </div>

              {/* Email (autofilled) */}
              <div>
                <label style={labelStyle}>Notification Email</label>
                <input type="email" value={notificationEmail} onChange={(e) => { setNotificationEmail(e.target.value); setError(""); }} placeholder="you@agency.com"
                  style={inputStyle} onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }} onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }} />
                <p style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 6, marginLeft: 2 }}>
                  We notify you about roster invites, deals & payouts. You can change this later.
                </p>
              </div>

              {/* Bio */}
              <div>
                <label style={labelStyle}>Bio</label>
                <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="Short bio shown on your agency profile…"
                  style={{ ...inputStyle, resize: "vertical" }} onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }} onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }} />
              </div>

              {/* Wallet (read-only) */}
              <div>
                <label style={labelStyle}>Wallet Address</label>
                <div style={{ background: "rgba(210,255,58,0.03)", border: "1px solid rgba(210,255,58,0.08)", borderRadius: 10, padding: "10px 16px", fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-2)", wordBreak: "break-all" }}>
                  {publicKey?.toBase58()}
                </div>
              </div>

              {error && (
                <div style={{ background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.2)", borderRadius: 10, padding: "12px 16px", fontSize: 13, color: "var(--down)" }}>
                  {error}
                </div>
              )}

              <button onClick={handleSubmit} disabled={!canContinue}
                style={{ width: "100%", padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14, border: "none",
                  cursor: canContinue ? "pointer" : "not-allowed",
                  background: canContinue ? "var(--lime)" : "var(--bg-3)",
                  color: canContinue ? "#07080a" : "var(--ink-3)", transition: "all 0.15s" }}>
                {saving ? "Creating…" : uploadState === "uploading" ? "Logo uploading…" : "Create agency →"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
