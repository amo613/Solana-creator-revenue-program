"use client";

// Marketplace — Campaign Browse + Filter (ported from page-market.jsx, real API)

import React from "react";
import Link from "next/link";
import { getMktCampaigns, getMktStats, fmtUsdc, MktCampaign, MktStats } from "@/lib/marketplace";
import { CampaignCard, Segmented, Icon } from "@/components/marketplace/ui";
import { useAgencyMe } from "@/lib/useAgencyMe";

export default function MarketPage() {
  const [mode, setMode] = React.useState<"All" | "DEAL" | "QUEST">("All");
  const [cat, setCat] = React.useState("All");
  const [sort, setSort] = React.useState<"budget" | "newest">("budget");
  const [campaigns, setCampaigns] = React.useState<MktCampaign[]>([]);
  const [stats, setStats] = React.useState<MktStats | null>(null);
  const [loading, setLoading] = React.useState(true);
  const { data: agencyMe, loading: agencyLoading } = useAgencyMe();   // hide the agency CTA for already-registered agencies

  React.useEffect(() => {
    Promise.all([getMktCampaigns({ sort }), getMktStats()])
      .then(([c, s]) => { setCampaigns(c); setStats(s); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [sort]);

  const cats = ["All", ...Array.from(new Set(campaigns.map((c) => c.category).filter(Boolean)))] as string[];
  const list = campaigns.filter((c) =>
    (mode === "All" || c.mode === mode) && (cat === "All" || c.category === cat)
  );

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      {/* HERO */}
      <section style={{ borderBottom: "1px solid var(--line-1)", position: "relative", overflow: "hidden" }}>
        <div className="grid-bg" style={{ position: "absolute", inset: 0, maskImage: "linear-gradient(180deg, black, transparent 80%)", WebkitMaskImage: "linear-gradient(180deg, black, transparent 80%)", opacity: 0.4 }} />
        <div style={{ position: "absolute", top: -120, right: -60, width: 460, height: 280, background: "radial-gradient(ellipse at center, var(--lime-glow), transparent 70%)", pointerEvents: "none" }} />
        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "44px 32px 28px" }}>
          <h1 style={{ fontSize: "clamp(36px, 4.4vw, 56px)", fontWeight: 500, letterSpacing: "-0.04em", lineHeight: 1, margin: 0, maxWidth: 760 }}>
            Where brands and creators <span className="serif" style={{ fontStyle: "italic", color: "var(--lime)", fontWeight: 400 }}>do deals</span>.
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 16, maxWidth: 600, marginTop: 16, lineHeight: 1.5 }}>
            Get paid in USDC escrow for verified work. Run a 1:1 Deal or a many-winner Quest — funds release only against verified deliverables.
          </p>

          <div style={{ display: "flex", gap: 12, marginTop: 22, flexWrap: "wrap" }}>
            <Link href="/marketplace/my-deals" className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }}><Icon.handshake /> Find work as a creator</Link>
            <Link href="/marketplace/studio" className="btn btn-ghost" style={{ padding: "11px 18px", fontSize: 14 }}><Icon.plus /> Launch a campaign as a brand</Link>
          </div>

          {/* Agency entry — dezente Zeile, nur für Nicht-Agenturen (registrierte Agenturen nutzen den role-gated Agency-Tab). */}
          {!agencyLoading && !agencyMe && (
            <div style={{ marginTop: 14, fontSize: 13, color: "var(--ink-3)" }}>
              Are you an agency?{" "}
              <Link href="/agency-onboarding" style={{ color: "var(--lime)", fontWeight: 600 }}>Register here →</Link>
            </div>
          )}

          {/* stats strip */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, max-content)", gap: 0, marginTop: 26, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content", overflowX: "auto", maxWidth: "100%" }}>
            {[
              { k: "Open Campaigns", v: stats?.openCampaigns ?? "—" },
              { k: "Escrow Locked", v: stats ? fmtUsdc(stats.escrowLockedUsdc) : "—" },
              { k: "Paid to Creators", v: stats ? fmtUsdc(stats.paidToCreatorsUsdc) : "—" },
              { k: "Brands", v: stats?.brands ?? "—" },
            ].map((s, i) => (
              <div key={i} style={{ padding: "13px 22px", borderRight: i < 3 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em", whiteSpace: "nowrap" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, marginTop: 3, letterSpacing: "-0.02em" }}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FILTER BAR */}
      <section style={{ position: "sticky", top: 45, zIndex: 40, background: "rgba(7,8,10,0.92)", backdropFilter: "blur(12px)", borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <Segmented options={["All", { v: "DEAL" as const, label: "Deals" }, { v: "QUEST" as const, label: "Quests" }]} value={mode} onChange={setMode} size="sm" />
          <div style={{ width: 1, height: 22, background: "var(--line-2)" }} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>
            {cats.map((ct) => (
              <button key={ct} onClick={() => setCat(ct)} style={{
                padding: "6px 11px", borderRadius: 6, border: `1px solid ${cat === ct ? "var(--line-3)" : "var(--line-1)"}`,
                background: cat === ct ? "var(--bg-3)" : "transparent", color: cat === ct ? "var(--ink-0)" : "var(--ink-2)",
                fontSize: 12, fontWeight: 500, cursor: "pointer", transition: "all .15s",
              }}>{ct}</button>
            ))}
          </div>
          <Segmented options={[{ v: "budget" as const, label: "Top $" }, { v: "newest" as const, label: "Newest" }]} value={sort} onChange={setSort} size="sm" />
        </div>
      </section>

      {/* GRID */}
      <section style={{ maxWidth: 1280, margin: "0 auto", padding: "24px 32px 60px" }}>
        <div style={{ marginBottom: 16 }}>
          <span style={{ fontSize: 13, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>
            {loading ? "loading…" : `${list.length} campaign${list.length !== 1 ? "s" : ""}`}
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
          {list.map((c) => <CampaignCard key={c.id} c={c} />)}
        </div>
        {!loading && list.length === 0 && (
          <div style={{ padding: "60px 0", textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>
            No campaigns yet — be the first brand to launch one.
          </div>
        )}
      </section>
    </div>
  );
}
