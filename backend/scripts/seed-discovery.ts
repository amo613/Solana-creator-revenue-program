// Discovery-directory seed (MARKETPLACE-ESCROW.md §19.1) — runs a list of
// well-known creator handles through the REAL /api/valuation/score pipeline so
// the marketplace "Discoverable Creators" section is populated with honest
// public data from day one. Re-runnable (upserts). Run against a RUNNING backend:
//
//   API=http://localhost:3001 npx tsx scripts/seed-discovery.ts
//
// Handles are illustrative — edit freely before running.

const API = process.env.API || "http://localhost:3001";

const SEEDS: { platform: "youtube" | "x" | "tiktok"; input: string }[] = [
  { platform: "youtube", input: "@mkbhd" },
  { platform: "youtube", input: "@aliabdaal" },
  { platform: "youtube", input: "@kurzgesagt" },
  { platform: "youtube", input: "@CaseyNeistat" },
  { platform: "youtube", input: "@LinusTechTips" },
  { platform: "youtube", input: "@emmachamberlain" },
  { platform: "tiktok", input: "khaby.lame" },
  { platform: "tiktok", input: "charlidamelio" },
  { platform: "x", input: "MKBHD" },
  { platform: "x", input: "naval" },
];

(async () => {
  let ok = 0, fail = 0;
  for (const s of SEEDS) {
    try {
      const res = await fetch(`${API}/api/valuation/score`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(s),
      });
      const json: any = await res.json();
      if (res.ok) {
        ok++;
        console.log(`✓ ${s.platform}:${s.input} → score ${json?.score?.total ?? "?"} (${json?.metrics?.displayName ?? ""})`);
      } else {
        fail++;
        console.log(`✗ ${s.platform}:${s.input} → ${json?.error ?? res.status}`);
      }
    } catch (e: any) {
      fail++;
      console.log(`✗ ${s.platform}:${s.input} → ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 1500)); // be gentle with upstream APIs
  }
  console.log(`done: ${ok} seeded, ${fail} failed — rows live in DiscoveryCreator`);
})();
