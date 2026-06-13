"use client";

// Marketplace — Creators "for hire" browse + the public discovery directory
// (ported from page-brands.jsx HirePage; §19.1: discoverable creators are
// CLEARLY separated from the verified/dealable roster).

import React from "react";
import Link from "next/link";
import { getMktHireCreators, getMktDiscoverCreators, fmtUsdc, MktHireCreator } from "@/lib/marketplace";
import { Icon, Platforms } from "@/components/marketplace/ui";
import { InviteModal } from "@/components/marketplace/InviteModal";
import { DiscoveryContactModal } from "@/components/marketplace/DiscoveryContactModal";

type Discover = Awaited<ReturnType<typeof getMktDiscoverCreators>>[number];

export default function HirePage() {
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("All");
  const [minScore, setMinScore] = React.useState(0);
  const [list, setList] = React.useState<MktHireCreator[]>([]);
  const [discover, setDiscover] = React.useState<Discover[]>([]);
  const [inviting, setInviting] = React.useState<MktHireCreator | null>(null);
  const [contacting, setContacting] = React.useState<Discover | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => {
      getMktHireCreators({ q: q || undefined, minScore: minScore ? String(minScore) : undefined }).then(setList).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [q, minScore]);
  React.useEffect(() => { getMktDiscoverCreators().then(setDiscover).catch(() => {}); }, []);

  const cats = ["All", ...Array.from(new Set(list.map((c) => c.category).filter(Boolean)))] as string[];
  const filtered = list.filter((c) => cat === "All" || c.category === cat);
  // the search also filters the discovery directory — so searching "mrbeast" surfaces
  // the not-yet-on-platform creator (then the scraper/outreach kicks in)
  const ql = q.trim().toLowerCase();
  const filteredDiscover = discover.filter((d) =>
    !ql || (d.handle ?? "").toLowerCase().includes(ql) || (d.displayName ?? "").toLowerCase().includes(ql));

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)", position: "relative", overflow: "hidden" }}>
        <div className="grid-bg" style={{ position: "absolute", inset: 0, maskImage: "linear-gradient(180deg, black, transparent 80%)", WebkitMaskImage: "linear-gradient(180deg, black, transparent 80%)", opacity: 0.35 }} />
        <div style={{ position: "relative", maxWidth: 1280, margin: "0 auto", padding: "36px 32px 22px" }}>
          <h1 style={{ fontSize: "clamp(30px,3.6vw,46px)", fontWeight: 500, letterSpacing: "-0.04em", lineHeight: 1, margin: 0 }}>Hire verified creators.</h1>
          <p style={{ color: "var(--ink-2)", fontSize: 15, maxWidth: 560, marginTop: 12, lineHeight: 1.5 }}>
            Vetted for real audiences. Invite any creator straight into a campaign — paid in escrow, released on verified work.
          </p>
          <div style={{ marginTop: 18, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 7, padding: "8px 12px", minWidth: 260 }}>
              <Icon.search />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, handle, category…"
                style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "var(--ink-0)", fontSize: 13 }} />
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {cats.map((ct) => (
                <button key={ct} onClick={() => setCat(ct)} style={{
                  padding: "6px 11px", borderRadius: 6, border: `1px solid ${cat === ct ? "var(--line-3)" : "var(--line-1)"}`,
                  background: cat === ct ? "var(--bg-3)" : "transparent", color: cat === ct ? "var(--ink-0)" : "var(--ink-2)",
                  fontSize: 12, fontWeight: 500, cursor: "pointer",
                }}>{ct}</button>
              ))}
            </div>
            <div style={{ width: 1, height: 20, background: "var(--line-2)" }} />
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <span style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Min Klout</span>
              {[0, 300, 500, 700].map((v) => (
                <button key={v} onClick={() => setMinScore(v)} style={{
                  padding: "6px 10px", borderRadius: 6, border: `1px solid ${minScore === v ? "var(--lime)" : "var(--line-1)"}`,
                  background: minScore === v ? "var(--lime-soft)" : "transparent", color: minScore === v ? "var(--lime)" : "var(--ink-2)",
                  fontSize: 12, fontFamily: "var(--font-mono)", cursor: "pointer",
                }}>{v === 0 ? "All" : `${v}+`}</button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 0", padding: "0 32px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 16 }}>
          {filtered.map((c) => (
            <div key={c.id} style={{ background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: "var(--radius-lg)", padding: 18, transition: "border-color .15s" }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--line-3)")}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line-1)")}>
              <Link href={`/marketplace/hire/${c.handle}`} style={{ textDecoration: "none", color: "inherit" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
                  <div className="avatar" style={{ width: 46, height: 46, fontSize: 21 }}>
                    {c.avatarUrl ? <img src={c.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : c.displayName[0]}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span style={{ fontSize: 14.5, fontWeight: 600 }}>{c.displayName}</span>
                      {c.verifiedRevenue && <span style={{ color: "var(--lime)", display: "inline-flex" }}><Icon.check /></span>}
                    </div>
                    <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>${c.handle}{c.category ? ` · ${c.category}` : ""}</div>
                  </div>
                  <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "3px 8px", borderRadius: 4, background: c.score >= 700 ? "var(--up-soft)" : "var(--bg-2)", color: c.score >= 700 ? "var(--up)" : "var(--ink-2)", border: "1px solid var(--line-2)" }}>score {c.score}</span>
                </div>
              </Link>
              {c.hireBlurb && <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 12, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.hireBlurb}</div>}
              <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--line-1)" }}>
                <div>
                  <div style={{ fontSize: 9.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>From</div>
                  <div className="mono tabular" style={{ fontSize: 18, fontWeight: 500 }}>{c.hireRateUsdc ? fmtUsdc(c.hireRateUsdc) : "—"}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 9.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Deals</div>
                  <div className="mono tabular" style={{ fontSize: 18, fontWeight: 500, color: c.dealsCompleted > 0 ? "var(--up)" : "var(--ink-2)" }}>{c.dealsCompleted}</div>
                </div>
              </div>
              <button onClick={() => setInviting(c)} className="btn btn-ghost" style={{ width: "100%", justifyContent: "center", marginTop: 12, padding: 8, fontSize: 12.5 }}>
                <Icon.handshake /> Invite to campaign
              </button>
            </div>
          ))}
        </div>
        {filtered.length === 0 && (
          <div style={{ padding: "40px 0", textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>No creators match — loosen the filters.</div>
        )}
      </section>

      {/* Public discovery directory — every score-looked-up creator (clearly separated) */}
      {filteredDiscover.length > 0 && (
        <section style={{ maxWidth: 1280, margin: "36px auto 60px", padding: "0 32px" }}>
          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>
            <span style={{ color: "var(--ink-4)", marginRight: 6 }}>/</span><span style={{ color: "var(--info)" }}>Discoverable Creators</span>
          </div>
          <p style={{ fontSize: 12.5, color: "var(--ink-3)", margin: "0 0 14px", maxWidth: 640 }}>
            Public profiles that went through the Klout score engine — not yet on the platform. Invite them and we reach out.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
            {filteredDiscover.slice(0, 24).map((d) => (
              <div key={`${d.platform}:${d.handle}`} style={{ background: "var(--bg-1)", border: "1px dashed var(--line-2)", borderRadius: "var(--radius-lg)", padding: 14, display: "flex", alignItems: "center", gap: 11, transition: "border-color .15s" }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--info)")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line-2)")}>
                {/* whole card → discovery profile (with scraped values); Kontakt = direct outreach */}
                <Link href={`/marketplace/discover/${d.platform}/${encodeURIComponent(d.handle)}`} style={{ display: "flex", alignItems: "center", gap: 11, flex: 1, minWidth: 0, textDecoration: "none", color: "inherit", cursor: "pointer" }}>
                  <div className="avatar" style={{ width: 36, height: 36, fontSize: 15 }}>
                    {d.avatarUrl ? <img src={d.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (d.displayName ?? d.handle)[0]}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{d.displayName ?? `@${d.handle}`}</div>
                    <div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", display: "flex", alignItems: "center", gap: 5 }}>
                      <Platforms list={[d.platform]} size={10} /> @{d.handle}
                      {d.followers && <> · {Number(d.followers).toLocaleString()} followers</>}
                    </div>
                  </div>
                  {d.score != null && <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 7px", borderRadius: 3, background: "var(--bg-2)", color: "var(--ink-2)", border: "1px solid var(--line-2)" }}>{d.score}</span>}
                </Link>
                <button onClick={() => setContacting(d)} className="btn" style={{ padding: "5px 9px", fontSize: 11, whiteSpace: "nowrap" }} title="Kontaktieren (wir finden die öffentliche Mail)">Kontakt</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {inviting && <InviteModal creator={inviting} onClose={() => setInviting(null)} />}
      {contacting && <DiscoveryContactModal platform={contacting.platform} handle={contacting.handle} displayName={contacting.displayName} onClose={() => setContacting(null)} />}
    </div>
  );
}
