const STEP_LABELS = ["Profile", "Socials", "IPO Config", "Review"];

interface Props {
  currentStep: number;
}

export default function OnboardingProgressBar({ currentStep }: Props) {
  return (
    <div className="mb-10">
      <div className="flex items-center">
        {[1, 2, 3, 4].map((s) => {
          const done = s < currentStep;
          const active = s === currentStep;
          const accent = done ? "#00ff88" : active ? "#00f2ff" : "rgba(255,255,255,0.1)";
          const labelColor = done ? "#00ff8870" : active ? "#00f2ff90" : "rgba(255,255,255,0.2)";

          return (
            <div key={s} className="flex items-center flex-1">
              <div className="flex flex-col items-center">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-black mb-1.5"
                  style={{
                    background: done ? "rgba(0,255,136,0.12)" : active ? "rgba(0,242,255,0.12)" : "rgba(255,255,255,0.03)",
                    border: `1px solid ${accent}`,
                    boxShadow: active ? `0 0 14px ${accent}50` : "none",
                    color: done ? "#00ff88" : active ? "#00f2ff" : "rgba(255,255,255,0.2)",
                  }}
                >
                  {done ? (
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M2 6l3 3 5-5" stroke="#00ff88" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  ) : s}
                </div>
                <span className="text-[9px] font-bold uppercase tracking-widest whitespace-nowrap" style={{ color: labelColor }}>
                  {STEP_LABELS[s - 1]}
                </span>
              </div>

              {s < 4 && (
                <div
                  className="flex-1 h-px mx-2 mb-5 rounded-full"
                  style={{
                    background: done
                      ? "linear-gradient(90deg, rgba(0,255,136,0.5), rgba(0,242,255,0.2))"
                      : "rgba(255,255,255,0.06)",
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
