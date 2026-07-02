"use client";

// Claim page (§22.2): a creator reached via outreach claims their discovery profile.
// Ownership proof = the OAuth-connected handle must match. On success, pending brand
// invites convert into real INVITED applications and the creator becomes Tier-1.
import React from "react";
import { useParams, useRouter } from "next/navigation";
import { claimDiscoveryProfile } from "@/lib/marketplace";

export default function ClaimPage() {
  const params = useParams<{ platform: string; handle: string }>();
  const router = useRouter();
  const platform = String(params.platform || "").toUpperCase();
  const handle = decodeURIComponent(String(params.handle || ""));
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<{ invitesConverted: number } | null>(null);
  const [err, setErr] = React.useState<string | null>(null);

  const claim = async () => {
    setBusy(true); setErr(null);
    try { setDone(await claimDiscoveryProfile(platform, handle)); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={{ maxWidth: 520, margin: "60px auto", padding: "0 24px" }}>
      <div style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: "var(--radius-lg)", padding: 28 }}>
        <div style={{ fontSize: 11, color: "var(--info)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Claim profile</div>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 6px" }}>@{handle}</h1>
        <div style={{ fontSize: 13, color: "var(--ink-3)", marginBottom: 20 }}>on {platform}</div>

        {!done ? (
          <>
            <p style={{ fontSize: 13.5, color: "var(--ink-2)", lineHeight: 1.6, marginBottom: 20 }}>
              A brand wants to work with you. Connect your <strong>{platform}</strong> account
              ({`@${handle}`}) via OAuth in your profile — then this profile is yours and any
              pending offers become real invites in “My Deals”.
            </p>
            {err && <div style={{ fontSize: 12.5, color: "var(--down)", marginBottom: 14, padding: "9px 12px", background: "var(--down-soft)", borderRadius: 7 }}>{err}</div>}
            <div style={{ display: "flex", gap: 9 }}>
              <button onClick={claim} disabled={busy} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}>{busy ? "Checking…" : "Claim profile"}</button>
              <button onClick={() => router.push("/settings")} className="btn" style={{ padding: "11px 18px", fontSize: 14 }}>Connect account</button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 14, color: "var(--up)", marginBottom: 8 }}>✓ Profile claimed!</div>
            <p style={{ fontSize: 13.5, color: "var(--ink-2)", lineHeight: 1.6, marginBottom: 20 }}>
              {done.invitesConverted > 0
                ? `${done.invitesConverted} pending invite(s) are now in My Deals.`
                : "You're now listed as a creator. Future offers will land in My Deals."}
            </p>
            <button onClick={() => router.push("/marketplace/my-deals")} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}>Go to My Deals →</button>
          </>
        )}
      </div>
    </div>
  );
}
