"use client";

// Marketplace — Creator "hire" profile (ported from page-hire.jsx).
// Uses the REAL score data persisted on the creator (kloutScore + deal
// reputation §11A.3) — not the prototype's mock engine.

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getMktHireProfile, fmtUsdc } from "@/lib/marketplace";
import { MPanel, MStatus, Icon, BrandLogo } from "@/components/marketplace/ui";
import { InviteModal } from "@/components/marketplace/InviteModal";

type Profile = Awaited<ReturnType<typeof getMktHireProfile>>;

export default function HireProfilePage() {
  const { handle } = useParams<{ handle: string }>();
  const [p, setP] = React.useState<Profile | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = React.useState(false);

  React.useEffect(() => {
    if (handle) getMktHireProfile(handle).then(setP).catch((e) => setErr(e.message));
  }, [handle]);

  if (err) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{err}</div>;
  if (!p) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const dealRep = p.dealReputationModifier ?? 0;
  const done = p.dealsCompleted ?? 0;
  const bad = (p.dealsDisputedAgainst ?? 0) + (p.dealsNoShow ?? 0);
  const fulfil = done + bad === 0 ? 100 : Math.round((done / (done + bad)) * 100);
  const pillars = Array.isArray(p.kloutScorePillars) ? (p.kloutScorePillars as { label: string; value: number }[]) : [];

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <div style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
          <Link href="/marketplace/hire" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Creators</Link>
          <span>›</span>
          <span style={{ color: "var(--ink-1)" }}>{p.displayName}</span>
        </div>
      </div>

      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "34px 32px 26px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
              <div className="avatar" style={{ width: 76, height: 76, fontSize: 34 }}>
                {p.avatarUrl ? <img src={p.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : p.displayName[0]}
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 11, flexWrap: "wrap" }}>
                  <h1 style={{ fontSize: 34, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{p.displayName}</h1>
                  {p.kloutScore != null && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 11px", borderRadius: 999, fontSize: 12, fontFamily: "var(--font-mono)", fontWeight: 600, background: "var(--lime-soft)", border: "1px solid rgba(210,255,58,0.3)", color: "var(--lime)" }}>
                      Klout {p.score}{p.kloutScoreTier ? ` · ${p.kloutScoreTier}` : ""}
                    </span>
                  )}
                  {dealRep !== 0 && (
                    <span title="Deal reputation: bounded ±150 modifier from escrow outcomes — separate from the metric pillars (§11A.3)"
                      style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 999, fontSize: 11, fontFamily: "var(--font-mono)", fontWeight: 600, background: dealRep > 0 ? "var(--up-soft)" : "var(--down-soft)", border: `1px solid ${dealRep > 0 ? "rgba(61,220,151,0.3)" : "rgba(255,90,106,0.3)"}`, color: dealRep > 0 ? "var(--up)" : "var(--down)", cursor: "help" }}>
                      {dealRep > 0 ? "+" : ""}{dealRep} deal reputation
                    </span>
                  )}
                  {!p.verifiedRevenue && (
                    <span style={{ padding: "3px 9px", borderRadius: 4, fontSize: 10, background: "rgba(255,181,71,0.1)", border: "1px solid rgba(255,181,71,0.3)", color: "var(--warn)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Dealable · revenue-not-verified</span>
                  )}
                </div>
                <div style={{ fontSize: 13, color: "var(--ink-2)", fontFamily: "var(--font-mono)", marginTop: 7 }}>${p.handle}{p.category ? ` · ${p.category}` : ""}</div>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Suggested rate</div>
                <div className="mono tabular" style={{ fontSize: 30, fontWeight: 500, letterSpacing: "-0.02em", lineHeight: 1.1 }}>
                  {p.hireRateUsdc ? fmtUsdc(p.hireRateUsdc) : "—"}<span style={{ fontSize: 12, color: "var(--ink-3)" }}> /deal</span>
                </div>
              </div>
              <button onClick={() => setInviteOpen(true)} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}><Icon.handshake /> Invite to a campaign</button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 22, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
            {[
              { k: "Deals Done", v: done, c: undefined as string | undefined },
              { k: "Fulfilment", v: `${fulfil}%`, c: fulfil >= 90 ? "var(--up)" : "var(--warn)" },
              { k: "Verified Earned", v: fmtUsdc(p.verifiedEarnedUsdc), c: "var(--lime)" },
            ].map((s, i, arr) => (
              <div key={i} style={{ padding: "12px 22px", borderRight: i < arr.length - 1 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 19, fontWeight: 500, marginTop: 3, color: s.c ?? "var(--ink-0)" }}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1180, margin: "24px auto 60px", padding: "0 32px", display: "grid", gridTemplateColumns: "1fr 340px", gap: 20, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          {/* real score pillars (from the platform score engine) */}
          {pillars.length > 0 && (
            <MPanel title="Klout Score" accent="var(--lime)" right={p.kloutVerdict ? <span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>verified signal</span> : undefined}>
              <div style={{ padding: 18 }}>
                {p.kloutVerdict && <div style={{ fontSize: 13.5, color: "var(--ink-1)", lineHeight: 1.55, marginBottom: 14 }}>{p.kloutVerdict}</div>}
                <div style={{ display: "grid", gap: 10 }}>
                  {pillars.map((pl, i) => (
                    <div key={i}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                        <span style={{ color: "var(--ink-1)" }}>{pl.label}</span>
                        <span className="mono" style={{ color: "var(--ink-2)" }}>{pl.value}/100</span>
                      </div>
                      <div style={{ height: 5, borderRadius: 3, background: "var(--bg-2)", border: "1px solid var(--line-1)", overflow: "hidden" }}>
                        <div style={{ width: `${pl.value}%`, height: "100%", background: "var(--lime)" }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </MPanel>
          )}

          {(p.hireBlurb || p.hireServices.length > 0) && (
            <MPanel title="What I Offer">
              <div style={{ padding: 16 }}>
                {p.hireBlurb && <div style={{ fontSize: 14, color: "var(--ink-1)", lineHeight: 1.6, marginBottom: 14 }}>{p.hireBlurb}</div>}
                <div style={{ display: "grid", gap: 10 }}>
                  {p.hireServices.map((s, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 11, padding: "11px 13px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                      <span style={{ width: 22, height: 22, borderRadius: 6, background: "var(--lime-soft)", color: "var(--lime)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon.check /></span>
                      <span style={{ fontSize: 13.5, color: "var(--ink-0)" }}>{s}</span>
                    </div>
                  ))}
                </div>
              </div>
            </MPanel>
          )}

          {p.completedDeals.length > 0 && (
            <MPanel title="Brand Deals" accent="var(--up)" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{p.completedDeals.length} deals</span>}>
              <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
                {p.completedDeals.map((d) => (
                  <Link key={d.campaignId} href={`/marketplace/campaigns/${d.campaignId}`} style={{ textDecoration: "none" }}>
                    <div style={{ background: "var(--bg-1)", padding: 14, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
                      <BrandLogo brand={{ name: d.brand, logoUrl: d.brandLogoUrl }} size={36} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 500, color: "var(--ink-0)" }}>{d.title}</div>
                        <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 2 }}>{d.brand}{d.category ? ` · ${d.category}` : ""}</div>
                      </div>
                      <span className="mono tabular" style={{ fontSize: 14, fontWeight: 500, color: d.status === "SETTLED" ? "var(--up)" : "var(--ink-0)" }}>{fmtUsdc(d.budgetUsdc)}</span>
                      <MStatus status={d.status} size="sm" />
                    </div>
                  </Link>
                ))}
              </div>
            </MPanel>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16, position: "sticky", top: 70 }}>
          <MPanel title="Trust Signals">
            <div style={{ padding: 16, display: "grid", gap: 11 }}>
              {[
                { k: "Socials verified", v: "API-bound", ok: true },
                { k: "On-time delivery", v: `${fulfil}%`, ok: fulfil >= 90 },
                { k: "Deal reputation (±150 band)", v: `${dealRep > 0 ? "+" : ""}${dealRep}`, ok: dealRep >= 0 },
                { k: "Disputes against", v: String(p.dealsDisputedAgainst ?? 0), ok: (p.dealsDisputedAgainst ?? 0) === 0 },
                { k: "No-shows", v: String(p.dealsNoShow ?? 0), ok: (p.dealsNoShow ?? 0) === 0 },
              ].map((r, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span style={{ color: "var(--ink-2)" }}>{r.k}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: r.ok ? "var(--up)" : "var(--warn)", fontFamily: "var(--font-mono)" }}>{r.ok && <Icon.check />}{r.v}</span>
                </div>
              ))}
            </div>
          </MPanel>

          {/* cross-world bridge */}
          <div className="panel" style={{ padding: 16 }}>
            <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Also on the Stock Market</div>
            <div style={{ fontSize: 13, color: "var(--ink-1)", lineHeight: 1.5, marginBottom: 12 }}>Verified deal earnings strengthen {p.displayName.split(" ")[0]}'s on-chain valuation.</div>
            <Link href={`/creators/${p.handle}`} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "var(--lime)", fontWeight: 500, fontFamily: "var(--font-mono)", textDecoration: "none" }}>
              View as a tradable creator <Icon.arrow />
            </Link>
          </div>
        </div>
      </section>

      {inviteOpen && <InviteModal creator={p} onClose={() => setInviteOpen(false)} />}
    </div>
  );
}
