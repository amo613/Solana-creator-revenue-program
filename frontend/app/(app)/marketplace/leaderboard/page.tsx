"use client";

// Marketplace — Leaderboard (ported from page-mleaderboard.jsx)

import React from "react";
import Link from "next/link";
import { getMktLeaderboard, fmtUsdc } from "@/lib/marketplace";
import { MPanel, Segmented, BrandLogo, Bar } from "@/components/marketplace/ui";

type LB = Awaited<ReturnType<typeof getMktLeaderboard>>;

export default function MLeaderboardPage() {
  const [tab, setTab] = React.useState<"creators" | "brands">("creators");
  const [lb, setLb] = React.useState<LB | null>(null);
  React.useEffect(() => { getMktLeaderboard().then(setLb).catch(() => {}); }, []);

  const maxEarn = Math.max(1, ...(lb?.creators ?? []).map((c) => Number(c.earningsUsdc)));
  const maxSpend = Math.max(1, ...(lb?.brands ?? []).map((b) => Number(b.spendUsdc)));

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)", position: "relative", overflow: "hidden" }}>
        <div className="grid-bg" style={{ position: "absolute", inset: 0, maskImage: "linear-gradient(180deg, black, transparent 80%)", WebkitMaskImage: "linear-gradient(180deg, black, transparent 80%)", opacity: 0.4 }} />
        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "40px 32px 24px" }}>
          <h1 style={{ fontSize: "clamp(34px, 4vw, 52px)", fontWeight: 500, letterSpacing: "-0.04em", lineHeight: 1, margin: 0 }}>
            Proof, not <span className="serif" style={{ fontStyle: "italic", color: "var(--lime)", fontWeight: 400 }}>promises</span>.
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 15.5, maxWidth: 560, marginTop: 14, lineHeight: 1.5 }}>
            Ranked by verified deliverables and on-chain payouts — not follower counts.
          </p>
          <div style={{ marginTop: 22 }}>
            <Segmented value={tab} onChange={setTab} options={[{ v: "creators" as const, label: "Top Creators" }, { v: "brands" as const, label: "Top Brands" }]} />
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1100, margin: "24px auto 60px", padding: "0 32px" }}>
        {tab === "creators" ? (
          <MPanel title="Top Creators by Verified Earnings">
            {(lb?.creators ?? []).length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No settled deals yet.</div>
            ) : (
              <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
                {lb!.creators.map((c, i) => (
                  <div key={c.handle} style={{ background: "var(--bg-1)", padding: "13px 18px", display: "flex", alignItems: "center", gap: 14 }}>
                    <span className="mono" style={{ width: 28, textAlign: "center", fontSize: 14, fontWeight: 600, color: i < 3 ? "var(--lime)" : "var(--ink-3)" }}>{i + 1}</span>
                    <div className="avatar" style={{ width: 32, height: 32, fontSize: 14 }}>
                      {c.avatarUrl ? <img src={c.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : c.displayName[0]}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Link href={`/marketplace/hire/${c.handle}`} style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-0)", textDecoration: "none" }}>{c.displayName}</Link>
                      <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{c.dealsCompleted} deals · {c.fulfilmentPct}% fulfilment</div>
                    </div>
                    <div style={{ width: 160 }}><Bar pct={(Number(c.earningsUsdc) / maxEarn) * 100} color="var(--lime)" h={4} /></div>
                    <span className="mono tabular" style={{ fontSize: 15, fontWeight: 600, color: "var(--lime)", width: 110, textAlign: "right" }}>{fmtUsdc(c.earningsUsdc)}</span>
                  </div>
                ))}
              </div>
            )}
          </MPanel>
        ) : (
          <MPanel title="Top Brands by Escrow Spend">
            {(lb?.brands ?? []).length === 0 ? (
              <div style={{ padding: 40, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No funded campaigns yet.</div>
            ) : (
              <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
                {lb!.brands.map((b, i) => (
                  <div key={b.id} style={{ background: "var(--bg-1)", padding: "13px 18px", display: "flex", alignItems: "center", gap: 14 }}>
                    <span className="mono" style={{ width: 28, textAlign: "center", fontSize: 14, fontWeight: 600, color: i < 3 ? "var(--lime)" : "var(--ink-3)" }}>{i + 1}</span>
                    <BrandLogo brand={b} size={32} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Link href={`/marketplace/brands/${b.id}`} style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-0)", textDecoration: "none" }}>{b.name}</Link>
                      <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{b.campaigns} campaigns{b.category ? ` · ${b.category}` : ""}</div>
                    </div>
                    <div style={{ width: 160 }}><Bar pct={(Number(b.spendUsdc) / maxSpend) * 100} color="var(--up)" h={4} /></div>
                    <span className="mono tabular" style={{ fontSize: 15, fontWeight: 600, width: 110, textAlign: "right" }}>{fmtUsdc(b.spendUsdc)}</span>
                  </div>
                ))}
              </div>
            )}
          </MPanel>
        )}
      </section>
    </div>
  );
}
