"use client";

export interface TrustSignals {
  retentionTier?: string | null;
  dividendStreak?: number | null;
  consecutiveDefaults?: number | null;
  lastDefaultAt?: string | null;
  feeAutoRouteEnabled?: boolean | null;
}

/** green = paying / high-trust, amber = neutral/new, red = currently in default. */
export function trustLevel(s: TrustSignals): "green" | "amber" | "red" {
  if ((s.consecutiveDefaults ?? 0) > 0) return "red";
  if ((s.dividendStreak ?? 0) > 0 || s.retentionTier === "high") return "green";
  return "amber";
}

/** Border/glow colour for a creator card, derived from trust level. */
export function trustBorderColor(s: TrustSignals): string {
  switch (trustLevel(s)) {
    case "green":
      return "rgba(34,197,94,0.45)";
    case "red":
      return "rgba(239,68,68,0.5)";
    default:
      return "rgba(255,255,255,0.10)";
  }
}

type Pill = { icon: string; label: string; text: string; bg: string; border: string };

function pillsFor(s: TrustSignals): Pill[] {
  const pills: Pill[] = [];

  if ((s.consecutiveDefaults ?? 0) > 0) {
    pills.push({
      icon: "⚠",
      label: `Missed ${s.consecutiveDefaults}`,
      text: "#f87171",
      bg: "rgba(239,68,68,0.12)",
      border: "rgba(239,68,68,0.35)",
    });
  }

  if ((s.dividendStreak ?? 0) > 0) {
    pills.push({
      icon: "🔥",
      label: `${s.dividendStreak}Q streak`,
      text: "#4ade80",
      bg: "rgba(34,197,94,0.12)",
      border: "rgba(34,197,94,0.3)",
    });
  }

  if (s.retentionTier === "high") {
    pills.push({
      icon: "🛡",
      label: "High-Trust",
      text: "#60a5fa",
      bg: "rgba(59,130,246,0.12)",
      border: "rgba(59,130,246,0.3)",
    });
  }

  if (s.feeAutoRouteEnabled) {
    pills.push({
      icon: "↻",
      label: "Auto-Route",
      text: "#c4b5fd",
      bg: "rgba(139,92,246,0.12)",
      border: "rgba(139,92,246,0.3)",
    });
  }

  return pills;
}

export default function TrustBadges({
  signals,
  size = "sm",
  max,
}: {
  signals: TrustSignals;
  size?: "sm" | "md";
  max?: number;
}) {
  let pills = pillsFor(signals);
  if (typeof max === "number") pills = pills.slice(0, max);
  if (pills.length === 0) return null;

  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
      {pills.map((p) => (
        <span
          key={p.label}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: size === "md" ? 12 : 10.5,
            fontWeight: 600,
            color: p.text,
            background: p.bg,
            border: `1px solid ${p.border}`,
            borderRadius: 7,
            padding: size === "md" ? "2px 8px" : "1px 6px",
            whiteSpace: "nowrap",
            userSelect: "none",
          }}
        >
          {p.icon} {p.label}
        </span>
      ))}
    </span>
  );
}
