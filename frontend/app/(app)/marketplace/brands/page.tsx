"use client";

// Marketplace — Brands browse (ported from page-brands.jsx)

import React from "react";
import Link from "next/link";
import { getMktBrands, fmtUsdc, MktBrand } from "@/lib/marketplace";
import { BrandLogo, Segmented, Icon } from "@/components/marketplace/ui";

export default function BrandsPage() {
  const [sort, setSort] = React.useState<"spend" | "campaigns">("spend");
  const [brands, setBrands] = React.useState<MktBrand[]>([]);
  React.useEffect(() => { getMktBrands().then(setBrands).catch(() => {}); }, []);

  const sorted = [...brands].sort((a, b) =>
    sort === "spend" ? Number(b.spendUsdc ?? 0) - Number(a.spendUsdc ?? 0) : (b.campaigns ?? 0) - (a.campaigns ?? 0)
  );
  const totalSpend = brands.reduce((s, b) => s + Number(b.spendUsdc ?? 0), 0);

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)", position: "relative", overflow: "hidden" }}>
        <div className="grid-bg" style={{ position: "absolute", inset: 0, maskImage: "linear-gradient(180deg, black, transparent 80%)", WebkitMaskImage: "linear-gradient(180deg, black, transparent 80%)", opacity: 0.35 }} />
        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "36px 32px 24px" }}>
          <h1 style={{ fontSize: "clamp(30px,3.6vw,46px)", fontWeight: 500, letterSpacing: "-0.04em", lineHeight: 1, margin: 0 }}>Brands hiring on Klout.</h1>
          <p style={{ color: "var(--ink-2)", fontSize: 15, maxWidth: 540, marginTop: 12, lineHeight: 1.5 }}>
            Every brand here funds campaigns up-front into on-chain escrow. {fmtUsdc(String(totalSpend))} committed across {brands.length} brands.
          </p>
          <div style={{ marginTop: 18 }}>
            <Segmented value={sort} onChange={setSort} options={[{ v: "spend" as const, label: "Top spend" }, { v: "campaigns" as const, label: "Most active" }]} size="sm" />
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
          {sorted.map((b) => (
            <Link key={b.id} href={`/marketplace/brands/${b.id}`} style={{ textDecoration: "none" }}>
              <div style={{ cursor: "pointer", background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: "var(--radius-lg)", overflow: "hidden", transition: "border-color .15s, transform .15s", height: "100%" }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--line-3)"; e.currentTarget.style.transform = "translateY(-2px)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--line-1)"; e.currentTarget.style.transform = "none"; }}>
                <div style={{ padding: 18 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
                    <BrandLogo brand={b} size={46} radius={11} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <span style={{ fontSize: 15, fontWeight: 600, color: "var(--ink-0)" }}>{b.name}</span>
                        {/* honest badge — only brands that actually funded escrow (P13) */}
                        {Number(b.spendUsdc ?? 0) > 0 && <span title="Has funded on-chain escrow" style={{ color: "var(--up)", display: "inline-flex" }}><Icon.check /></span>}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{b.category ?? "Brand"}</div>
                    </div>
                  </div>
                  {b.bio && <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 12, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{b.bio}</div>}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line-1)" }}>
                    {[{ k: "Spend", v: fmtUsdc(b.spendUsdc ?? "0") }, { k: "Live", v: b.live ?? 0 }, { k: "Creators", v: b.creators ?? 0 }].map((s) => (
                      <div key={s.k}>
                        <div style={{ fontSize: 9.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                        <div className="mono tabular" style={{ fontSize: 15, fontWeight: 500, marginTop: 2, color: "var(--ink-0)" }}>{s.v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
        {brands.length === 0 && (
          <div style={{ padding: "50px 0", textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>No brands yet.</div>
        )}
      </section>
    </div>
  );
}
