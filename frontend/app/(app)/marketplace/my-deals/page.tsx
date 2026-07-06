"use client";

// Marketplace — Creator Dashboard "My Deals" (ported from page-mydeals.jsx)

import React from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  getMktMe, respondToInvite, submitMilestone, claimInit, signAndSendInstructions,
  reportEscrowTx, fmtUsdc, MktMe,
} from "@/lib/marketplace";
import { MPanel, MStatus, Bar, Addr, Icon, VerdictView, ReleaseHold } from "@/components/marketplace/ui";
import { useAvatarUpload } from "@/lib/hooks";
import { getMyAgencyLinks, respondToRosterInvite, revokeRosterLink, MyAgencyLink } from "@/lib/agency";

export default function MyDealsPage() {
  const [me, setMe] = React.useState<MktMe | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const reload = React.useCallback(async () => {
    try { const m = await getMktMe(); setMe(m); setErr(null); } // clear stale error on success
    catch (e: any) { setErr(e.message); }
  }, []);
  React.useEffect(() => { reload(); }, [reload]);

  // §7b: auto-refresh while any milestone is being verified (verifier runs async; job cadence ~5s).
  // Self-clearing — the interval stops as soon as nothing is pending, and on unmount (no leak).
  const hasPendingVerify = !!me?.deals?.some((d) => d.milestones?.some((m) => ["VERIFYING", "TRACKING"].includes(m.status)));
  React.useEffect(() => {
    if (!hasPendingVerify) return;
    let active = true;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => { await reload(); if (active) t = setTimeout(tick, 5000); }; // no overlapping polls
    t = setTimeout(tick, 5000);
    return () => { active = false; clearTimeout(t); };
  }, [hasPendingVerify, reload]);

  // §6a/§13: change the creator's profile photo from the marketplace home (same uploadAvatar fn as creator/page).
  const avatar = useAvatarUpload(() => { reload(); });

  // Only show the full-page error on the INITIAL load (no data yet) — a transient poll
  // failure after deals are shown must not blank a populated page.
  if (err && !me) {
    return (
      <div style={{ padding: 80, textAlign: "center" }}>
        <div style={{ fontSize: 15, color: "var(--ink-1)", marginBottom: 8 }}>Connect your creator wallet</div>
        <div style={{ fontSize: 12.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{err}</div>
      </div>
    );
  }
  if (!me) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const lifetime = me.payouts.reduce((s, p) => s + Number(p.amountUsdc ?? 0), 0);
  const inEscrow = me.deals.filter((d) => ["ACTIVE", "COMPLETING"].includes(d.status))
    .reduce((s, d) => s + d.milestones.filter((m) => !["APPROVED", "REFUNDED"].includes(m.status)).reduce((a, m) => a + Number(m.amountUsdc), 0), 0);

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "32px 32px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <button
              type="button"
              className="avatar"
              onClick={avatar.open}
              title={avatar.state === "uploading" ? "Uploading…" : "Change profile photo"}
              aria-label="Change profile photo"
              style={{ width: 56, height: 56, fontSize: 26, cursor: avatar.state === "uploading" ? "wait" : "pointer", position: "relative", overflow: "hidden", border: "none", padding: 0 }}
            >
              {(avatar.preview || me.creator.avatarUrl)
                ? <img src={avatar.preview || me.creator.avatarUrl || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                : me.creator.displayName[0]}
            </button>
            <input ref={avatar.inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={avatar.onFileChange} style={{ display: "none" }} />
            <div>
              <h1 style={{ fontSize: 30, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{me.creator.displayName}</h1>
              <div style={{ fontSize: 12.5, color: "var(--ink-2)", fontFamily: "var(--font-mono)", marginTop: 5 }}>
                ${me.creator.handle} · Klout Score {me.creator.score} · {me.creator.dealsCompleted} deals completed
              </div>
              {avatar.state === "error" && avatar.error && (
                <div style={{ fontSize: 11, color: "var(--down)", marginTop: 3 }}>{avatar.error}</div>
              )}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 22, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
            {[
              { k: "Lifetime Earned", v: fmtUsdc(String(lifetime)), c: "var(--lime)" },
              { k: "In Escrow", v: fmtUsdc(String(inEscrow)), c: "var(--up)" },
              { k: "Active Deals", v: me.deals.filter((d) => d.status === "ACTIVE").length, c: "var(--ink-0)" },
            ].map((s, i) => (
              <div key={i} style={{ padding: "13px 22px", borderRight: i < 2 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, marginTop: 3, color: s.c as string }}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px", display: "flex", flexDirection: "column", gap: 20 }}>
        {me.invites.length > 0 && <InviteInbox me={me} onChanged={reload} />}
        <AgencyPanel />
        {me.questWins.length > 0 && <QuestWins me={me} onChanged={reload} />}
        {me.deals.map((d) => <DealCard key={d.id} deal={d} onChanged={reload} />)}
        {me.applications.length > 0 && (
          <MPanel title="My Applications">
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {me.applications.map((a) => (
                <Link key={a.id} href={`/marketplace/campaigns/${a.campaignId}`} style={{ textDecoration: "none" }}>
                  <div style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14, cursor: "pointer" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-0)" }}>{a.title}</div>
                      <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>{a.brand}{a.proposedRateUsdc ? ` · proposed ${fmtUsdc(a.proposedRateUsdc)}` : ""}</div>
                    </div>
                    <MStatus status={a.status} size="sm" />
                  </div>
                </Link>
              ))}
            </div>
          </MPanel>
        )}
        {me.payouts.length > 0 && (
          <MPanel title="Payout History" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{fmtUsdc(String(lifetime))} lifetime</span>}>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {me.payouts.map((p, i) => (
                <div key={i} style={{ background: "var(--bg-1)", padding: "12px 18px", display: "flex", alignItems: "center", gap: 14 }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: "var(--ink-0)" }}>{p.campaign ?? p.kind.replace(/Event$/, "")}</div>
                  <span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{new Date(p.timestamp).toLocaleDateString()}</span>
                  <span className="mono tabular" style={{ color: "var(--up)", fontWeight: 500 }}>+{fmtUsdc(p.amountUsdc ?? "0")}</span>
                  <Addr value={p.tx} />
                </div>
              ))}
            </div>
          </MPanel>
        )}
        {me.deals.length === 0 && me.invites.length === 0 && (
          <div style={{ padding: "50px 0", textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>
            No deals yet — <Link href="/marketplace" style={{ color: "var(--lime)" }}>browse open campaigns</Link>.
          </div>
        )}
      </section>
    </div>
  );
}

// The creator's agency relationship — shown + managed here (separate from the /creator exchange side).
// ACTIVE link (joined via invite-link click, or accepted) → "Managed by … · Leave".
// PENDING link (agency added you directly) → Accept / Decline. Self-fetches; independent of MktMe.
function AgencyPanel() {
  const [links, setLinks] = React.useState<MyAgencyLink[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    getMyAgencyLinks().then((d) => { setLinks(d.links); setErr(null); }).catch((e: any) => setErr(e?.message || "load failed"));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  // A transient fetch failure must NOT silently hide a PENDING invite — my-deals is the only
  // creator-side surface for it. Show a retry instead of pretending there are no invites.
  if (err && !links) {
    return (
      <MPanel title="Agency" accent="var(--lime)">
        <div style={{ padding: 16, display: "flex", alignItems: "center", gap: 12, fontSize: 12.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>
          Couldn’t load your agency invites.
          <button onClick={load} className="btn btn-ghost" style={{ padding: "4px 10px", fontSize: 12 }}>Retry</button>
        </div>
      </MPanel>
    );
  }
  if (!links || links.length === 0) return null;

  // Every mutation surfaces the server's error (e.g. 409 "already have an active agency") instead of
  // failing silently as an unhandled rejection.
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try {
      await fn();
      load();
      // Tell the (persistent) nav badge to re-read its pending count — it won't remount on its own.
      if (typeof window !== "undefined") window.dispatchEvent(new Event("klout:agency-invites-changed"));
    }
    catch (e: any) { alert(e?.message || "Something went wrong"); }
    finally { setBusy(null); }
  };

  return (
    <MPanel title="Agency" accent="var(--lime)">
      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {links.map((l) => {
          const pct = (l.commissionBps / 100).toFixed(l.commissionBps % 100 === 0 ? 0 : 2);
          return (
            <div key={l.id} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
              <div className="avatar" style={{ width: 40, height: 40, fontSize: 18, overflow: "hidden" }}>
                {l.agency.logoUrl ? <img src={l.agency.logoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : l.agency.name[0]}
              </div>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>
                    {l.status === "ACTIVE" ? `Managed by ${l.agency.name}` : `${l.agency.name} wants to manage you`}
                  </span>
                  <MStatus status={l.status === "ACTIVE" ? "ACTIVE" : "PENDING"} size="sm" />
                </div>
                <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>{pct}% commission on platform earnings</div>
              </div>
              {l.status === "PENDING" ? (
                <div style={{ display: "flex", gap: 8 }}>
                  <button disabled={busy === l.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                    onClick={() => act(l.id, () => respondToRosterInvite(l.id, true))}>
                    <Icon.check /> Accept
                  </button>
                  <button disabled={busy === l.id} className="btn btn-ghost" style={{ padding: "8px 14px", fontSize: 12.5 }}
                    onClick={() => act(l.id, () => respondToRosterInvite(l.id, false))}>
                    Decline
                  </button>
                </div>
              ) : (
                <button disabled={busy === l.id} className="btn btn-ghost" style={{ padding: "8px 14px", fontSize: 12.5, color: "var(--down)" }}
                  onClick={() => act(l.id, () => revokeRosterLink(l.id))}>
                  Leave agency
                </button>
              )}
            </div>
          );
        })}
      </div>
    </MPanel>
  );
}

function InviteInbox({ me, onChanged }: { me: MktMe; onChanged: () => void }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  return (
    <MPanel title="Invites — Brands Want to Work With You" accent="var(--info)"
      right={<span style={{ fontSize: 11, color: "var(--info)", fontFamily: "var(--font-mono)" }}>{me.invites.length} pending</span>}>
      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {me.invites.map((inv) => (
          <div key={inv.id} style={{ background: "var(--bg-1)", padding: 16 }}>
            <div style={{ display: "flex", gap: 13, alignItems: "flex-start" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{inv.brand} wants to work with you</span>
                  <MStatus status="INVITED" size="sm" />
                </div>
                {inv.pitch && <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 5, lineHeight: 1.5 }}>"{inv.pitch}"</div>}
                <Link href={`/marketplace/campaigns/${inv.campaignId}`} style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 9, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--lime)", textDecoration: "none" }}>
                  {inv.title} <Icon.ext />
                </Link>
              </div>
              {inv.proposedRateUsdc && (
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div className="mono tabular" style={{ fontSize: 17, fontWeight: 500 }}>{fmtUsdc(inv.proposedRateUsdc)}</div>
                  <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>offered</div>
                </div>
              )}
            </div>
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <button disabled={busy === inv.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                onClick={async () => { setBusy(inv.id); try { await respondToInvite(inv.id, "accept"); onChanged(); } finally { setBusy(null); } }}>
                <Icon.check /> Accept invite
              </button>
              <button disabled={busy === inv.id} className="btn btn-ghost" style={{ padding: "8px 14px", fontSize: 12.5 }}
                onClick={async () => { setBusy(inv.id); try { await respondToInvite(inv.id, "decline"); onChanged(); } finally { setBusy(null); } }}>
                Decline
              </button>
            </div>
          </div>
        ))}
      </div>
    </MPanel>
  );
}

function QuestWins({ me, onChanged }: { me: MktMe; onChanged: () => void }) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string>>({});
  return (
    <MPanel title="Quest Wins — Claim Your USDC" accent="var(--lime)">
      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {me.questWins.map((w) => (
          <div key={w.campaignId} style={{ background: "var(--bg-1)", padding: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 14, fontWeight: 500 }}>{w.title}</div>
              <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>{w.brand}</div>
            </div>
            <span className="mono tabular" style={{ fontSize: 17, fontWeight: 600, color: "var(--lime)" }}>{fmtUsdc(w.amountUsdc)}</span>
            {w.claimed ? (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "var(--up)", fontSize: 12.5, fontWeight: 500 }}>
                <Icon.check /> Claimed {w.claimTx && <Addr value={w.claimTx} />}
              </span>
            ) : (
              <button disabled={busy === w.campaignId} className="btn btn-primary" style={{ padding: "9px 16px", fontSize: 13 }}
                onClick={async () => {
                  setBusy(w.campaignId);
                  try {
                    const { instructions } = await claimInit(w.campaignId);
                    const sig = await signAndSendInstructions(wallet, connection, instructions);
                    // index the claim NOW (idempotent) — otherwise the reload races the webhook and
                    // the button stays visible until a manual refresh ("Already claimed" on re-click)
                    await reportEscrowTx(sig).catch(() => null);
                    setMsg((m) => ({ ...m, [w.campaignId]: `Claimed — ${sig.slice(0, 12)}…` }));
                    onChanged();
                  } catch (e: any) { setMsg((m) => ({ ...m, [w.campaignId]: e.message })); }
                  finally { setBusy(null); }
                }}>
                {busy === w.campaignId ? "Claiming…" : "Claim via Merkle proof"}
              </button>
            )}
            {msg[w.campaignId] && <div style={{ width: "100%", fontSize: 11.5, color: "var(--info)", fontFamily: "var(--font-mono)" }}>{msg[w.campaignId]}</div>}
          </div>
        ))}
      </div>
    </MPanel>
  );
}

function DealCard({ deal, onChanged }: { deal: MktMe["deals"][number]; onChanged: () => void }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string>>({});
  // ONE post link for the whole deal — submitted to every post-based milestone via the
  // existing per-milestone endpoint; the jobs verify + track each from there. CLICKS-in-BIO
  // milestones verify via the profile, so they're confirmed separately (one tap) below.
  const [dealUrl, setDealUrl] = React.useState("");
  const [dealBusy, setDealBusy] = React.useState(false);
  const [dealMsg, setDealMsg] = React.useState("");
  const needLink = deal.milestones.filter(
    (m) => m.trackedLink?.location !== "BIO" && ["PENDING", "REJECTED", "VERIFYING"].includes(m.status)
  );
  const submitDealUrl = async () => {
    setDealBusy(true); setDealMsg("");
    try {
      for (const m of needLink) await submitMilestone(m.id, dealUrl.trim());
      setDealUrl(""); onChanged();
    } catch (e: any) { setDealMsg(e.message); }
    finally { setDealBusy(false); }
  };
  return (
    <MPanel title={`${deal.brand} Deal`}
      right={<span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
        <MStatus status={deal.status} size="sm" />
        <Link href={`/marketplace/campaigns/${deal.campaignId}`} style={{ fontSize: 11.5, color: "var(--ink-2)", display: "inline-flex", alignItems: "center", gap: 4, textDecoration: "none" }}>open <Icon.ext /></Link>
      </span>}>
      <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--line-1)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontSize: 15, fontWeight: 500 }}>{deal.title}</div>
        <span className="mono tabular" style={{ fontSize: 16, fontWeight: 500 }}>{fmtUsdc(deal.totalUsdc)}</span>
      </div>

      {/* ONE post link for the WHOLE deal — verifies every post-based milestone at once. */}
      {deal.status === "ACTIVE" && needLink.length > 0 && (
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)" }}>
          <div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 7 }}>
            Your post link <span style={{ textTransform: "none", color: "var(--ink-4)" }}>— one link, we verify every milestone against it</span>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={dealUrl} onChange={(e) => setDealUrl(e.target.value)} placeholder="Paste your post / video URL…"
              style={{ flex: 1, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "9px 11px", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 12.5, outline: "none" }} />
            <button disabled={dealBusy || !dealUrl.trim()} className="btn btn-primary" style={{ padding: "9px 16px", fontSize: 12.5, whiteSpace: "nowrap" }}
              onClick={submitDealUrl}>Submit & verify</button>
          </div>
          {dealMsg && <div style={{ marginTop: 7, fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{dealMsg}</div>}
        </div>
      )}

      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {deal.milestones.map((m) => (
          <div key={m.id} style={{ background: "var(--bg-1)", padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 500 }}>{m.index + 1}. {m.title}</div>
                <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 2 }}>
                  {m.deadline && <>due {new Date(m.deadline).toLocaleDateString()}</>}
                  {m.releaseTx && <> · released <Addr value={m.releaseTx} /></>}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <span className="mono tabular" style={{ fontSize: 15, fontWeight: 500 }}>{fmtUsdc(m.amountUsdc)}</span>
                <MStatus status={m.status} size="sm" />
              </div>
            </div>

            {/* CLICKS milestone: the creator's branded tracked link to place + live count */}
            {m.trackedLink && m.status !== "APPROVED" && (
              <div style={{ marginTop: 12, padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                <div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 7 }}>
                  Your tracked link — place it {m.trackedLink.location === "BIO" ? "in your bio" : "in your post"}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <code style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12.5, color: "var(--lime)", fontFamily: "var(--font-mono)" }}>{m.trackedLink.url}</code>
                  <button onClick={() => navigator.clipboard?.writeText(m.trackedLink!.url)} className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11.5, flexShrink: 0 }}>Copy</button>
                </div>
                <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--info)", fontFamily: "var(--font-mono)" }}>
                  {m.trackedLink.clicks} unique click{m.trackedLink.clicks === 1 ? "" : "s"} so far{m.metric?.target ? ` · goal ${m.metric.target.toLocaleString()}` : ""}
                </div>
              </div>
            )}

            {m.status === "APPROVED_PENDING_RELEASE" && (
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                {m.verifyVerdict && <VerdictView verdict={m.verifyVerdict} compact />}
                <ReleaseHold amountUsdc={m.amountUsdc} releaseEligibleAt={m.releaseEligibleAt} brandName={deal.brand} />
              </div>
            )}
            {m.status === "VERIFYING" && (
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8, fontSize: 12.5, color: "var(--warn)" }}>
                  <span className="live-dot" style={{ width: 7, height: 7, borderRadius: 999, background: "var(--warn)" }} />
                  Running deterministic verification — post fetch + required elements + author binding…
                </div>
                {/* wrong link? just re-paste it in the single field above — it re-verifies every milestone */}
              </div>
            )}
            {m.status === "TRACKING" && m.metric && (
              <div style={{ marginTop: 12, padding: "12px 14px", background: "rgba(106,160,255,0.06)", border: "1px solid rgba(106,160,255,0.25)", borderRadius: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 12.5, color: "var(--info)", fontWeight: 500 }}>
                  <span className="live-dot" style={{ width: 7, height: 7, borderRadius: 999, background: "var(--info)" }} />
                  Tracking {m.metric.label ?? "metric"} — {m.metric.current ?? 0} / {m.metric.target ?? "?"}
                </div>
                <div style={{ marginTop: 9 }}><Bar pct={m.metric.pct ?? 0} color="var(--info)" h={5} /></div>
              </div>
            )}
            {(m.status === "PENDING" || m.status === "REJECTED") && deal.status === "ACTIVE" && (
              <div style={{ marginTop: 12 }}>
                {m.status === "REJECTED" && m.verifyVerdict && <div style={{ marginBottom: 10 }}><VerdictView verdict={m.verifyVerdict} compact /></div>}
                {/* CLICKS-in-BIO is the ONLY per-milestone action: confirm the bio link once (verified via the profile). Everything else is covered by the single post-link field above. */}
                {m.trackedLink?.location === "BIO" ? (
                  <button disabled={busy === m.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                    onClick={async () => {
                      setBusy(m.id);
                      try { await submitMilestone(m.id); onChanged(); }
                      catch (e: any) { setMsg((x) => ({ ...x, [m.id]: e.message })); }
                      finally { setBusy(null); }
                    }}>I've added the link — verify placement</button>
                ) : (
                  <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Awaiting your post link above.</div>
                )}
                {msg[m.id] && <div style={{ marginTop: 7, fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{msg[m.id]}</div>}
              </div>
            )}
          </div>
        ))}
      </div>
    </MPanel>
  );
}
