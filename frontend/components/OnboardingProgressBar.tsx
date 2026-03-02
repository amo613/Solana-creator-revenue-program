interface Props {
  currentStep: number;
}

export default function OnboardingProgressBar({ currentStep }: Props) {
  return (
    <div className="flex items-center gap-2 mb-8">
      {[1, 2, 3, 4].map((s) => (
        <div key={s} className="flex items-center gap-2 flex-1">
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
              s <= currentStep
                ? "bg-primary-600 text-white"
                : "bg-white/10 text-white/40"
            }`}
          >
            {s}
          </div>
          {s < 4 && (
            <div
              className={`flex-1 h-px ${
                s < currentStep ? "bg-primary-500/30" : "bg-white/10"
              }`}
            />
          )}
        </div>
      ))}
    </div>
  );
}
