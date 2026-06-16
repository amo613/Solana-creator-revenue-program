"use client";

// Marketplace — Manage Campaign (brand side: applicants/invites, verification,
// escrow; ported from page-studio.jsx ManageCampaign).

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  getMktCampaign, getMktCampaignEvents, acceptApplication, rejectApplication,
  reclaimInit, cancelRefundCampaign, signAndSendInstructions, fmtUsdc, MktCampaign, MktEscrowEvent,
} from "@/lib/marketplace";
import { MPanel, MStatus, ModeBadge, Bar, Addr, VerdictView, ReleaseHold, Icon } from "@/components/marketplace/ui";

export default function ManageCampaignPage() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = React.useState<MktCampaign | null>(null);
  const [events, setEvents] = React.useState<MktEscrowEvent[]>([]);
  const [tab, setTab] = React.useState<"applicants" | "verification" | "escrow">("applicants");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState("");

  const reload = React.useCallback(() => {
    if (!id) return;
    getMktCampaign(id).then(setC).catch(() => {});
    getMktCampaignEvents(id).then(setEvents).catch(() => {});
  }, [id]);
  React.useEffect(reload, [reload]);

  if (!c) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;
  const isQuest = c.mode === "QUEST";
  const milestones = c.deal?.milestones ?? [];

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <div style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
          <Link href="/marketplace/studio" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Studio</Link>
          <span>›</span>
          <span style={{ color: "var(--ink-1)" }}>{c.title}</span>
        </div>
      </div>

      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "24px 32px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 20, flexWrap: "wrap" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}><ModeBadge mode={c.mode} /><MStatus status={c.status} /></div>
              <h1 style={{ fontSize: 24, fontWeight: 500, letterSpacing: "-0.02em", margin: "8px 0 0" }}>{c.title}</h1>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Link href={`/marketplace/campaigns/${c.id}`} className="btn btn-ghost" style={{ padding: "8px 13px", fontSize: 12.5 }}>View public page <Icon.ext /></Link>
              {/* Cancel & refund ONLY before any creator accepts (FUNDED, no deal). Once a
                  deal is open, money moves via milestones/disputes/deadline, not here. */}
              {c.status === "FUNDED" && !c.deal && (
                <button
                  disabled={busy === "refund"}
                  className="btn btn-ghost"
                  style={{ padding: "8px 13px", fontSize: 12.5, borderColor: "rgba(255,90,106,0.35)", color: "var(--down)" }}
                  onClick={async () => {
                    if (!window.confirm(`Cancel this campaign and refund the ${fmtUsdc(c.budgetUsdc)} escrow to your wallet?\n\nThe 5% platform fee is non-refundable. Any open invites expire.`)) return;
                    setBusy("refund"); setErr("");
                    try { await cancelRefundCampaign(c.id); reload(); }
                    catch (e: any) { setErr(e.message); }
                    finally { setBusy(null); }
                  }}
                >
                  {busy === "refund" ? "Refunding…" : "Cancel & refund"}
                </button>
              )}
            </div>
          </div>
          <div style={{ marginTop: 18, marginBottom: -1, display: "flex", gap: 2 }}>
            {([
              { v: "applicants" as const, label: isQuest ? "Participants" : "Applicants & Invites" },
              { v: "verification" as const, label: "Verification" },
              { v: "escrow" as const, label: "Escrow" },
            ]).map((t) => (
              <button key={t.v} onClick={() => setTab(t.v)} style={{
                padding: "11px 16px", border: "none", background: "transparent", cursor: "pointer",
                fontSize: 13, fontWeight: 500, color: tab === t.v ? "var(--ink-0)" : "var(--ink-3)",
                borderBottom: `2px solid ${tab === t.v ? "var(--lime)" : "transparent"}`,
              }}>{t.label}</button>
            ))}
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1180, margin: "24px auto 60px", padding: "0 32px" }}>
        {tab === "applicants" && (isQuest ? (
          <MPanel title="Participants" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{(c.participants ?? 0).toLocaleString()} joined · {c.claimedWinners ?? 0}/{c.winnerCount ?? 0} claimed</span>}>
            <div style={{ padding: 18 }}>
              <Bar pct={c.winnerCount ? Math.round(((c.claimedWinners ?? 0) / c.winnerCount) * 100) : 0} color="var(--lime)" />
              <div style={{ fontSize: 12, color: "var(--ink-2)", marginTop: 10, fontFamily: "var(--font-mono)" }}>
                Winners claim {c.winnerCount ? fmtUsdc(String(Math.floor(Number(c.budgetUsdc) / c.winnerCount))) : "—"} each via Merkle the moment they qualify (rolling). Unclaimed funds reclaim to you after the window.
              </div>
            </div>
            {(c.participantRoster ?? []).length > 0 && (
              <div style={{ display: "grid", gap: 1, background: "var(--line-1)", borderTop: "1px solid var(--line-1)" }}>
                {c.participantRoster!.map((p, i) => (
                  <div key={i} style={{ background: "var(--bg-1)", padding: "11px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                    <div className="avatar" style={{ width: 30, height: 30, fontSize: 13 }}>{p.avatarUrl ? <img src={p.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : p.displayName[0]}</div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13, fontWeight: 500 }}>{p.displayName}</div><div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>${p.handle}</div></div>
                    <MStatus status={p.status} size="sm" />
                  </div>
                ))}
              </div>
            )}
          </MPanel>
        ) : (
          <MPanel title="Applicants & Invites" accent="var(--info)"
            right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{c.applications?.length ?? 0} total{c.eligibilityMinScore ? ` · min score ${c.eligibilityMinScore}` : ""}</span>}>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {(c.applications ?? []).map((a) => (
                <div key={a.id} style={{ background: "var(--bg-1)", padding: 15, display: "flex", gap: 12, alignItems: "flex-start" }}>
                  <div className="avatar" style={{ width: 38, height: 38, fontSize: 16 }}>
                    {a.avatarUrl ? <img src={a.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : a.displayName[0]}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600 }}>{a.displayName}</span>
                      <span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>${a.handle}</span>
                      <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 6px", borderRadius: 3, background: "var(--up-soft)", color: "var(--up)" }}>score {a.score}</span>
                      {a.status !== "SUBMITTED" && <MStatus status={a.status} size="sm" />}
                    </div>
                    {a.pitch && (
                      <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 5, lineHeight: 1.5 }}>
                        {a.initiatedBy === "BRAND" && <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", color: "var(--info)", textTransform: "uppercase", letterSpacing: "0.06em", marginRight: 6 }}>Your invite →</span>}
                        "{a.pitch}"
                      </div>
                    )}
                    {a.initiatedBy === "BRAND" && a.status === "INVITED" && (
                      <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 5 }}>Awaiting creator response — notified via email / in-app</div>
                    )}
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    {a.proposedRateUsdc && <div className="mono tabular" style={{ fontSize: 14, fontWeight: 500 }}>{fmtUsdc(a.proposedRateUsdc)}</div>}
                    {a.status === "SUBMITTED" && c.status === "FUNDED" && (
                      <div style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
                        <button disabled={busy === a.id} className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11.5, borderColor: "rgba(255,90,106,0.3)", color: "var(--down)" }}
                          onClick={async () => { setBusy(a.id); try { await rejectApplication(c.id, a.id); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); } }}>Reject</button>
                        <button disabled={busy === a.id} className="btn btn-primary" style={{ padding: "5px 10px", fontSize: 11.5 }}
                          onClick={async () => { setBusy(a.id); try { await acceptApplication(c.id, a.id); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(null); } }}>
                          {busy === a.id ? "Opening deal…" : "Accept"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {(c.applications ?? []).length === 0 && (c.pendingInvites ?? []).length === 0 && (
                <div style={{ background: "var(--bg-1)", padding: 24, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No applications yet.</div>
              )}
            </div>

            {/* Off-platform outreach (PendingInvites) — visible ONLY to you, never public.
                Shows whether the invite e-mail actually went out. */}
            {(c.pendingInvites ?? []).length > 0 && (
              <div style={{ borderTop: "1px solid var(--line-1)" }}>
                <div style={{ padding: "10px 16px", fontSize: 10, letterSpacing: 0.6, textTransform: "uppercase", color: "var(--ink-4)", fontFamily: "var(--font-mono)", background: "var(--bg-2)" }}>
                  Off-platform outreach · private to you
                </div>
                <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
                  {c.pendingInvites!.map((pi, i) => {
                    const claimed = pi.status === "CLAIMED";
                    const expired = pi.status === "EXPIRED";
                    const label = claimed ? "Profile claimed"
                      : expired ? "Invite expired"
                      : pi.emailed ? `E-mail sent${pi.contactEmail ? ` · ${pi.contactEmail}` : ""}`
                      : "No public e-mail found — reach out via the provided links";
                    const color = claimed ? "var(--up)" : pi.emailed ? "var(--info)" : "var(--warn)";
                    const bg = claimed ? "var(--up-soft)" : pi.emailed ? "rgba(96,165,250,0.12)" : "rgba(245,179,66,0.12)";
                    return (
                      <div key={i} style={{ background: "var(--bg-1)", padding: "11px 16px", display: "flex", alignItems: "center", gap: 12 }}>
                        <div className="avatar" style={{ width: 32, height: 32, fontSize: 13 }}>
                          {pi.avatarUrl ? <img src={pi.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (pi.displayName ?? pi.handle)[0]}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{pi.displayName ?? `@${pi.handle}`}</div>
                          <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{pi.platform} · @{pi.handle}</div>
                        </div>
                        <span style={{ fontSize: 10.5, fontFamily: "var(--font-mono)", padding: "3px 9px", borderRadius: 4, background: bg, color, border: "1px solid var(--line-2)", whiteSpace: "nowrap", maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}>
                          {pi.emailed ? "✉️ " : ""}{label}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div style={{ padding: "9px 16px", fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
                  These creators aren’t on Klout yet. Once they claim their profile, the invite becomes a real application here.
                </div>
              </div>
            )}

            {c.status === "FUNDED" && !c.deal && (
              <div style={{ padding: "11px 16px", borderTop: "1px solid var(--line-1)", fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
                Accepting one opens the deal on-chain — all other applications/invites auto-expire. No accepted deal by the deadline → the pool auto-refunds (5% fee non-refundable).
              </div>
            )}
            {err && <div style={{ padding: "10px 16px", fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{err}</div>}
          </MPanel>
        ))}

        {tab === "verification" && (
          <MPanel title="Verification" accent="var(--warn)" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>deterministic · challenge window</span>}>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {milestones.filter((m) => m.verifyVerdict || m.evidence).map((m) => (
                <div key={m.id} style={{ background: "var(--bg-1)", padding: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, gap: 12 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 500 }}>Milestone {m.index + 1}: {m.title}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="mono tabular" style={{ fontSize: 14, fontWeight: 500 }}>{fmtUsdc(m.amountUsdc)}</span>
                      <MStatus status={m.status} size="sm" />
                    </div>
                  </div>
                  {m.status === "TRACKING" && m.metric && (
                    <div style={{ marginBottom: 12, padding: "10px 13px", background: "rgba(106,160,255,0.06)", border: "1px solid rgba(106,160,255,0.25)", borderRadius: 8 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, color: "var(--info)", fontWeight: 500 }}>
                        <span className="live-dot" style={{ width: 7, height: 7, borderRadius: 999, background: "var(--info)" }} />
                        Tracking {m.metric.label ?? m.metric.key ?? "metric"} — {(m.metric.current ?? 0).toLocaleString()} / {(m.metric.target ?? 0).toLocaleString()}
                      </div>
                      <div style={{ marginTop: 9 }}><Bar pct={m.metric.pct ?? 0} color="var(--info)" h={5} /></div>
                    </div>
                  )}
                  {m.verifyVerdict && <VerdictView verdict={m.verifyVerdict} />}
                  {m.status === "APPROVED_PENDING_RELEASE" && (
                    <div style={{ marginTop: 12 }}>
                      <ReleaseHold amountUsdc={m.amountUsdc} releaseEligibleAt={m.releaseEligibleAt} brandSide
                        onDispute={async (reason) => {
                          const { openDispute } = await import("@/lib/marketplace");
                          await openDispute({ dealId: c.deal!.id, milestoneIndex: m.index, reason });
                          reload();
                        }} />
                    </div>
                  )}
                  {m.status === "APPROVED" && m.releaseTx && (
                    <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 9, padding: "10px 13px", background: "var(--up-soft)", border: "1px solid rgba(61,220,151,0.3)", borderRadius: 8, fontSize: 12.5, color: "var(--up)", fontWeight: 500 }}>
                      <Icon.check /> Released after the hold · <Addr value={m.releaseTx} />
                    </div>
                  )}
                </div>
              ))}
              {milestones.filter((m) => m.verifyVerdict || m.evidence).length === 0 && (
                <div style={{ background: "var(--bg-1)", padding: 24, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>
                  {isQuest ? "Quest submissions verify on-submit; thresholds re-poll periodically; final re-check at settlement." : "No deliverables submitted yet."}
                </div>
              )}
            </div>
          </MPanel>
        )}

        {tab === "escrow" && (
          <MPanel title="On-Chain Escrow" right={c.escrowCampaignPda ? <Addr value={c.escrowCampaignPda} label="campaign" kind="address" /> : undefined}>
            <div style={{ padding: 16 }}>
              {c.escrowOnChain ? (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 16 }}>
                    {[
                      { k: "Funded", v: fmtUsdc(c.escrowOnChain.totalAmount) },
                      { k: "Released", v: fmtUsdc(c.escrowOnChain.releasedAmount) },
                      { k: "Fee Paid", v: fmtUsdc(c.escrowOnChain.feePaid) },
                    ].map((s, i) => (
                      <div key={i} style={{ padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                        <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase" }}>{s.k}</div>
                        <div className="mono tabular" style={{ fontSize: 19, fontWeight: 500, marginTop: 4 }}>{s.v}</div>
                      </div>
                    ))}
                  </div>
                  <Bar pct={(Number(c.escrowOnChain.releasedAmount) / Math.max(1, Number(c.escrowOnChain.totalAmount))) * 100} color="var(--up)" />
                </>
              ) : (
                <div style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>Not funded on-chain yet.</div>
              )}
              {events.length > 0 && (
                <div style={{ marginTop: 16, display: "grid", gap: 1, background: "var(--line-1)", border: "1px solid var(--line-1)", borderRadius: 6, overflow: "hidden" }}>
                  {events.map((t, i) => (
                    <div key={i} style={{ display: "grid", gridTemplateColumns: "1.5fr auto auto", gap: 8, padding: "8px 11px", background: "var(--bg-1)", alignItems: "center", fontSize: 11.5 }}>
                      <span className="mono" style={{ color: "var(--ink-1)" }}>{t.kind.replace(/Event$/, "")}</span>
                      <span className="mono tabular" style={{ color: "var(--ink-0)", textAlign: "right" }}>{t.amountUsdc ? fmtUsdc(t.amountUsdc) : ""}</span>
                      <Addr value={t.txSignature} />
                    </div>
                  ))}
                </div>
              )}
              {isQuest && <QuestReclaim c={c} onChanged={reload} />}
            </div>
          </MPanel>
        )}
      </section>
    </div>
  );
}


// Brand reclaims the unclaimed quest remainder after the claim window (L12 —
// never forfeits to the treasury). Brand-signed via backend-built instructions.
function QuestReclaim({ c, onChanged }: { c: MktCampaign; onChanged: () => void }) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [busy, setBusy] = React.useState(false);
  const [msg, setMsg] = React.useState("");

  const unreleased = c.escrowOnChain
    ? Number(c.escrowOnChain.totalAmount) - Number(c.escrowOnChain.releasedAmount)
    : 0;
  const windowEnd = c.questClaimWindowEnd ? new Date(c.questClaimWindowEnd) : null;
  const windowOver = !!windowEnd && windowEnd.getTime() <= Date.now();
  if (!c.merkleRoot || unreleased <= 0) return null;

  return (
    <div style={{ marginTop: 16, padding: "13px 15px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 12.5, color: "var(--ink-1)", lineHeight: 1.5 }}>
          <strong>{fmtUsdc(String(unreleased))}</strong> unclaimed{windowEnd ? ` · claim window ${windowOver ? "ended" : "ends"} ${windowEnd.toLocaleDateString()}` : ""}
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>
            After the window, the remainder returns to your wallet — it never forfeits to the platform.
          </div>
        </div>
        <button disabled={!windowOver || busy || !wallet.connected} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
          onClick={async () => {
            setBusy(true); setMsg("");
            try {
              const { instructions } = await reclaimInit(c.id);
              const sig = await signAndSendInstructions(wallet, connection, instructions);
              setMsg(`Reclaimed · ${sig.slice(0, 12)}…`);
              onChanged();
            } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
          }}>
          {busy ? "Reclaiming…" : windowOver ? "Reclaim unclaimed funds" : "Available after the window"}
        </button>
      </div>
      {msg && <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--info)", fontFamily: "var(--font-mono)" }}>{msg}</div>}
    </div>
  );
}
