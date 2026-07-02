"use client";

// Marketplace — Campaign Detail + Apply / Participate (ported from page-campaign.jsx)

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  getMktCampaign, getMktCampaignEvents, applyToCampaign, participateInQuest, submitTask,
  fmtUsdc, toRawUsdc, MktCampaign, MktEscrowEvent,
} from "@/lib/marketplace";
import {
  BrandLogo, ModeBadge, MStatus, Platforms, MPanel, Bar, Addr, VerdictView,
  ReleaseHold, Icon, TASK_LABELS,
} from "@/components/marketplace/ui";

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = React.useState<MktCampaign | null>(null);
  const [events, setEvents] = React.useState<MktEscrowEvent[]>([]);
  const [err, setErr] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    if (!id) return;
    try {
      const [camp] = await Promise.all([getMktCampaign(id), getMktCampaignEvents(id).then(setEvents).catch(() => {})]);
      setC(camp); setErr(null); // clear any stale poll error on success
    } catch (e: any) {
      setErr(e.message);
    }
  }, [id]);
  React.useEffect(() => { reload(); }, [reload]);

  // §7b: auto-refresh while a submission/milestone is being verified (async verifier, ~5s job cadence).
  // Self-clearing — the interval stops once nothing is pending and on unmount (no leak).
  const hasPendingVerify = !!(
    c?.mySubmissions?.some((s) => s.status === "VERIFYING") ||
    c?.deal?.milestones?.some((m) => ["VERIFYING", "TRACKING"].includes(m.status))
  );
  React.useEffect(() => {
    if (!hasPendingVerify) return;
    let active = true;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => { await reload(); if (active) t = setTimeout(tick, 5000); }; // no overlap: schedule next only after this finishes
    t = setTimeout(tick, 5000);
    return () => { active = false; clearTimeout(t); };
  }, [hasPendingVerify, reload]);

  // Only blank the whole page on error during the INITIAL load — a transient poll failure
  // after data is shown must not flip a populated page into the error state.
  if (err && !c) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{err}</div>;
  if (!c) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const isQuest = c.mode === "QUEST";

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      {/* breadcrumb */}
      <div style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
          <Link href="/marketplace" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Browse</Link>
          <span>›</span>
          {c.brand && <Link href={`/marketplace/brands/${c.brandId}`} style={{ color: "var(--ink-2)", textDecoration: "none" }}>{c.brand.name}</Link>}
          <span>›</span>
          <span style={{ color: "var(--ink-1)" }}>{c.title}</span>
        </div>
      </div>

      {/* HEADER */}
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "28px 32px 24px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 320 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <BrandLogo brand={c.brand} size={52} />
                <div>
                  <Link href={`/marketplace/brands/${c.brandId}`} style={{ fontSize: 13, fontWeight: 600, color: "var(--ink-1)", textDecoration: "none" }}>{c.brand?.name}</Link>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
                    <ModeBadge mode={c.mode} /><MStatus status={c.status} />
                  </div>
                </div>
              </div>
              <h1 style={{ fontSize: 32, fontWeight: 500, letterSpacing: "-0.03em", margin: "16px 0 0", maxWidth: 640, lineHeight: 1.1 }}>{c.title}</h1>
              <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 12, fontSize: 12.5, color: "var(--ink-2)", fontFamily: "var(--font-mono)", flexWrap: "wrap" }}>
                <Platforms list={c.platforms} />
                {c.category && <><span style={{ color: "var(--ink-4)" }}>·</span><span>{c.category}</span></>}
                {c.endAt && <><span style={{ color: "var(--ink-4)" }}>·</span><span>Deadline {new Date(c.endAt).toLocaleDateString()}</span></>}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>{isQuest ? "Prize Pool" : "Deal Budget"}</div>
              <div className="mono tabular" style={{ fontSize: 40, fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1, marginTop: 4 }}>{fmtUsdc(c.budgetUsdc)}</div>
              <div style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 4 }}>USDC · in escrow</div>
            </div>
          </div>
        </div>
      </section>

      {/* BODY */}
      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px", display: "grid", gridTemplateColumns: "1fr 360px", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <MPanel title="The Brief">
            <div style={{ padding: 18, fontSize: 14, color: "var(--ink-1)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{c.description}</div>
          </MPanel>

          {isQuest ? <QuestTasks c={c} onSubmitted={reload} /> : <DealMilestones c={c} />}
          {!isQuest && c.applications && c.applications.length > 0 && <Applicants c={c} />}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20, position: "sticky", top: 70 }}>
          <ActionCard c={c} onChanged={reload} />
          <EscrowPanel c={c} events={events} />
          {c.brand && <BrandMini c={c} />}
        </div>
      </section>
    </div>
  );
}

