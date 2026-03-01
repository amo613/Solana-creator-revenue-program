"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="antialiased bg-gray-950 text-white">
        <div className="min-h-screen flex items-center justify-center px-4">
          <div className="max-w-md w-full text-center">
            <div className="text-5xl mb-4">⚠</div>
            <h1 className="text-2xl font-bold text-red-400 mb-2">
              Application Error
            </h1>
            <p className="text-white/50 mb-6">
              {error.message || "A critical error occurred. Please try again."}
            </p>
            <button
              onClick={reset}
              className="px-6 py-2 bg-white/10 hover:bg-white/20 rounded-lg transition"
            >
              Reload
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
