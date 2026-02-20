"use client";

export default function IpoParticipationPage({
  params,
}: {
  params: { handle: string };
}) {
  return (
    <main className="min-h-screen px-8 py-12">
      <h1 className="text-3xl font-bold mb-4">IPO — @{params.handle}</h1>
      <p className="text-white/60 mb-8">Participate in the creator IPO at fixed price.</p>
      {/* TODO:
        1. Creator info + valuation
        2. IPO progress bar
        3. Buy at fixed price form
        4. Countdown timer
      */}
    </main>
  );
}
