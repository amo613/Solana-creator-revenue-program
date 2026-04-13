import { Metadata } from "next";

const API_BASE = process.env.NEXT_PUBLIC_API_URL;
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

interface Props {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ platform?: string }>;
}

function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

async function fetchValuation(handle: string, platform: string) {
  if (!API_BASE) return null;
  try {
    const res = await fetch(`${API_BASE}/api/valuation/estimate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, input: handle }),
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { handle } = await params;
  const { platform } = await searchParams;
  const plat = platform === "x" ? "x" : platform === "tiktok" ? "tiktok" : "youtube";
  const data = await fetchValuation(handle, plat);

  if (!data) {
    return {
      title: "Creator Valuation | Klout",
      description: "Check what any creator is worth on Klout.",
    };
  }

  const m = data.metrics;
  const v = data.valuation;
  const valuationStr = formatUsd(v.totalValuationUsd);
  const platformLabel = m.platform === "youtube" ? "YouTube" : "X";

  const ogUrl = new URL("/api/og", SITE_URL);
  ogUrl.searchParams.set("name", m.displayName);
  ogUrl.searchParams.set("handle", m.handle);
  ogUrl.searchParams.set("platform", m.platform);
  if (m.avatarUrl) ogUrl.searchParams.set("avatar", m.avatarUrl);
  ogUrl.searchParams.set("valuation", v.totalValuationUsd.toFixed(0));
  ogUrl.searchParams.set("subscribers", m.subscribers.toString());
  ogUrl.searchParams.set("engagement", m.engagementRate.toFixed(4));
  ogUrl.searchParams.set("revenue", v.estimatedMonthlyRevenueUsd.toFixed(0));

  const title = `${m.displayName} is valued at ${valuationStr} on Klout`;
  const description = `${m.displayName}'s ${platformLabel} account is estimated at ${valuationStr}. Check your creator value on Klout — the stock market for creators.`;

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
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogUrl.toString()],
    },
  };
}

export default async function ValuePage() {
  return (
    <html>
      <body
        style={{
          background: "#050507",
          color: "white",
          fontFamily: "system-ui, sans-serif",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100vh",
          margin: 0,
        }}
      >
        <p>Redirecting to Klout...</p>
        <script
          dangerouslySetInnerHTML={{
            __html: `window.location.href = "/#valuation";`,
          }}
        />
      </body>
    </html>
  );
}
