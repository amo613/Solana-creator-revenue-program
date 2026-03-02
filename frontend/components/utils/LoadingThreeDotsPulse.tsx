"use client";

export default function LoadingThreeDotsPulse() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div
        role="status"
        aria-label="Loading"
        className="flex items-center justify-center gap-4 shrink-0"
      >
        <span className="w-3 h-3 rounded-full bg-primary-400 animate-[dotPulse_1.2s_ease-in-out_infinite_0s]" />
        <span className="w-3 h-3 rounded-full bg-primary-400 animate-[dotPulse_1.2s_ease-in-out_infinite_0.2s]" />
        <span className="w-3 h-3 rounded-full bg-primary-400 animate-[dotPulse_1.2s_ease-in-out_infinite_0.4s]" />
      </div>
    </div>
  );
}
