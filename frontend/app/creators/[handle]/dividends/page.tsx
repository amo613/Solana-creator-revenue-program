"use client";

export default function DividendsPage({
  params,
}: {
  params: { handle: string };
}) {
  return (
    <main className="min-h-screen px-8 py-12">
      <h1 className="text-3xl font-bold mb-4">Dividends — @{params.handle}</h1>
      <p className="text-white/60 mb-8">Quarterly dividend rounds and claim interface.</p>
      {/* TODO:
        1. List all dividend rounds for this creator
        2. Show claim amount per round
        3. Claim button with Merkle proof submission
        4. Countdown to claim_end
      */}
    </main>
  );
}
