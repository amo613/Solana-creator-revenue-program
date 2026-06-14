"use client";

// Discovery profile — a creator who went through the Klout score engine but isn't
// on the platform yet. Shows the public/scraped values + lets a brand reach out
// (the scraper resolves their public e-mail) or invite them. P10/P11.
import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { getDiscoverProfile } from "@/lib/marketplace";
import { Platforms, Bar } from "@/components/marketplace/ui";
import { DiscoveryContactModal } from "@/components/marketplace/DiscoveryContactModal";

type Profile = Awaited<ReturnType<typeof getDiscoverProfile>>;

// Valuations run into the billions — show a compact suffix (e.g. $1.61B) so the
// number is readable instead of "$1,614,444,505".
function compactUsd(v: string | number): string {
  const n = Number(v);
  if (!isFinite(n)) return "—";
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toLocaleString()}`;
}

export default function DiscoverProfilePage() {
  const params = useParams<{ platform: string; handle: string }>();
  const platform = String(params.platform || "").toUpperCase();
  const handle = decodeURIComponent(String(params.handle || ""));
  const [p, setP] = React.useState<Profile | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [contact, setContact] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    getDiscoverProfile(platform, handle)
      .then((d) => { if (alive) setP(d); })
      .catch((e) => { if (alive) setErr(e.message); });
    return () => { alive = false; };
  }, [platform, handle]);

  if (err) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{err}</div>;
  if (!p) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;
  const pillars = p.pillars ?? [];

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <div style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1080, margin: "0 auto", padding: "12px 32px", display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontFamily: "var(--font-mono)", color: "var(--ink-3)" }}>
          <Link href="/marketplace/hire" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Creators</Link>
          <span>›</span><span style={{ color: "var(--ink-1)" }}>Discovery · @{handle}</span>
        </div>
      </div>

      <section style={{ maxWidth: 1080, margin: "0 auto", padding: "34px 32px 26px" }}>
        <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
          <div className="avatar" style={{ width: 76, height: 76, fontSize: 32 }}>
            {p.avatarUrl ? <img src={p.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (p.displayName ?? handle)[0]}
          </div>
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 11, flexWrap: "wrap" }}>
              <h1 style={{ fontSize: 32, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{p.displayName ?? `@${handle}`}</h1>
              <span style={{ padding: "3px 9px", borderRadius: 4, fontSize: 10, background: "rgba(106,160,255,0.1)", border: "1px solid rgba(106,160,255,0.3)", color: "var(--info)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Discovery · not on platform</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 8, fontSize: 12.5, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>
              <Platforms list={[p.platform]} size={13} /> @{p.handle}
              {p.followers && <> · {Number(p.followers).toLocaleString()} followers</>}
              {p.category && <> · {p.category}</>}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
            {p.score != null && (
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Klout Score</div>
                <div className="mono tabular" style={{ fontSize: 30, fontWeight: 500, color: "var(--lime)", lineHeight: 1.1 }}>{p.score}{p.scoreTier ? ` · ${p.scoreTier}` : ""}</div>
              </div>
            )}
            <button onClick={() => setContact(true)} className="btn btn-primary" style={{ padding: "11px 18px", fontSize: 14 }} disabled={p.claimed}>
              {p.claimed ? "Already on platform" : "Contact / Invite"}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 22, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
          {[
            { k: "Followers", v: p.followers ? Number(p.followers).toLocaleString() : "—" },
            { k: "Est. valuation", v: p.valuationUsd ? compactUsd(p.valuationUsd) : "—" },
            { k: "Looked up", v: `${p.lookupCount}×` },
          ].map((st, i, arr) => (
            <div key={i} style={{ padding: "12px 22px", borderRight: i < arr.length - 1 ? "1px solid var(--line-1)" : "none" }}>
              <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{st.k}</div>
              <div className="mono tabular" style={{ fontSize: 18, fontWeight: 500, marginTop: 3 }}>{st.v}</div>
            </div>
          ))}
        </div>

        {pillars.length > 0 && (
          <div className="panel" style={{ marginTop: 22, padding: 18, maxWidth: 560 }}>
            <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Score breakdown (public data)</div>
            <div style={{ display: "grid", gap: 10 }}>
              {pillars.map((pl, i) => (
                <div key={i}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                    <span style={{ color: "var(--ink-1)" }}>{pl.label}</span><span className="mono" style={{ color: "var(--ink-2)" }}>{pl.value}</span>
                  </div>
                  <Bar pct={pl.value} color="var(--lime)" h={5} />
                </div>
              ))}
            </div>
          </div>
        )}
        <p style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 18, maxWidth: 560, lineHeight: 1.5 }}>
          Not on Klout yet. Hit <strong>Contact</strong> — we resolve their public business e-mail and reach out with your offer; once they claim their profile (OAuth-verified), your invite becomes a real deal.
        </p>
      </section>

      {contact && <DiscoveryContactModal platform={p.platform} handle={p.handle} displayName={p.displayName} onClose={() => setContact(false)} />}
    </div>
  );
}
