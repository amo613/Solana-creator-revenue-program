const STEP_LABELS = ["Profile", "Socials", "IPO Config", "Review"];

interface Props { currentStep: number; }

export default function OnboardingProgressBar({ currentStep }: Props) {
  return (
    <div style={{ marginBottom: 40 }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        {[1, 2, 3, 4].map((s) => {
          const done = s < currentStep;
          const active = s === currentStep;
          return (
            <div key={s} style={{ display: "flex", alignItems: "center", flex: 1 }}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div style={{
                  width: 32, height: 32, borderRadius: "50%",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 11, fontWeight: 700, fontFamily: "var(--font-mono)",
                  marginBottom: 6,
                  background: done
                    ? "rgba(210,255,58,0.1)"
                    : active
                    ? "rgba(210,255,58,0.12)"
                    : "var(--bg-2)",
                  border: done
                    ? "1px solid rgba(210,255,58,0.3)"
                    : active
                    ? "1.5px solid var(--lime)"
                    : "1px solid var(--line-2)",
                  color: done || active ? "var(--lime)" : "var(--ink-3)",
                  boxShadow: active ? "0 0 14px rgba(210,255,58,0.2)" : "none",
                }}>
                  {done ? (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-5" stroke="#d2ff3a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : s}
                </div>
                <span style={{
                  fontSize: 9, fontWeight: 700, textTransform: "uppercase",
                  letterSpacing: "0.12em", fontFamily: "var(--font-mono)",
                  color: done
                    ? "rgba(210,255,58,0.45)"
                    : active
                    ? "var(--lime)"
                    : "var(--ink-3)",
                  whiteSpace: "nowrap",
                }}>
                  {STEP_LABELS[s - 1]}
                </span>
              </div>
              {s < 4 && (
                <div style={{
                  flex: 1, height: 1, margin: "0 8px", marginBottom: 20,
                  background: done ? "rgba(210,255,58,0.3)" : "var(--line-1)",
                  borderRadius: 2,
                }} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