function DealMilestones({ c }: { c: MktCampaign }) {
  const milestones = c.deal?.milestones ?? [];
  const def = c.milestonesDef ?? [];
  return (
    <MPanel title="Milestones & Escrow Release" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>pro-rata · {(milestones.length || def.length)} steps</span>}>
      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {(milestones.length > 0 ? milestones : def.map((d, i) => ({ id: String(i), index: i, title: d.title, amountUsdc: d.amountUsdc, status: "PENDING", deadline: d.deadline ?? null, evidence: null, verifyVerdict: null, metric: null, releaseTx: null, releaseEligibleAt: null, approvedAt: null }))).map((m) => (
          <div key={m.id} style={{ background: "var(--bg-1)", padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                <div style={{ width: 26, height: 26, borderRadius: 6, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "var(--bg-2)", border: "1px solid var(--line-2)", fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-2)" }}>{m.index + 1}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-0)" }}>{m.title}</div>
                  <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 2 }}>
                    {m.deadline && <>due {new Date(m.deadline).toLocaleDateString()}</>}
                    {m.releaseTx && <> · released <Addr value={m.releaseTx} /></>}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <span className="mono tabular" style={{ fontSize: 16, fontWeight: 500 }}>{fmtUsdc(m.amountUsdc)}</span>
                <MStatus status={m.status} size="sm" />
              </div>
            </div>
            {(m.verifyVerdict || m.status === "APPROVED_PENDING_RELEASE") && (
              <div style={{ marginTop: 12, paddingLeft: 38, display: "grid", gap: 10 }}>
                {m.verifyVerdict && <VerdictView verdict={m.verifyVerdict} compact={m.status === "APPROVED"} />}
                {m.status === "APPROVED_PENDING_RELEASE" && <ReleaseHold amountUsdc={m.amountUsdc} releaseEligibleAt={m.releaseEligibleAt} brandName={c.brand?.name} />}
              </div>
            )}
          </div>
        ))}
      </div>
    </MPanel>
  );
}

