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
        <div style={{ fontSize: 11, color: "var(--info)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Profil beanspruchen</div>
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: "0 0 6px" }}>@{handle}</h1>
        <div style={{ fontSize: 13, color: "var(--ink-3)", marginBottom: 20 }}>auf {platform}</div>

        {!done ? (
          <>
            <p style={{ fontSize: 13.5, color: "var(--ink-2)", lineHeight: 1.6, marginBottom: 20 }}>
              Eine Brand möchte mit dir arbeiten. Verbinde deinen <strong>{platform}</strong>-Account
              ({`@${handle}`}) per OAuth in deinem Profil — dann gehört dieses Profil dir und alle
              hinterlegten Angebote werden zu echten Einladungen in „My Deals".
            </p>
            {err && <div style={{ fontSize: 12.5, color: "var(--down)", marginBottom: 14, padding: "9px 12px", background: "var(--down-soft)", borderRadius: 7 }}>{err}</div>}
            <div style={{ display: "flex", gap: 9 }}>
              <button onClick={claim} disabled={busy} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}>{busy ? "Prüfe…" : "Profil beanspruchen"}</button>
              <button onClick={() => router.push("/profile")} className="btn" style={{ padding: "11px 18px", fontSize: 14 }}>Account verbinden</button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 14, color: "var(--up)", marginBottom: 8 }}>✓ Profil beansprucht!</div>
            <p style={{ fontSize: 13.5, color: "var(--ink-2)", lineHeight: 1.6, marginBottom: 20 }}>
              {done.invitesConverted > 0
                ? `${done.invitesConverted} wartende Einladung(en) sind jetzt in My Deals.`
                : "Du bist jetzt als Creator gelistet. Künftige Angebote landen in My Deals."}
            </p>
            <button onClick={() => router.push("/marketplace/my-deals")} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}>Zu My Deals →</button>
          </>
        )}
      </div>
    </div>
  );
}
