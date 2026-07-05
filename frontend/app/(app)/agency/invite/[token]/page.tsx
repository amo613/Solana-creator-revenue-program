// frontend/app/(app)/agency/invite/[token]/page.tsx
// Public agency invite landing (AGENCY.md §5.5.3a / §F1.7). Shows the agency's offer
// (server-resolved commission — NOT link-manipulable) and "Accept & join". The token is
// stashed in the localStorage onboarding blob so it survives the OAuth handle-connect
// redirect (Step 2); creators.ts /init then persists it → linkDiscoveryToCreator converts
// it into a PENDING AgencyCreator the creator confirms one-tap.
"use client";

import React from "react";
import { useParams, useRouter } from "next/navigation";
import { getInvite, acceptInvite, PublicInvite } from "@/lib/agency";

export default function AgencyInviteLanding() {
  const params = useParams();
  const router = useRouter();
  const token = String(params?.token || "");
  const [invite, setInvite] = React.useState<PublicInvite | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notFound, setNotFound] = React.useState(false);

  React.useEffect(() => {
    if (!token) { setNotFound(true); setLoading(false); return; } // empty token ⇒ invalid, not stuck loading
    getInvite(token)
      .then((d) => { setInvite(d); setLoading(false); })
      .catch(() => { setNotFound(true); setLoading(false); });
  }, [token]);

  const [accepting, setAccepting] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  async function acceptAndJoin() {
    setAccepting(true);
    setErrMsg(null);
    // If the wallet is ALREADY a registered creator, the click IS the confirmation → the link
    // goes ACTIVE server-side; send them to my-deals where they see/manage the agency link.
    try {
      const r = await acceptInvite(token);
      if (r?.ok) { router.push("/marketplace/my-deals"); return; }
      // { needsOnboarding: true } → fall through to onboarding, carrying the token.
    } catch (e: any) {
      // ONLY "not signed in" (401) routes to onboarding. Real 4xx (already have an agency, blocked,
      // link invalid) show the server's message inline — never silently dump the user into onboarding.
      const status = e?.status;
      if (status && status !== 401) {
        setErrMsg(e?.message || "Could not accept this invite.");
        setAccepting(false);
        return;
      }
      // 401 / network → fall through to onboarding, carrying the token.
    }
    try {
      const blob = JSON.parse(localStorage.getItem("onboarding") || "{}");
      localStorage.setItem("onboarding", JSON.stringify({ ...blob, agencyInviteToken: token }));
    } catch {
      localStorage.setItem("onboarding", JSON.stringify({ agencyInviteToken: token }));
    }
    router.push("/creator-onboarding/step-1");
  }

  if (loading) return <div style={{ padding: 80, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const invalid = notFound || !invite || invite.valid === false;
  const pct = invite ? (invite.commissionBps / 100).toFixed(invite.commissionBps % 100 === 0 ? 0 : 2) : "0";

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 520, margin: "0 auto", padding: "56px 24px 80px" }}>
        <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
          / Agency Invite
        </div>

        {invalid ? (
          <div className="panel rounded-2xl" style={{ padding: "44px 32px", textAlign: "center" }}>
            <div style={{ fontSize: 30, marginBottom: 10 }}>🔗</div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--ink-0)", margin: "0 0 8px" }}>This invite link is no longer valid</h1>
            <p style={{ color: "var(--ink-2)", fontSize: 14 }}>It may have been revoked, expired, or reached its limit. Ask the agency for a fresh link.</p>
          </div>
        ) : (
          <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
            <div style={{ padding: "28px 24px", borderBottom: "1px solid var(--line-1)", display: "flex", alignItems: "center", gap: 16 }}>
              <div className="avatar" style={{ width: 56, height: 56, fontSize: 24 }}>
                {invite!.logoUrl ? <img src={invite!.logoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : invite!.agencyName[0]}
              </div>
              <div>
                <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink-0)", margin: 0 }}>
                  {invite!.agencyName} wants to manage you
                </h1>
                <div style={{ fontSize: 13, color: "var(--lime)", fontFamily: "var(--font-mono)", marginTop: 4 }}>{pct}% commission on platform earnings</div>
              </div>
            </div>

            <div style={{ padding: "24px", display: "flex", flexDirection: "column", gap: 18 }}>
              {invite!.message && (
                <div style={{ background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 10, padding: "12px 16px", fontSize: 13.5, color: "var(--ink-1)", lineHeight: 1.55 }}>
                  “{invite!.message}”
                </div>
              )}
              <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.6 }}>
                Joining lets <strong style={{ color: "var(--ink-0)" }}>{invite!.agencyName}</strong> handle brand deals on your behalf for an agreed {pct}% cut of what you earn through the platform. Nothing binds until you confirm — you can end the link any time, and your equity & dividends are never touched.
              </div>
              <div style={{ fontSize: 11.5, color: "var(--ink-3)", lineHeight: 1.5 }}>
                You’ll pick your share-% when you sign up. Actually launching your token to the exchange (the IPO) is a separate, later step — it’s not needed for the brand/agency business.
              </div>

              <button onClick={acceptAndJoin} disabled={accepting}
                style={{ width: "100%", padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14, border: "none", cursor: accepting ? "not-allowed" : "pointer", background: "var(--lime)", color: "#07080a", opacity: accepting ? 0.6 : 1 }}>
                {accepting ? "Accepting…" : "Accept & join Klout →"}
              </button>
              {errMsg && (
                <div style={{ fontSize: 12.5, color: "var(--down)", lineHeight: 1.5, textAlign: "center" }}>
                  {errMsg}
                  {" "}
                  <a href="/marketplace/my-deals" style={{ color: "var(--lime)", textDecoration: "none" }}>Manage in My Deals →</a>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
