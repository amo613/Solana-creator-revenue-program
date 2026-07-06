// frontend/app/(app)/marketplace/agency/page.tsx
"use client";

// Marketplace — Agency Dashboard: roster + managed-creator deals + the agency's
// DEAL cut shown as "Paid (on-chain)" (auto-split at each milestone release, Phase B, §6.1).
// Quest cuts (until the Phase-C double-leaf) are the only "Owed (preview)" figures (§6.2).

import React from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { getAgencyDashboard, AgencyDashboard, agencyQuestClaimInit, revokeRosterLink, revokePendingInvite } from "@/lib/agency";
import { fmtUsdc, signAndSendInstructions, reportEscrowTx } from "@/lib/marketplace";
import { MPanel, MStatus, Addr } from "@/components/marketplace/ui";
import AgencyAddCreators from "@/components/marketplace/AgencyAddCreators";

export default function AgencyDashboardPage() {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [data, setData] = React.useState<AgencyDashboard | null>(null);
  const [noAgency, setNoAgency] = React.useState(false);
  const [loadError, setLoadError] = React.useState(false);
  const [claiming, setClaiming] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);   // revoke-in-flight (roster or pending id)
  const reload = React.useCallback(() => {
    setLoadError(false);
    getAgencyDashboard().then((d) => { setData(d); setNoAgency(false); }).catch((e: any) => {
      if (e?.status === 404) setNoAgency(true);   // authed but not an agency
      else setLoadError(true);                    // transient error ⇒ don't get stuck on "loading…"
    });
  }, []);
  React.useEffect(reload, [reload]);

  async function claimQuestCut(campaignId: string) {
    setClaiming(campaignId);
    try {
      const { instructions } = await agencyQuestClaimInit(campaignId);
      const sig = await signAndSendInstructions(wallet, connection, instructions);
      // index the claim NOW (idempotent) so the reload already sees claimed=true — no webhook race
      await reportEscrowTx(sig).catch(() => null);
      reload();
    } catch (e: any) {
      alert(e?.message || "Claim failed");
    } finally { setClaiming(null); }
  }

  async function doRevoke(kind: "roster" | "pending", id: string, label: string) {
    if (!window.confirm(`Remove ${label}?`)) return;
    setBusy(id);
    try {
      if (kind === "roster") await revokeRosterLink(id); else await revokePendingInvite(id);
      reload();
    } catch (e: any) { alert(e?.message || "Failed to remove"); }
    finally { setBusy(null); }
  }

  // !agencyMe → onboarding CTA (mirrors studio/page.tsx's BrandOnboard fallback).
  if (noAgency) {
    return (
      <div style={{ maxWidth: 520, margin: "60px auto", padding: "0 32px" }}>
        <MPanel title="Become an Agency">
          <div style={{ padding: 24, display: "grid", gap: 16, textAlign: "center" }}>
            <div style={{ fontSize: 13.5, color: "var(--ink-2)", lineHeight: 1.55 }}>
              Represent multiple creators, accept deals on their behalf, and earn an agreed commission on what they make through the platform.
            </div>
            <Link href="/agency-onboarding" className="btn btn-primary" style={{ justifyContent: "center" }}>
              Register your agency →
            </Link>
          </div>
        </MPanel>
      </div>
    );
  }
  if (loadError && !data) return (
    <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", display: "grid", gap: 14, justifyItems: "center" }}>
      <div>Couldn’t load your agency dashboard.</div>
      <button onClick={reload} className="btn btn-primary">Retry</button>
    </div>
  );
  if (!data) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const { agency, roster, deals } = data;
  const pendingInvites = data.pendingInvites ?? [];   // unregistered email invites (not yet on Klout)
  const earningsByCreator = data.earningsByCreator ?? [];
  const payments = data.payments ?? [];
  const activeRoster = roster.filter((r) => r.status === "ACTIVE");
  // DEAL cut is PAID on-chain at each milestone release (Phase B). Use the backend's on-chain-derived
  // total (it correctly handles dispute-reduced milestones + per-milestone floors) — not a client estimate.
  const dealCutPaidOnChain = Number(data.totalDealCutPaidOnChainUsdc ?? 0);
  const earnedByHandle = new Map(earningsByCreator.map((e) => [e.creator.handle, e.earnedUsdc])); // shown per-row in the Roster panel

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "32px 32px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div className="avatar" style={{ width: 56, height: 56, fontSize: 26 }}>
              {agency.logoUrl ? <img src={agency.logoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : agency.name[0]}
            </div>
            <div>
              <h1 style={{ fontSize: 30, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{agency.name}</h1>
              <div style={{ fontSize: 12.5, color: "var(--ink-2)", fontFamily: "var(--font-mono)", marginTop: 5 }}>
                Agency · {activeRoster.length} creators · {deals.length} managed deals
              </div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 22, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
            {[
              { k: "Roster", v: String(activeRoster.length), c: "var(--ink-0)" },
              { k: "Managed Deals", v: String(deals.length), c: "var(--ink-0)" },
              // DEAL cuts are auto-paid on-chain at each release; per-payment proof lives in Payouts.
              { k: "Commission earned", v: fmtUsdc(String(dealCutPaidOnChain)), c: "var(--lime)" },
            ].map((s, i) => (
              <div key={i} style={{ padding: "13px 22px", borderRight: i < 2 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, marginTop: 3, color: s.c }}>{s.v}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 10 }}>
            Your agreed % is paid automatically to your wallet the moment each deal-milestone releases — per-payment proof (with transaction) is in Payouts below.
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px", display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Add creators (CSV / single / invite-link) — gated to ACTIVE|VERIFIED */}
        <AgencyAddCreators status={agency.status} onChanged={reload} />

        {/* Roster */}
        <MPanel title="Roster" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{roster.length + pendingInvites.length} total</span>}>
          {roster.length === 0 && pendingInvites.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No creators yet — invite one by email to get started.</div>
          ) : (
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {/* Registered creators — full profile, agreed %, on-chain-paid earnings, and remove. */}
              {roster.map((r) => {
                const earned = earnedByHandle.get(r.creator.handle);
                return (
                <div key={r.id} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
                  <div className="avatar" style={{ width: 34, height: 34, fontSize: 15 }}>
                    {r.creator.avatarUrl ? <img src={r.creator.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : r.creator.displayName[0]}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-0)" }}>{r.creator.displayName}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>${r.creator.handle} · {(r.commissionBps / 100).toFixed(2)}% agreed</div>
                  </div>
                  {/* Earnings merged in (on-chain-paid deal cut) → the Roster is the single per-creator money view. */}
                  {earned && Number(earned) > 0 && (
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 9.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>earned</div>
                      <div className="mono tabular" style={{ fontSize: 13.5, fontWeight: 500, color: "var(--lime)" }}>{fmtUsdc(earned)}</div>
                    </div>
                  )}
                  <MStatus status={r.status} size="sm" />
                  <button disabled={busy === r.id} onClick={() => doRevoke("roster", r.id, `${r.creator.displayName} from your roster`)}
                    title="Remove from roster" className="btn btn-ghost" style={{ padding: "4px 9px", fontSize: 12, color: "var(--down)", opacity: busy === r.id ? 0.5 : 1 }}>✕</button>
                </div>
                );
              })}
              {/* Unregistered email invites — email-only (no handle sent). Auto-move into the
                  registered rows above once the person signs up + verifies that email. */}
              {pendingInvites.map((p) => (
                <div key={p.id} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
                  <div className="avatar" style={{ width: 34, height: 34, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ink-3)" }}>✉</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.email}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>invited — not on Klout yet · {(p.commissionBps / 100).toFixed(2)}% agreed</div>
                  </div>
                  <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "3px 8px", borderRadius: 6, background: "var(--bg-3)", color: "var(--ink-3)", textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>
                    {p.status === "REMINDED" ? "reminded" : p.status === "EMAILED" ? "invite sent" : "pending"}
                  </span>
                  <button disabled={busy === p.id} onClick={() => doRevoke("pending", p.id, `the invite to ${p.email}`)}
                    title="Retract invite" className="btn btn-ghost" style={{ padding: "4px 9px", fontSize: 12, color: "var(--down)", opacity: busy === p.id ? 0.5 : 1 }}>✕</button>
                </div>
              ))}
            </div>
          )}
        </MPanel>

        {/* (Per-creator earnings are merged into the Roster panel above — one per-creator money view.) */}

        {/* Managed-creator deals */}
        <MPanel title="Managed Deals" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{deals.length} total</span>}>
          {deals.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No deals for your creators yet.</div>
          ) : (
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {deals.map((d) => {
                const bps = d.agencyCommissionBps ?? 0;
                const owed = Number(d.dealCutPaidUsdc ?? 0);   // on-chain-paid cut (backend-derived)
                return (
                  <Link key={d.id} href={`/marketplace/campaigns/${d.campaignId}`} style={{ textDecoration: "none" }}>
                    <div style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14, cursor: "pointer" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-0)" }}>{d.title}</div>
                        <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>
                          {d.brand} · ${d.creator.handle} · {fmtUsdc(d.totalUsdc)} total
                        </div>
                      </div>
                      {/* Deal cut is PAID on-chain at each milestone release (Phase B): agreed % + amount paid. */}
                      <div style={{ textAlign: "right" }}>
                        <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Agreed % · paid on-chain</div>
                        <div className="mono tabular" style={{ fontSize: 14, fontWeight: 500, marginTop: 2, color: "var(--lime)" }}>
                          {(bps / 100).toFixed(2)}% · {fmtUsdc(String(owed))}
                        </div>
                      </div>
                      <MStatus status={d.status} size="sm" />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </MPanel>

        {/* Payouts — individual on-chain deal-cut releases (Creator · Deal · Milestone · amount · tx). */}
        {payments.length > 0 && (
          <MPanel title="Payouts" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{payments.length} on-chain</span>}>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {payments.map((p, i) => (
                <div key={p.tx ?? i} style={{ background: "var(--bg-1)", padding: "12px 16px", display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-0)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {p.dealTitle} <span style={{ color: "var(--ink-3)", fontWeight: 400 }}>· milestone {p.milestoneIndex + 1}</span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>
                      {p.brand} · ${p.creator.handle}{p.at ? ` · ${new Date(p.at).toLocaleDateString()}` : ""}
                    </div>
                  </div>
                  {p.tx && <Addr value={p.tx} />}
                  <span className="mono tabular" style={{ color: "var(--up)", fontWeight: 500 }}>+{fmtUsdc(p.amountUsdc)}</span>
                </div>
              ))}
            </div>
          </MPanel>
        )}

        {/* Quest commissions — ON-CHAIN claimable (Phase C double-leaf). The agency
            claims its aggregated cut with its own signature into its own wallet. */}
        {data.questClaims && data.questClaims.length > 0 && (
          <MPanel title="Quest Commissions" right={<span style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)" }}>{fmtUsdc(data.questCutClaimableUsdc || "0")} claimable</span>}>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {data.questClaims.map((q) => (
                <div key={q.campaignId} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-0)" }}>{q.title}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>{q.brand} · {fmtUsdc(q.amountUsdc)} USDC</div>
                  </div>
                  {q.claimed ? (
                    <span style={{ fontSize: 12, color: "var(--up)", fontFamily: "var(--font-mono)" }}>✓ Claimed</span>
                  ) : (
                    <button disabled={claiming === q.campaignId || !wallet.connected} onClick={() => claimQuestCut(q.campaignId)}
                      className="btn btn-primary" style={{ opacity: claiming === q.campaignId || !wallet.connected ? 0.5 : 1 }}>
                      {claiming === q.campaignId ? "Claiming…" : "Claim"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </MPanel>
        )}
      </section>
    </div>
  );
}
