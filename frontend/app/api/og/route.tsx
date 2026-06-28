import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

export const runtime = "edge";

function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;

  const displayName = searchParams.get("name") ?? "Creator";
  const handle = searchParams.get("handle") ?? "";
  const platform = searchParams.get("platform") ?? "youtube";
  const avatarUrl = searchParams.get("avatar") ?? "";
  const valuation = parseFloat(searchParams.get("valuation") ?? "0");
  const subscribers = parseInt(searchParams.get("subscribers") ?? "0", 10);
  const engagement = parseFloat(searchParams.get("engagement") ?? "0");
  const revenue = parseFloat(searchParams.get("revenue") ?? "0");

  const platformIcon = platform === "youtube" ? "▶" : platform === "tiktok" ? "♪" : "𝕏";
  const platformLabel = platform === "youtube" ? "YouTube" : platform === "tiktok" ? "TikTok" : "X";

  return new ImageResponse(
    (
      <div
        style={{
          width: 1200,
          height: 630,
          display: "flex",
          flexDirection: "column",
          background: "#050507",
          fontFamily: "system-ui, -apple-system, sans-serif",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Background gradient orbs */}
        <div
          style={{
            position: "absolute",
            top: -120,
            left: -80,
            width: 500,
            height: 500,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(139,92,246,0.15) 0%, transparent 70%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            bottom: -100,
            right: -60,
            width: 450,
            height: 450,
            borderRadius: "50%",
            background: "radial-gradient(circle, rgba(0,242,255,0.12) 0%, transparent 70%)",
          }}
        />

        {/* Top bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "32px 48px 0",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {/* Klout logo star (simplified) */}
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 20,
                background: "linear-gradient(135deg, #7C3AED, #3B82F6, #00E5FF)",
              }}
            >
              ★
            </div>
            <span style={{ fontSize: 26, fontWeight: 900, color: "white", letterSpacing: -1 }}>
              Klout
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "6px 16px",
              borderRadius: 999,
              border: "1px solid rgba(0,242,255,0.3)",
              background: "rgba(0,242,255,0.08)",
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 700, color: "#00f2ff", letterSpacing: 1 }}>
              ESTIMATED VALUATION
            </span>
          </div>
        </div>

        {/* Main content */}
        <div
          style={{
            flex: 1,
            display: "flex",
            padding: "36px 48px",
            gap: 48,
            alignItems: "center",
          }}
        >
          {/* Left: Avatar + info */}
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {/* Avatar with ring */}
            <div
              style={{
                width: 140,
                height: 140,
                borderRadius: "50%",
                padding: 4,
                display: "flex",
                background: "linear-gradient(135deg, #8B5CF6, #00f2ff)",
              }}
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  width={132}
                  height={132}
                  style={{ borderRadius: "50%", objectFit: "cover", background: "#0a0a14" }}
                />
              ) : (
                <div
                  style={{
                    width: 132,
                    height: 132,
                    borderRadius: "50%",
                    background: "#0a0a14",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 52,
                    fontWeight: 900,
                    color: "white",
                  }}
                >
                  {displayName[0]?.toUpperCase() ?? "?"}
                </div>
              )}
            </div>

            {/* Name + handle */}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ fontSize: 32, fontWeight: 900, color: "white", lineHeight: 1.1 }}>
                {displayName.length > 22 ? displayName.slice(0, 22) + "…" : displayName}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 16, color: "rgba(255,255,255,0.35)" }}>
                  {platformIcon}
                </span>
                <span style={{ fontSize: 18, color: "rgba(255,255,255,0.45)", fontFamily: "monospace" }}>
                  @{handle}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Valuation + metrics */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 20 }}>
            {/* Big valuation number */}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: "rgba(255,255,255,0.3)", letterSpacing: 3, textTransform: "uppercase" as const }}>
                Estimated Creator Value
              </div>
              <div
                style={{
                  fontSize: 72,
                  fontWeight: 900,
                  letterSpacing: -3,
                  lineHeight: 1,
                  background: "linear-gradient(90deg, #8B5CF6, #00f2ff)",
                  backgroundClip: "text",
                  color: "transparent",
                }}
              >
                {formatUsd(valuation)}
              </div>
            </div>

            {/* Metric cards */}
            <div style={{ display: "flex", gap: 16 }}>
              {[
                { label: platformLabel === "YouTube" ? "Subscribers" : "Followers", value: formatNumber(subscribers), color: "#00f2ff" },
                { label: "Engagement", value: `${(engagement * 100).toFixed(1)}%`, color: "#8B5CF6" },
                { label: "Est. Monthly Rev", value: formatUsd(revenue), color: "#00ff88" },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    flex: 1,
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: "16px 20px",
                    borderRadius: 16,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(255,255,255,0.3)", letterSpacing: 2, textTransform: "uppercase" as const }}>
                    {item.label}
                  </span>
                  <span style={{ fontSize: 28, fontWeight: 800, color: item.color, fontFamily: "monospace" }}>
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 48px 28px",
          }}
        >
          <span style={{ fontSize: 16, color: "rgba(255,255,255,0.25)" }}>
            Check your creator value → klout.online
          </span>
          <span style={{ fontSize: 14, color: "rgba(255,255,255,0.15)", fontFamily: "monospace" }}>
            The stock market for creators · Built on Solana
          </span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
    }
  );
}