function QuestTasks({ c, onSubmitted }: { c: MktCampaign; onSubmitted: () => void }) {
  const tasks = c.tasks ?? [];
  const perWinner = c.winnerCount ? Math.floor(Number(c.budgetUsdc) / c.winnerCount) : 0;
  const claimedPct = c.winnerCount ? Math.round(((c.claimedWinners ?? 0) / c.winnerCount) * 100) : 0;
  const [urls, setUrls] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<Record<string, string>>({});
  const open = ["FUNDED", "ACTIVE"].includes(c.status);

  return (
    <>
      <MPanel title="Tasks to Complete" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{c.questType} · all required</span>}>
        <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
          {tasks.map((t) => (
            <div key={t.id} style={{ background: "var(--bg-1)", padding: 15, display: "flex", gap: 12, alignItems: "flex-start" }}>
              <div style={{ width: 26, height: 26, borderRadius: 6, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "var(--bg-2)", border: "1px solid var(--line-2)", color: "var(--ink-2)" }}><Platforms list={[t.platform]} size={12} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-0)" }}>{TASK_LABELS[t.type] ?? t.type}</span>
                  {(() => { const p = t.params as any; const tag = p.hashtag ?? p.cashtag ?? p.mention ?? p.account ?? p.link; return tag ? <span className="mono" style={{ fontSize: 11.5, color: "var(--lime)" }}>{String(tag)}</span> : null; })()}
                  {(t.params as any).minMetric != null && <span className="mono" style={{ fontSize: 11, color: "var(--info)" }}>min {String((t.params as any).metricKey ?? "metric").toLowerCase()} {Number((t.params as any).minMetric).toLocaleString()}</span>}
                  {(() => { const sub = (c.mySubmissions ?? []).find((s) => s.taskId === t.id); return sub ? <MStatus status={sub.status} size="sm" /> : null; })()}
                </div>
                {/* the creator's own deterministic verdict for this task (P7) */}
                {(() => { const sub = (c.mySubmissions ?? []).find((s) => s.taskId === t.id); return sub?.verdict ? <div style={{ marginTop: 8 }}><VerdictView verdict={sub.verdict} compact /></div> : null; })()}
                {open && t.type === "TELEGRAM_JOIN" && (
                  <div style={{ marginTop: 10 }}>
                    <button disabled={busy === t.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                      onClick={async () => {
                        setBusy(t.id);
                        try {
                          const { verifyTelegramTask, getTelegramLink } = await import("@/lib/marketplace");
                          try {
                            const r = await verifyTelegramTask(t.id);
                            setMsg((m) => ({ ...m, [t.id]: r.joined ? "✓ Join verified" : `Not a member (${r.detail})` }));
                            onSubmitted();
                          } catch (e: any) {
                            if (String(e.message).toLowerCase().includes("not linked")) {
                              const { link } = await getTelegramLink();
                              if (link) window.open(link, "_blank");
                              setMsg((m) => ({ ...m, [t.id]: "Connect Telegram in the bot (tab opened), then verify again." }));
                            } else setMsg((m) => ({ ...m, [t.id]: e.message }));
                          }
                        } finally { setBusy(null); }
                      }}>{busy === t.id ? "Checking…" : "Verify join"}</button>
                  </div>
                )}
                {/* FOLLOW: no post — verified via your followings, one click */}
                {open && t.type === "FOLLOW" && (
                  <div style={{ marginTop: 10 }}>
                    <button disabled={busy === t.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                      onClick={async () => {
                        setBusy(t.id);
                        try { await submitTask(t.id, ""); setMsg((m) => ({ ...m, [t.id]: "Checking your follow…" })); onSubmitted(); }
                        catch (e: any) { setMsg((m) => ({ ...m, [t.id]: e.message })); }
                        finally { setBusy(null); }
                      }}>{busy === t.id ? "Checking…" : "Verify follow"}</button>
                  </div>
                )}
                {/* CLICKS task: the creator's per-participant tracked link + live count */}
                {open && t.type === "LINK_CLICKS" && (() => {
                  const tl = (c.myTrackedLinks ?? []).find((x) => x.taskId === t.id);
                  if (!tl) return <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Join the quest to get your tracked link.</div>;
                  const goal = (t.params as any).minMetric;
                  return (
                    <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                      <div style={{ padding: "10px 12px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                        <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>Your tracked link — place it {tl.location === "BIO" ? "in your bio" : "in your post"}</div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <code style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12.5, color: "var(--lime)", fontFamily: "var(--font-mono)" }}>{tl.url}</code>
                          <button onClick={() => navigator.clipboard?.writeText(tl.url)} className="btn btn-ghost" style={{ padding: "5px 10px", fontSize: 11.5, flexShrink: 0 }}>Copy</button>
                        </div>
                        <div style={{ marginTop: 7, fontSize: 11.5, color: "var(--info)", fontFamily: "var(--font-mono)" }}>{tl.clicks} unique click{tl.clicks === 1 ? "" : "s"}{goal ? ` · goal ${Number(goal).toLocaleString()}` : ""}</div>
                      </div>
                      {tl.location === "BIO" ? (
                        <button disabled={busy === t.id} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5, width: "fit-content" }}
                          onClick={async () => { setBusy(t.id); try { await submitTask(t.id, ""); setMsg((m) => ({ ...m, [t.id]: "Verifying placement…" })); onSubmitted(); } catch (e: any) { setMsg((m) => ({ ...m, [t.id]: e.message })); } finally { setBusy(null); } }}>I've added the link — verify</button>
                      ) : (
                        <div style={{ display: "flex", gap: 8 }}>
                          <input value={urls[t.id] ?? ""} onChange={(e) => setUrls((u) => ({ ...u, [t.id]: e.target.value }))} placeholder="Paste the post URL containing your link…"
                            style={{ flex: 1, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "8px 11px", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 12.5, outline: "none" }} />
                          <button disabled={busy === t.id || !(urls[t.id] ?? "").trim()} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                            onClick={async () => { setBusy(t.id); try { await submitTask(t.id, urls[t.id].trim()); setMsg((m) => ({ ...m, [t.id]: "Submitted — verifying…" })); onSubmitted(); } catch (e: any) { setMsg((m) => ({ ...m, [t.id]: e.message })); } finally { setBusy(null); } }}>Submit & verify</button>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {open && t.type !== "TELEGRAM_JOIN" && t.type !== "FOLLOW" && t.type !== "LINK_CLICKS" && (
                  <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                    <input value={urls[t.id] ?? ""} onChange={(e) => setUrls((u) => ({ ...u, [t.id]: e.target.value }))} placeholder="Paste your post URL…"
                      style={{ flex: 1, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "8px 11px", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 12.5, outline: "none" }} />
                    <button disabled={busy === t.id || !(urls[t.id] ?? "").trim()} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}
                      onClick={async () => {
                        setBusy(t.id);
                        try { await submitTask(t.id, urls[t.id].trim()); setMsg((m) => ({ ...m, [t.id]: "Submitted — verifying…" })); onSubmitted(); }
                        catch (e: any) { setMsg((m) => ({ ...m, [t.id]: e.message })); }
                        finally { setBusy(null); }
                      }}>Submit & verify</button>
                  </div>
                )}
                {msg[t.id] && <div style={{ marginTop: 7, fontSize: 11.5, color: "var(--info)", fontFamily: "var(--font-mono)" }}>{msg[t.id]}</div>}
              </div>
            </div>
          ))}
        </div>
      </MPanel>

      <MPanel title="Pool Distribution" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{(c.participants ?? 0).toLocaleString()} participants</span>}>
        <div style={{ padding: 18 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 16 }}>
            {[
              { k: "Per Winner", v: fmtUsdc(String(perWinner)) },
              { k: "Winners", v: c.winnerCount ?? "—" },
              { k: "Claimed", v: `${c.claimedWinners ?? 0} / ${c.winnerCount ?? 0}` },
            ].map((s, i) => (
              <div key={i} style={{ padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 19, fontWeight: 500, marginTop: 4 }}>{s.v}</div>
              </div>
            ))}
          </div>
          <Bar pct={claimedPct} color="var(--lime)" />
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 7, fontSize: 11, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
            <span>{claimedPct}% claimed via Merkle</span>
            <span>Unclaimed → back to the brand after the window</span>
          </div>
        </div>
      </MPanel>
    </>
  );
}

function Applicants({ c }: { c: MktCampaign }) {
  return (
    <MPanel title={c.status === "FUNDED" ? "Applicants" : "Selected Creator"} accent="var(--info)"
      right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{c.applications!.length} total{c.eligibilityMinScore ? ` · min score ${c.eligibilityMinScore}` : ""}</span>}>
      <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
        {c.applications!.map((a) => (
          <div key={a.id} style={{ background: "var(--bg-1)", padding: 14, display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div className="avatar" style={{ width: 36, height: 36, fontSize: 15 }}>{a.displayName[0]}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{a.displayName}</span>
                <span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>${a.handle}</span>
                <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 6px", borderRadius: 3, background: "var(--up-soft)", color: "var(--up)" }}>score {a.score}</span>
                <MStatus status={a.status} size="sm" />
              </div>
              {a.pitch && <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 4, lineHeight: 1.5 }}>"{a.pitch}"</div>}
            </div>
            {a.proposedRateUsdc && (
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div className="mono tabular" style={{ fontSize: 14, fontWeight: 500 }}>{fmtUsdc(a.proposedRateUsdc)}</div>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>proposed</div>
              </div>
            )}
          </div>
        ))}
      </div>
    </MPanel>
  );
}

function ActionCard({ c, onChanged }: { c: MktCampaign; onChanged: () => void }) {
  const isQuest = c.mode === "QUEST";
  const open = c.status === "FUNDED" || (isQuest && c.status === "ACTIVE");
  const [show, setShow] = React.useState(false);
  const [pitch, setPitch] = React.useState("");
  const [rate, setRate] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "done" | "error">("idle");
  const [errMsg, setErrMsg] = React.useState("");

  const run = async (fn: () => Promise<unknown>) => {
    setState("busy");
    try { await fn(); setState("done"); onChanged(); }
    catch (e: any) { setErrMsg(e.message); setState("error"); }
  };

  if (isQuest) {
    return (
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 4 }}>{open ? "Join this quest" : "Quest closed"}</div>
        <div className="mono tabular" style={{ fontSize: 22, fontWeight: 500 }}>
          {c.winnerCount ? fmtUsdc(String(Math.floor(Number(c.budgetUsdc) / c.winnerCount))) : fmtUsdc(c.budgetUsdc)} <span style={{ fontSize: 12, color: "var(--ink-2)" }}>per winner</span>
        </div>
        <div style={{ fontSize: 12, color: "var(--ink-2)", marginTop: 8, lineHeight: 1.5 }}>
          {c.eligibilityMinScore ? `Min Klout Score ${c.eligibilityMinScore} · ` : ""}{c.questType}. Complete all tasks, then claim your Merkle share the moment you qualify — no waiting for the quest to end.
        </div>
        {state === "done" ? (
          <div style={{ marginTop: 14, padding: "11px 13px", display: "flex", alignItems: "center", gap: 9, background: "var(--up-soft)", border: "1px solid rgba(61,220,151,0.3)", borderRadius: 8, color: "var(--up)", fontSize: 12.5, fontWeight: 500 }}>
            <Icon.check /> Joined — submit each task above
          </div>
        ) : (
          <button disabled={!open || state === "busy"} onClick={() => run(() => participateInQuest(c.id))} className="btn btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: 14 }}>
            {state === "busy" ? "Joining…" : open ? "Participate" : "Closed"}
          </button>
        )}
        {state === "error" && <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{errMsg}</div>}
      </div>
    );
  }

  return (
    <div className="panel" style={{ padding: 18 }}>
      <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>{open ? "Apply for this deal" : "Deal in progress"}</div>
      {!open ? (
        <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.5 }}>This deal has been awarded. Escrow releases per verified milestone.</div>
      ) : state === "done" ? (
        <div style={{ padding: 14, textAlign: "center", background: "var(--up-soft)", border: "1px solid rgba(61,220,151,0.3)", borderRadius: 8, color: "var(--up)", fontSize: 13, fontWeight: 500 }}><Icon.check /> Application submitted</div>
      ) : !show ? (
        <>
          <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.5, marginBottom: 12 }}>
            {c.eligibilityMinScore ? `Min Klout Score ${c.eligibilityMinScore}. ` : ""}
            {c.eligibilityMinFollowers ? `${Number(c.eligibilityMinFollowers).toLocaleString()}+ followers.` : ""}
          </div>
          <button onClick={() => setShow(true)} className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }}>Apply with pitch</button>
        </>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          <textarea rows={3} value={pitch} onChange={(e) => setPitch(e.target.value)} placeholder="How would you approach this brief?"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "9px 11px", color: "var(--ink-0)", fontSize: 13, outline: "none", resize: "vertical" }} />
          <input value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Proposed rate (USDC)"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "9px 11px", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 14, outline: "none" }} />
          <button disabled={state === "busy"} className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }}
            onClick={() => run(() => applyToCampaign(c.id, { pitch: pitch.trim() || undefined, proposedRateUsdc: rate ? toRawUsdc(rate) : undefined }))}>
            {state === "busy" ? "Submitting…" : "Submit application"}
          </button>
          {state === "error" && <div style={{ fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{errMsg}</div>}
        </div>
      )}
    </div>
  );
}

