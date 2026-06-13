"use client";

// Marketplace — Brand Profile (ported from page-brand.jsx)

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getMktBrand, fmtUsdc } from "@/lib/marketplace";
import { BrandLogo, CampaignCard, MPanel, Addr, Icon } from "@/components/marketplace/ui";

type BrandDetail = Awaited<ReturnType<typeof getMktBrand>>;

export default function BrandPage() {
  const { id } = useParams<{ id: string }>();
  const [b, setB] = React.useState<BrandDetail | null>(null);
  React.useEffect(() => { if (id) getMktBrand(id).then(setB).catch(() => {}); }, [id]);

  if (!b) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;

  const active = b.campaigns.filter((c) => ["FUNDED", "ACTIVE", "COMPLETING"].includes(c.status));
  const past = b.campaigns.filter((c) => ["SETTLED", "REFUNDED"].includes(c.status));

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <div style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
          <Link href="/marketplace/brands" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Brands</Link>
          <span>›</span>
          <span style={{ color: "var(--ink-1)" }}>{b.name}</span>
        </div>
      </div>

      <section style={{ borderBottom: "1px solid var(--line-1)", position: "relative", overflow: "hidden" }}>
        <div className="grid-bg-sm" style={{ position: "absolute", inset: 0, maskImage: "linear-gradient(180deg, black, transparent 75%)", WebkitMaskImage: "linear-gradient(180deg, black, transparent 75%)", opacity: 0.3 }} />
        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "34px 32px 24px" }}>
          <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
            <BrandLogo brand={b} size={72} radius={18} />
            <div style={{ flex: 1, minWidth: 280 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <h1 style={{ fontSize: 36, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{b.name}</h1>
                {/* honest badge — escrow-funded, not a fake "verified" stamp (P13) */}
                {Number(b.spendUsdc ?? 0) > 0 && <span style={{ padding: "4px 10px", borderRadius: 4, fontSize: 10, background: "var(--up-soft)", border: "1px solid rgba(61,220,151,0.3)", color: "var(--up)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.1em", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 5 }}><Icon.check /> Escrow-funded</span>}
              </div>
              {b.bio && <div style={{ fontSize: 13.5, color: "var(--ink-2)", marginTop: 8, maxWidth: 480, lineHeight: 1.5 }}>{b.bio}</div>}
              <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10, fontSize: 12, color: "var(--ink-2)", fontFamily: "var(--font-mono)", flexWrap: "wrap" }}>
                {b.category && <span>{b.category}</span>}
                <span style={{ color: "var(--ink-4)" }}>·</span>
                <span>since {new Date(b.since ?? Date.now()).toLocaleDateString()}</span>
                <span style={{ color: "var(--ink-4)" }}>·</span>
                <Addr value={b.walletAddress} label="wallet" kind="address" />
              </div>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 24, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
            {[
              { k: "Total Spend", v: fmtUsdc(b.spendUsdc ?? "0") },
              { k: "Campaigns", v: b.campaigns.length },
              { k: "Creators", v: b.workedWith.length },
            ].map((s, i) => (
              <div key={i} style={{ padding: "13px 22px", borderRight: i < 2 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, marginTop: 3 }}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px", display: "flex", flexDirection: "column", gap: 24 }}>
        {b.workedWith.length > 0 && (
          <MPanel title="Creators Worked With">
            <div style={{ padding: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
              {b.workedWith.map((cr) => (
                <Link key={cr.handle} href={`/marketplace/hire/${cr.handle}`} style={{ textDecoration: "none" }}>
                  <div style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 9, padding: "7px 13px 7px 7px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 999 }}>
                    <div className="avatar" style={{ width: 26, height: 26, fontSize: 12 }}>
                      {cr.avatarUrl ? <img src={cr.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : cr.displayName[0]}
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 500, color: "var(--ink-0)" }}>{cr.displayName}</span>
                  </div>
                </Link>
              ))}
            </div>
          </MPanel>
        )}

        <div>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 14 }}>
            <span style={{ color: "var(--ink-4)", marginRight: 6 }}>/</span><span style={{ color: "var(--lime)" }}>Active Campaigns</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
            {active.map((c) => <CampaignCard key={c.id} c={{ ...c, brand: b }} />)}
          </div>
          {active.length === 0 && <div style={{ color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>None right now.</div>}
        </div>

        {past.length > 0 && (
          <div>
            <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 14 }}>
              <span style={{ color: "var(--ink-4)", marginRight: 6 }}>/</span><span style={{ color: "var(--ink-2)" }}>Past Campaigns</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
              {past.map((c) => <CampaignCard key={c.id} c={{ ...c, brand: b }} />)}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
