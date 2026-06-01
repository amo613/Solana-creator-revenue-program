import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

export const runtime = "edge";

const PILLAR_LABELS: Record<string, string> = {
  reach: "Reach",
  resonance: "Resonance",
  momentum: "Momentum",
  consistency: "Consistency",
  earning: "Earning",
  influence: "Influence",
  potential: "Potential",
};

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;

  const displayName = searchParams.get("name") ?? "Creator";
  const handle = searchParams.get("handle") ?? "";
  const platform = searchParams.get("platform") ?? "youtube";
  const avatarUrl = searchParams.get("avatar") ?? "";
  const rawScore = parseInt(searchParams.get("score") ?? "0", 10);
  const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(1000, rawScore)) : 0;
  const tier = searchParams.get("tier") ?? "";
  const color = searchParams.get("color") ?? "#d2ff3a";
  const category = searchParams.get("category") ?? "";
  const pillarsRaw = searchParams.get("pillars") ?? "";

  const pillars = pillarsRaw
    .split(",")
    .map((p) => {
      const [key, val] = p.split(":");
      const num = parseInt(val ?? "0", 10);
      // Clamp to [0,100] — these come from URL params and drive bar width.
      const value = Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : 0;
      return { key, label: PILLAR_LABELS[key] ?? key, value };
    })
    .filter((p) => p.key);

  const platformIcon = platform === "youtube" ? "▶" : platform === "tiktok" ? "♪" : "𝕏";
  const progress = Math.max(0, Math.min(1, score / 1000));
  const ringR = 96;
  const circ = 2 * Math.PI * ringR;

  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", background: "#07080a", fontFamily: "system-ui, -apple-system, sans-serif", position: "relative", overflow: "hidden" }}>
        <div style={{ position: "absolute", top: -120, right: -100, width: 520, height: 520, borderRadius: "50%", background: `radial-gradient(circle, ${color}22 0%, transparent 70%)` }} />

        {/* Top bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "34px 48px 0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 19, fontWeight: 900, background: "#d2ff3a", color: "#07080a" }}>K</div>
            <span style={{ fontSize: 25, fontWeight: 900, color: "white", letterSpacing: -1 }}>Klout</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 16px", borderRadius: 999, border: `1px solid ${color}55`, background: `${color}14` }}>
            <span style={{ fontSize: 14, fontWeight: 800, color, letterSpacing: 1, textTransform: "uppercase" as const }}>Klout Score</span>
          </div>
        </div>

        {/* Main */}
        <div style={{ flex: 1, display: "flex", padding: "24px 48px", gap: 48, alignItems: "center" }}>
          {/* Score ring */}
          <div style={{ position: "relative", width: 240, height: 240, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={240} height={240} style={{ transform: "rotate(-90deg)" }}>
              <circle cx={120} cy={120} r={ringR} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={18} />
              <circle cx={120} cy={120} r={ringR} fill="none" stroke={color} strokeWidth={18} strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - progress)} />
            </svg>
            <div style={{ position: "absolute", display: "flex", flexDirection: "column", alignItems: "center" }}>
              <span style={{ fontSize: 78, fontWeight: 900, color: "white", lineHeight: 1 }}>{score}</span>
              <span style={{ fontSize: 16, color: "rgba(255,255,255,0.35)", marginTop: 2 }}>/ 1000</span>
              <span style={{ fontSize: 16, fontWeight: 800, color, textTransform: "uppercase" as const, letterSpacing: 2, marginTop: 6 }}>{tier}</span>
            </div>
          </div>

          {/* Right: identity + pillars */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <div style={{ width: 92, height: 92, borderRadius: "50%", padding: 3, display: "flex", background: `linear-gradient(135deg, ${color}, #d2ff3a)` }}>
                {avatarUrl ? (
                  <img src={avatarUrl} width={86} height={86} style={{ borderRadius: "50%", objectFit: "cover", background: "#0c0e12" }} />
                ) : (
                  <div style={{ width: 86, height: 86, borderRadius: "50%", background: "#0c0e12", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, fontWeight: 900, color: "white" }}>{displayName[0]?.toUpperCase() ?? "?"}</div>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ fontSize: 34, fontWeight: 900, color: "white", lineHeight: 1.05 }}>{displayName.length > 20 ? displayName.slice(0, 20) + "…" : displayName}</span>
                <span style={{ fontSize: 18, color: "rgba(255,255,255,0.4)", fontFamily: "monospace" }}>{platformIcon} @{handle}</span>
                {category ? (
                  <div style={{ display: "flex", marginTop: 4 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "rgba(255,255,255,0.55)", textTransform: "uppercase" as const, letterSpacing: 1, padding: "3px 10px", borderRadius: 6, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)" }}>{category}</span>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Pillar bars */}
            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              {pillars.map((p) => (
                <div key={p.key} style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ width: 118, fontSize: 13, color: "rgba(255,255,255,0.5)", textTransform: "uppercase" as const, letterSpacing: 1 }}>{p.label}</span>
                  <div style={{ flex: 1, height: 9, borderRadius: 5, background: "rgba(255,255,255,0.07)", display: "flex" }}>
                    <div style={{ width: `${p.value}%`, height: "100%", borderRadius: 5, background: "#d2ff3a" }} />
                  </div>
                  <span style={{ width: 34, fontSize: 14, fontWeight: 700, color: "white", fontFamily: "monospace", textAlign: "right" as const }}>{p.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 48px 30px" }}>
          <span style={{ fontSize: 17, color: "rgba(255,255,255,0.3)" }}>What&apos;s your Klout Score? → klout.online</span>
          <span style={{ fontSize: 14, color: "rgba(255,255,255,0.18)", fontFamily: "monospace" }}>0–1000 · six pillars · on Solana</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