function EscrowPanel({ c, events }: { c: MktCampaign; events: MktEscrowEvent[] }) {
  const onChain = c.escrowOnChain;
  const total = Number(c.budgetUsdc);
  const released = onChain ? Number(onChain.releasedAmount) : 0;
  const locked = total - released;
  const fee = Math.round((total * c.feeBpsSnapshot) / 10000);
  return (
    <MPanel title="On-Chain Escrow" right={c.escrowCampaignPda ? <Addr value={c.escrowCampaignPda} label="campaign" kind="address" /> : undefined}>
      <div style={{ padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Vault Balance</div>
            <div className="mono tabular" style={{ fontSize: 26, fontWeight: 500, letterSpacing: "-0.02em", marginTop: 3 }}>{(locked / 1e6).toLocaleString(undefined, { minimumFractionDigits: 2 })} <span style={{ fontSize: 12, color: "var(--ink-2)" }}>USDC</span></div>
          </div>
          {c.vaultAta && <Addr value={c.vaultAta} label="vault" kind="address" />}
        </div>
        <Bar pct={total ? (released / total) * 100 : 0} color="var(--up)" h={6} />
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 7, fontSize: 11, fontFamily: "var(--font-mono)" }}>
          <span style={{ color: "var(--up)" }}>Released {fmtUsdc(String(released))}</span>
          <span style={{ color: "var(--ink-2)" }}>Locked {fmtUsdc(String(locked))}</span>
        </div>
        <div style={{ marginTop: 16, display: "grid", gap: 8, padding: 12, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
          {[
            { k: c.mode === "QUEST" ? "Prize pool" : "Deal budget", v: fmtUsdc(c.budgetUsdc), col: "var(--ink-1)", bold: false },
            { k: `Platform fee (${c.feeBpsSnapshot / 100}%, on-top)`, v: `+ ${fmtUsdc(String(fee))}`, col: "var(--ink-2)", bold: false },
            { k: "Brand paid total", v: fmtUsdc(String(total + fee)), col: "var(--ink-0)", bold: true },
          ].map((r, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, paddingTop: r.bold ? 8 : 0, borderTop: r.bold ? "1px solid var(--line-1)" : "none" }}>
              <span style={{ color: "var(--ink-2)" }}>{r.k}</span>
              <span className="mono tabular" style={{ color: r.col, fontWeight: r.bold ? 600 : 400 }}>{r.v}</span>
            </div>
          ))}
          {c.merkleRoot && (
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, paddingTop: 8, borderTop: "1px solid var(--line-1)" }}>
              <span style={{ color: "var(--ink-2)" }}>Merkle root</span>
              <span className="mono" style={{ color: "var(--ink-2)", fontSize: 11 }}>{c.merkleRoot.slice(0, 10)}…</span>
            </div>
          )}
        </div>
        {events.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Transaction Log</div>
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)", border: "1px solid var(--line-1)", borderRadius: 6, overflow: "hidden" }}>
              {events.slice(0, 8).map((t, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "1.5fr auto auto", gap: 8, padding: "8px 11px", background: "var(--bg-1)", alignItems: "center", fontSize: 11.5 }}>
                  <span className="mono" style={{ color: "var(--ink-1)" }}>{t.kind.replace(/Event$/, "")}</span>
                  <span className="mono tabular" style={{ color: "var(--ink-0)", textAlign: "right" }}>{t.amountUsdc ? fmtUsdc(t.amountUsdc) : ""}</span>
                  <Addr value={t.txSignature} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </MPanel>
  );
}

function BrandMini({ c }: { c: MktCampaign }) {
  const b = c.brand!;
  return (
    <MPanel title="About the Brand">
      <div style={{ padding: 16 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <BrandLogo brand={b} size={42} />
          <div>
            <Link href={`/marketplace/brands/${c.brandId}`} style={{ fontSize: 14, fontWeight: 600, textDecoration: "none", color: "var(--ink-0)" }}>{b.name}</Link>
            <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{b.category}</div>
          </div>
        </div>
        {b.bio && <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 12, lineHeight: 1.5 }}>{b.bio}</div>}
      </div>
    </MPanel>
  );
}
