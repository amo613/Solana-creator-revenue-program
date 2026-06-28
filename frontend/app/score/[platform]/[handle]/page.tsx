import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import KloutScoreCard from "../../../(marketing)/components/KloutScoreCard";
import type { ScorePayload, KloutVerdict } from "../../../../lib/kloutScore";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

interface Props {
  params: Promise<{ platform: string; handle: string }>;
}

function normPlatform(p: string): "youtube" | "x" | "tiktok" | "instagram" {
  return p === "x" ? "x" : p === "tiktok" ? "tiktok" : p === "instagram" ? "instagram" : "youtube";
}

// Wrapped in React cache(): generateMetadata and the page component both need the
// score, so this dedupes them to a SINGLE POST per request render. (`next.revalidate`
// is a no-op on POST — cross-request caching is handled by the backend's Redis layer.)
const fetchScore = cache(async (platform: string, handle: string): Promise<ScorePayload | null> => {
  if (!API_BASE) return null;
  try {
    const res = await fetch(`${API_BASE}/api/valuation/score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, input: decodeURIComponent(handle) }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
});

const fetchVerdict = cache(async (platform: string, handle: string): Promise<KloutVerdict | null> => {
  if (!API_BASE) return null;
  try {
    const res = await fetch(`${API_BASE}/api/valuation/verdict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, input: decodeURIComponent(handle) }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { platform, handle } = await params;
  const plat = normPlatform(platform);
  const data = await fetchScore(plat, handle);

  if (!data) {
    return { title: "Klout Score", description: "Score any creator 0–1000 on Klout." };
  }

  const { metrics: m, score } = data;
  const ogUrl = new URL("/api/score-og", SITE_URL);
  ogUrl.searchParams.set("name", m.displayName);
  ogUrl.searchParams.set("handle", m.handle);
  ogUrl.searchParams.set("platform", m.platform);
  if (m.avatarUrl) ogUrl.searchParams.set("avatar", m.avatarUrl);
  ogUrl.searchParams.set("score", String(score.total));
  ogUrl.searchParams.set("tier", score.tier.name);
  ogUrl.searchParams.set("color", score.tier.color);
  if (data.category?.label) ogUrl.searchParams.set("category", data.category.label);
  ogUrl.searchParams.set("pillars", score.pillars.map((p) => `${p.key}:${p.value}`).join(","));

  const title = `${m.displayName} scored ${score.total} — ${score.tier.name} on Klout`;
  const description = `${m.displayName} has a Klout Score of ${score.total}/1000 (${score.tier.name} tier). What's yours? Score any creator on Klout.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: ogUrl.toString(), width: 1200, height: 630 }],
      siteName: "Klout",
      type: "website",
    },
    twitter: { card: "summary_large_image", title, description, images: [ogUrl.toString()] },
  };
}

export default async function ScorePage({ params }: Props) {
  const { platform, handle } = await params;
  const plat = normPlatform(platform);
  const data = await fetchScore(plat, handle);
  const verdict = data ? await fetchVerdict(plat, handle) : null;

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh", color: "var(--ink-0)" }}>
      <header style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="max-w-[1100px] mx-auto px-4 sm:px-8 py-3 flex items-center justify-between">
          <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, textDecoration: "none", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 13, fontWeight: 800 }}>
            Klout <span style={{ color: "var(--ink-3)" }}>/</span> <span style={{ color: "var(--ink-2)", fontWeight: 400 }}>score</span>
          </Link>
          <Link href="/#valuation" className="btn btn-primary" style={{ padding: "8px 16px", fontSize: 13 }}>
            Score yourself →
          </Link>
        </div>
      </header>

      <div className="max-w-[900px] mx-auto px-4 sm:px-8 py-10">
        {data ? (
          <KloutScoreCard payload={data} verdict={verdict} />
        ) : (
          <div style={{ textAlign: "center", padding: "80px 16px" }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 12 }}>Couldn&apos;t score that account</h1>
            <p style={{ color: "var(--ink-2)", marginBottom: 24 }}>Check the handle and try again — or score yourself.</p>
            <Link href="/#valuation" className="btn btn-primary" style={{ padding: "10px 18px" }}>Get your Klout Score →</Link>
          </div>
        )}
      </div>
    </div>
  );
}
