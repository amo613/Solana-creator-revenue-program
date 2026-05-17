import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";

export const metadata: Metadata = {
  title: "Klout — Whitepaper",
  description:
    "Klout is a creator participation economy on Solana. Verified creator revenue, tokenized as 1B-share SPL tokens, tradeable on a custom CPMM, and distributed quarterly as USDC dividends via Merkle proofs.",
};

/* ──────────────────────────────────────────────────────────────────
   Reusable inline components — kept in this file to keep the route
   self-contained, like every other (marketing) page.
   ────────────────────────────────────────────────────────────────── */

function SectionMarker({ id, num, label }: { id: string; num: string; label: string }) {
  return (
    <div id={id} style={{ scrollMarginTop: 96, marginTop: 80, marginBottom: 28 }}>
      <div style={{
        display: "flex", alignItems: "baseline", gap: 14, marginBottom: 4,
      }}>
        <span style={{
          fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--lime)",
          textTransform: "uppercase", letterSpacing: "0.16em",
        }}>
          § {num}
        </span>
        <span style={{ height: 1, flex: 1, background: "rgba(210,255,58,0.18)" }} />
      </div>
      <h2 style={{
        fontFamily: "var(--font-sans)", fontWeight: 500,
        fontSize: "clamp(28px, 3.4vw, 44px)", lineHeight: 1.05,
        letterSpacing: "-0.035em", color: "var(--ink-0)", margin: 0,
      }}>
        {label}
      </h2>
    </div>
  );
}

function SubSection({ id, num, label }: { id: string; num: string; label: string }) {
  return (
    <h3 id={id} style={{
      scrollMarginTop: 96,
      fontFamily: "var(--font-sans)", fontWeight: 500,
      fontSize: 20, letterSpacing: "-0.02em",
      color: "var(--ink-0)", margin: "44px 0 14px 0",
      display: "flex", alignItems: "baseline", gap: 12,
    }}>
      <span style={{
        fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--ink-3)",
        letterSpacing: "0.04em", fontWeight: 400,
      }}>
        {num}
      </span>
      <span>{label}</span>
    </h3>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      fontFamily: "var(--font-sans)", fontSize: 15, lineHeight: 1.72,
      color: "var(--ink-1)", margin: "0 0 18px 0", maxWidth: 760,
    }}>
      {children}
    </p>
  );
}

function Em({ children }: { children: React.ReactNode }) {
  return (
    <em style={{
      fontFamily: "'Instrument Serif', 'Times New Roman', serif",
      fontStyle: "italic", fontWeight: 400, color: "var(--lime)",
      letterSpacing: "-0.005em",
    }}>{children}</em>
  );
}

function C({ children }: { children: React.ReactNode }) {
  return (
    <code style={{
      fontFamily: "var(--font-mono)", fontSize: "0.86em",
      padding: "1px 6px", borderRadius: 4,
      background: "rgba(210,255,58,0.06)",
      border: "1px solid rgba(210,255,58,0.12)",
      color: "#e6f7a3",
    }}>{children}</code>
  );
}

function Callout({
  kind = "note", title, children,
}: { kind?: "note" | "warn" | "key"; title: string; children: React.ReactNode }) {
  const palette = {
    note: { bg: "rgba(255,255,255,0.03)", border: "rgba(255,255,255,0.10)", accent: "var(--ink-1)" },
    warn: { bg: "rgba(255,200,0,0.05)",   border: "rgba(255,200,0,0.18)", accent: "#fbbf24" },
    key:  { bg: "rgba(210,255,58,0.05)",  border: "rgba(210,255,58,0.22)", accent: "var(--lime)" },
  }[kind];
  return (
    <div style={{
      margin: "22px 0", padding: "18px 22px",
      background: palette.bg, border: `1px solid ${palette.border}`,
      borderRadius: 10, maxWidth: 760,
    }}>
      <div style={{
        fontFamily: "var(--font-mono)", fontSize: 10, textTransform: "uppercase",
        letterSpacing: "0.12em", color: palette.accent, marginBottom: 8,
      }}>
        {title}
      </div>
      <div style={{
        fontFamily: "var(--font-sans)", fontSize: 14.5, lineHeight: 1.65,
        color: "var(--ink-1)",
      }}>
        {children}
      </div>
    </div>
  );
}

function CodeBlock({ children, label }: { children: string; label?: string }) {
  return (
    <div style={{ margin: "20px 0", maxWidth: 820 }}>
      {label && (
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 10, textTransform: "uppercase",
          letterSpacing: "0.1em", color: "var(--ink-3)", marginBottom: 6, paddingLeft: 2,
        }}>
          {label}
        </div>
      )}
      <pre style={{
        margin: 0, padding: "16px 18px", overflowX: "auto",
        background: "var(--bg-2)", border: "1px solid rgba(255,255,255,0.07)",
        borderRadius: 8, fontFamily: "var(--font-mono)", fontSize: 12.5,
        lineHeight: 1.65, color: "#cfd4dc",
      }}>
        <code>{children}</code>
      </pre>
    </div>
  );
}

function Formula({ children, label }: { children: string; label?: string }) {
  return (
    <div style={{
      margin: "20px 0", padding: "20px 24px",
      background: "var(--bg-1)", border: "1px solid rgba(210,255,58,0.18)",
      borderRadius: 10, maxWidth: 760,
      textAlign: "center",
    }}>
      {label && (
        <div style={{
          fontFamily: "var(--font-mono)", fontSize: 10, textTransform: "uppercase",
          letterSpacing: "0.1em", color: "var(--lime)", marginBottom: 12,
        }}>
          {label}
        </div>
      )}
      <div style={{
        fontFamily: "var(--font-mono)", fontSize: 15, color: "var(--ink-0)",
        lineHeight: 1.7, whiteSpace: "pre-wrap" as const,
      }}>
        {children}
      </div>
    </div>
  );
}

function DataTable({
  headers, rows,
}: { headers: string[]; rows: (string | React.ReactNode)[][] }) {
  return (
    <div style={{
      margin: "20px 0", maxWidth: 820, overflowX: "auto",
      border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8,
      background: "var(--bg-1)",
    }}>
      <table style={{
        width: "100%", borderCollapse: "collapse", fontSize: 13,
      }}>
        <thead>
          <tr style={{
            color: "var(--ink-3)", fontSize: 10, fontFamily: "var(--font-mono)",
            textTransform: "uppercase", letterSpacing: "0.08em",
          }}>
            {headers.map(h => (
              <th key={h} style={{
                textAlign: "left", padding: "12px 16px", fontWeight: 400,
                borderBottom: "1px solid rgba(255,255,255,0.07)",
              }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} style={{ borderTop: ri ? "1px solid rgba(255,255,255,0.05)" : "none" }}>
              {row.map((cell, ci) => (
                <td key={ci} style={{
                  padding: "12px 16px",
                  fontFamily: ci === 0 ? "var(--font-mono)" : "var(--font-sans)",
                  fontSize: ci === 0 ? 12 : 13,
                  color: ci === 0 ? "var(--ink-0)" : "var(--ink-1)",
                  verticalAlign: "top",
                }}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* TOC — static anchor list. Whitepaper-style: section number + label. */
const TOC: { num: string; id: string; label: string; sub?: { num: string; id: string; label: string }[] }[] = [
  { num: "", id: "abstract", label: "Abstract" },
  { num: "1", id: "introduction", label: "Introduction", sub: [
    { num: "1.1", id: "s-1-1", label: "An Industry Without Capital Markets" },
    { num: "1.2", id: "s-1-2", label: "Why Previous Attempts Failed" },
    { num: "1.3", id: "s-1-3", label: "Thesis: Verified Revenue, On-Chain" },
  ]},
  { num: "2", id: "system", label: "System Overview", sub: [
    { num: "2.1", id: "s-2-1", label: "Programs and Actors" },
    { num: "2.2", id: "s-2-2", label: "Creator Lifecycle" },
  ]},
  { num: "3", id: "tokens", label: "Token Mechanics", sub: [
    { num: "3.1", id: "s-3-1", label: "The 1,000,000,000 Standard" },
    { num: "3.2", id: "s-3-2", label: "Distribution Split" },
    { num: "3.3", id: "s-3-3", label: "SPL Token-2022 & Transfer Fee" },
    { num: "3.4", id: "s-3-4", label: "Creator Vesting" },
  ]},
  { num: "4", id: "amm", label: "The Klout AMM", sub: [
    { num: "4.1", id: "s-4-1", label: "Constant-Product Foundation" },
    { num: "4.2", id: "s-4-2", label: "Virtual vs. Real Reserves" },
    { num: "4.3", id: "s-4-3", label: "Pool Solvency Invariant" },
    { num: "4.4", id: "s-4-4", label: "Fee Distribution" },
  ]},
  { num: "5", id: "lp", label: "Liquidity Provision", sub: [
    { num: "5.1", id: "s-5-1", label: "NFT-Encoded Positions" },
    { num: "5.2", id: "s-5-2", label: "Synthetix-Style Accumulator" },
    { num: "5.3", id: "s-5-3", label: "Why Deposits Don't Move Price" },
    { num: "5.4", id: "s-5-4", label: "Withdrawal Lock & Auto-Claim" },
  ]},
  { num: "6", id: "revenue", label: "Revenue Verification", sub: [
    { num: "6.1", id: "s-6-1", label: "OAuth Pipeline" },
    { num: "6.2", id: "s-6-2", label: "The Off-Chain Oracle Problem" },
    { num: "6.3", id: "s-6-3", label: "Admin Trust Model" },
  ]},
  { num: "7", id: "dividends", label: "Quarterly Dividends", sub: [
    { num: "7.1", id: "s-7-1", label: "Snapshot Pipeline" },
    { num: "7.2", id: "s-7-2", label: "Merkle Tree Construction" },
    { num: "7.3", id: "s-7-3", label: "IPFS Anchoring" },
    { num: "7.4", id: "s-7-4", label: "Claim Window & Reversion" },
  ]},
  { num: "8", id: "ipo", label: "IPO Mechanics", sub: [
    { num: "8.1", id: "s-8-1", label: "Fixed-Price Presale" },
    { num: "8.2", id: "s-8-2", label: "Atomic End-of-Presale Flow" },
    { num: "8.3", id: "s-8-3", label: "Presale SOL Split" },
  ]},
  { num: "9", id: "security", label: "Security Model", sub: [
    { num: "9.1", id: "s-9-1", label: "On-Chain Account Constraints" },
    { num: "9.2", id: "s-9-2", label: "Integer Math Safety" },
    { num: "9.3", id: "s-9-3", label: "Replay Protection" },
    { num: "9.4", id: "s-9-4", label: "RPC Resilience" },
    { num: "9.5", id: "s-9-5", label: "Known Limitations" },
  ]},
  { num: "10", id: "economics", label: "Economics" },
  { num: "11", id: "roadmap", label: "Roadmap" },
  { num: "12", id: "conclusion", label: "Conclusion" },
  { num: "A", id: "appendix-a", label: "Appendix A — Program IDs" },
  { num: "B", id: "appendix-b", label: "Appendix B — Key PDA Seeds" },
  { num: "C", id: "appendix-c", label: "Appendix C — Glossary" },
];

/* ──────────────────────────────────────────────────────────────────
   Page
   ────────────────────────────────────────────────────────────────── */

export default function WhitepaperPage() {
  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh", color: "var(--ink-0)" }}>

      {/* ── Top bar ─────────────────────────────────────────────── */}
      <header style={{
        position: "sticky", top: 0, zIndex: 30,
        background: "rgba(7,8,10,0.85)", backdropFilter: "blur(14px)",
        borderBottom: "1px solid rgba(255,255,255,0.06)",
      }}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-3 flex items-center justify-between">
          <Link href="/" style={{
            display: "inline-flex", alignItems: "center", gap: 12, textDecoration: "none",
            color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 12,
          }}>
            <Image
              src="/Klout-logo.svg"
              alt="Klout"
              width={92}
              height={30}
              className="object-contain"
              priority
              unoptimized
            />
            <span style={{ color: "var(--ink-3)" }}>/</span>
            <span style={{ color: "var(--ink-2)" }}>whitepaper</span>
          </Link>
          <div style={{
            display: "flex", alignItems: "center", gap: 18,
            fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-3)",
          }}>
            <span className="hidden sm:inline">v1.0 · May 2026</span>
            <span className="hidden md:inline">~22 min read</span>
            <Link href="/" style={{
              color: "var(--ink-1)", textDecoration: "none",
              padding: "4px 10px", borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.08)",
            }} className="hover:text-white">
              ← Home
            </Link>
          </div>
        </div>
      </header>

      {/* ── Hero ────────────────────────────────────────────────── */}
      <section style={{ position: "relative", overflow: "hidden" }}>
        <div style={{
          position: "absolute", inset: 0,
          backgroundImage: "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
          maskImage: "radial-gradient(ellipse at 50% 30%, black 30%, transparent 75%)",
          WebkitMaskImage: "radial-gradient(ellipse at 50% 30%, black 30%, transparent 75%)",
          pointerEvents: "none",
        }} />
        <div style={{
          position: "absolute", top: "20%", left: "50%", transform: "translateX(-50%)",
          width: 900, height: 380, borderRadius: "50%",
          background: "radial-gradient(ellipse, rgba(210,255,58,0.10), transparent 70%)",
          filter: "blur(40px)", pointerEvents: "none",
        }} />
        <div className="relative max-w-[1100px] mx-auto px-4 sm:px-8 pt-14 sm:pt-24 pb-12 sm:pb-20">
          <div style={{
            display: "inline-flex", alignItems: "center", gap: 10,
            padding: "5px 14px", borderRadius: 999,
            background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.25)",
            color: "var(--lime)",
            fontFamily: "var(--font-mono)", fontSize: 11,
            textTransform: "uppercase", letterSpacing: "0.1em",
            marginBottom: 28,
          }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px var(--lime)" }} />
            Whitepaper · Version 1.0
          </div>
          <h1 style={{
            fontFamily: "var(--font-sans)", fontWeight: 500,
            fontSize: "clamp(40px, 6.5vw, 84px)", lineHeight: 0.98,
            letterSpacing: "-0.04em", margin: 0, maxWidth: 980,
          }}>
            A capital market <br />
            for <Em>creators</Em>, on Solana.
          </h1>
          <p style={{
            color: "var(--ink-2)", fontSize: 17, lineHeight: 1.65,
            margin: "24px 0 0", maxWidth: 700,
          }}>
            Klout turns verified creator revenue into a tradeable financial primitive.
            Creators tokenize a stake in their cashflow; investors buy and trade those
            stakes; and holders receive quarterly USDC distributions, proven on-chain
            with Merkle proofs. This document specifies how the system works: the
            tokens, the AMM, the dividend pipeline, and the security model.
          </p>
          <div style={{
            display: "flex", flexWrap: "wrap", gap: 12, marginTop: 36,
            fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-3)",
          }}>
            <span>Authors: Klout Labs</span>
            <span style={{ color: "var(--ink-4)" }}>·</span>
            <span>Network: Solana</span>
            <span style={{ color: "var(--ink-4)" }}>·</span>
            <span>Programs: 4 Anchor programs</span>
            <span style={{ color: "var(--ink-4)" }}>·</span>
            <span>Token Standard: SPL Token-2022</span>
          </div>
        </div>
      </section>

      {/* ── Main: TOC + Body ────────────────────────────────────── */}
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 pb-32">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-12 lg:gap-16">

          {/* ── TOC (sticky) ──────────────────────────────────── */}
          <aside className="hidden lg:block">
            <div style={{
              position: "sticky", top: 72,
              borderLeft: "1px solid rgba(255,255,255,0.06)",
              paddingLeft: 18, maxHeight: "calc(100vh - 100px)",
              overflowY: "auto",
            }} className="no-scrollbar">
              <div style={{
                fontFamily: "var(--font-mono)", fontSize: 10,
                textTransform: "uppercase", letterSpacing: "0.12em",
                color: "var(--lime)", marginBottom: 16,
              }}>
                / Contents
              </div>
              <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {TOC.map(item => (
                  <div key={item.id}>
                    <a href={`#${item.id}`} style={{
                      display: "flex", gap: 10, alignItems: "baseline",
                      textDecoration: "none", padding: "6px 0",
                      fontSize: 13, color: "var(--ink-1)",
                    }} className="hover:text-white transition-colors">
                      <span style={{
                        fontFamily: "var(--font-mono)", fontSize: 10,
                        color: "var(--ink-3)", minWidth: 22,
                      }}>
                        {item.num || "—"}
                      </span>
                      <span>{item.label}</span>
                    </a>
                    {item.sub?.map(s => (
                      <a key={s.id} href={`#${s.id}`} style={{
                        display: "flex", gap: 10, alignItems: "baseline",
                        textDecoration: "none", padding: "3px 0 3px 32px",
                        fontSize: 12, color: "var(--ink-2)",
                      }} className="hover:text-white transition-colors">
                        <span style={{
                          fontFamily: "var(--font-mono)", fontSize: 10,
                          color: "var(--ink-4)", minWidth: 24,
                        }}>
                          {s.num}
                        </span>
                        <span>{s.label}</span>
                      </a>
                    ))}
                  </div>
                ))}
              </nav>
            </div>
          </aside>

          {/* ── Body ──────────────────────────────────────────── */}
          <article style={{ paddingTop: 20 }}>

            {/* ─── ABSTRACT ──────────────────────────────────── */}
            <div id="abstract" style={{ scrollMarginTop: 96 }}>
              <div style={{
                fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--lime)",
                textTransform: "uppercase", letterSpacing: "0.16em", marginBottom: 14,
              }}>
                / Abstract
              </div>
              <h2 style={{
                fontFamily: "var(--font-sans)", fontWeight: 500,
                fontSize: 28, letterSpacing: "-0.02em",
                color: "var(--ink-0)", margin: "0 0 18px 0",
              }}>
                Tokenizing the creator economy.
              </h2>
              <P>
                The creator economy is a half-trillion-dollar industry with no public
                capital markets. Creators capture only a fraction of the enterprise
                value they generate; their earliest supporters capture none of it. We
                introduce Klout, a protocol on Solana that lets verified content
                creators tokenize a stake in their own cashflow, lets investors trade
                those stakes on a purpose-built constant-product market maker, and
                distributes quarterly revenue to holders in USDC, with on-chain
                Merkle-proof claims. Each creator is represented by a fixed supply of
                <Em> one billion </Em>SPL Token-2022 shares. Trading fees are split
                three ways: <C>35%</C> to the platform treasury, <C>30%</C> to the
                creator wallet, and <C>35%</C> to a Synthetix-style liquidity-provider
                accumulator. The system has been operating on Solana Devnet since
                early 2026 with real users, real transactions, and four production
                Anchor programs.
              </P>
            </div>

            {/* ─── §1 INTRODUCTION ───────────────────────────── */}
            <SectionMarker id="introduction" num="1" label="Introduction" />

            <SubSection id="s-1-1" num="1.1" label="An industry without capital markets." />
            <P>
              By 2027, analysts estimate the creator economy will exceed{" "}
              <Em>$500 billion</Em> in annual revenue. More than two hundred million
              people earn money producing content for an audience. And yet, none of
              that value is liquid. A YouTube creator with five million subscribers
              cannot raise growth capital without selling a piece of an off-chain LLC
              to a private investor; a TikTok creator at the inflection of their
              career cannot let their audience finance the next season; a podcast
              host cannot let their day-one fans participate in the upside they
              helped create. There is no S-1, no public float, no continuous market.
            </P>
            <P>
              The structural problem is that creator revenue lives on platforms
              (YouTube AdSense, TikTok Creator Fund, Patreon subscriptions, podcast
              sponsorships) and platforms take 30–55% off the top. The creator <em>is</em>{" "}
              the product, but owns none of the upside outside of an income stream
              that any algorithm change can vaporize overnight. Their community has it
              worse: the fans who recommended a channel at one thousand subscribers
              and helped grow it to ten million walk away with nothing.
            </P>

            <SubSection id="s-1-2" num="1.2" label="Why previous attempts failed." />
            <P>
              Several projects have attempted to build markets around individuals.
              Rally and BitClout shipped fan-token products in the 2020–2022 cycle;
              both effectively died. Friend.tech traded social attention as a bonding
              curve; volume collapsed within months. The pattern is consistent: when
              the underlying token represents nothing but a name, the price collapses
              to whatever the most recent buyer is willing to pay for a story.
              There is no fundamental anchor.
            </P>
            <P>
              The lesson is that an on-chain token representing a creator can only be
              durable if it represents <Em>verifiable cashflow</Em>. Anything else is
              a meme by another name. The technical question is whether a credible
              cashflow oracle can be built, and whether the resulting instrument can
              be made tradeable on the same infrastructure that hosts $50B+ of DeFi
              liquidity.
            </P>

            <SubSection id="s-1-3" num="1.3" label="Thesis: verified revenue, on-chain." />
            <P>
              Klout's thesis is that the missing primitive is a <Em>creator share</Em>:
              a transferable, on-chain claim to a fraction of a creator's verified
              future revenue. The claim is verifiable because platform APIs (YouTube
              Analytics, X, TikTok via third-party aggregators) expose real,
              audit-able subscriber and revenue numbers. The instrument is liquid
              because trading happens on a custom AMM optimized for the asymmetric
              liquidity profile of long-tail creators. And the yield is real because
              creators wire USDC into a Merkle-tree distributor every quarter, which
              holders claim on-chain against a snapshot of their position.
            </P>
            <Callout kind="key" title="What Klout is not">
              Klout shares are not equity in the creator's company, not securities in
              any traditional sense, and not promises of future cashflows enforceable
              in court. They are programmable claims against a program that
              the creator has committed to funding quarterly. The enforcement is
              economic and reputational, not legal. The remainder of this paper is
              concerned with making the economic and technical guarantees as strong as
              possible.
            </Callout>

            {/* ─── §2 SYSTEM OVERVIEW ────────────────────────── */}
            <SectionMarker id="system" num="2" label="System Overview" />

            <SubSection id="s-2-1" num="2.1" label="Programs and actors." />
            <P>
              Klout is built as four Anchor programs deployed on Solana. They are
              composable, permissioned where necessary, and otherwise public.
            </P>
            <DataTable
              headers={["Program", "Purpose", "Key Authority"]}
              rows={[
                ["token-factory",      "Creates the SPL Token-2022 mint and CreatorProfile for each listed creator. Records the algorithmically-derived IPO price, share supply, and reserve vault.", "Creator-initiated; admin co-signs after revenue verification (gated by tf_config PDA)"],
                ["creator-market-v2",  "Custom constant-product AMM. Owns presale, post-presale activation, swaps, and LP positions for every listed creator.",          "Permissionless trading; creator-initiated init (admin co-signs)"],
                ["vesting",            "Locks the creator's retained shares. Releases a 5% tranche each time a dividend round is funded.",                                "Permissionless release (gated by dividend state)"],
                ["dividend-distributor","Merkle-root-anchored USDC distributor. Verifies holder snapshots and processes individual claims.",                              "Per-round admin initialization"],
              ]}
            />
            <P>
              These four programs interact with three classes of off-chain participants:
            </P>
            <DataTable
              headers={["Actor", "Role"]}
              rows={[
                ["Creator", "Connects social accounts, completes revenue verification, sets a target raise percentage, launches the IPO, funds quarterly distributions."],
                ["Investor", "Buys at the fixed IPO price, holds for dividends, trades on the AMM, claims quarterly USDC against the Merkle distributor."],
                ["Liquidity Provider", "Deposits SOL into the creator's pool to deepen liquidity. Earns a share of trading fees proportional to time-weighted contribution."],
              ]}
            />

            <SubSection id="s-2-2" num="2.2" label="Creator lifecycle." />
            <P>
              A creator's account transitions through a small state machine, mirrored
              both on-chain (in the <C>CreatorProfile</C> account) and off-chain (in
              the platform database). The creator drives every step from their own
              dashboard. The admin's only role is verifying the authenticity of the
              creator's reported revenue; the remaining transitions are creator-
              initiated or permissionless (triggered by a market event).
            </P>
            <CodeBlock label="CreatorStatus state machine">
{`DRAFT
  └─ creator completes onboarding (4 steps)
       └─> PENDING_VERIFICATION
              └─ admin verifies the reported revenue against platform APIs
                   └─> REVENUE_VERIFIED
                          └─ algorithm computes price from verified revenue;
                             creator creates the token from their dashboard
                               └─> VERIFIED_READY_FOR_IPO
                                      └─ creator launches the IPO
                                           └─> IPO_ACTIVE
                                                  └─ presale ends (sold out or timer)
                                                       └─> LISTED   (AMM live)`}
            </CodeBlock>
            <P>
              The interesting transitions for the protocol are the last two. The move
              from <C>VERIFIED_READY_FOR_IPO</C> to <C>IPO_ACTIVE</C> is a single
              atomic transaction containing two instructions: <C>initialize_creator</C>
              on the AMM program (which materializes the pool state and vault PDAs),
              and <C>mint_offered_shares</C> on the token factory (which mints the
              offered float directly into the pool vault). The move from{" "}
              <C>IPO_ACTIVE</C> to <C>LISTED</C> is permissionless and described in §8.2.
            </P>

            {/* ─── §3 TOKEN MECHANICS ────────────────────────── */}
            <SectionMarker id="tokens" num="3" label="Token Mechanics" />

            <SubSection id="s-3-1" num="3.1" label="The 1,000,000,000 standard." />
            <P>
              Every creator on Klout is represented by exactly{" "}
              <Em>one billion shares</Em>, with zero decimals. The fixed supply is a
              deliberate design choice: it eliminates per-creator supply negotiation,
              makes mental valuation trivial (price × 10⁹ = fully-diluted market cap),
              and ensures that all dividend math can be expressed as a simple
              proportion of the global supply without needing per-creator
              normalization. There are no inflationary mechanics, no creator-initiated
              dilution, no mint authority post-launch. The token factory program
              renounces mint authority after the offered shares are minted.
            </P>
            <Formula label="Per-creator share supply">
{`TOTAL_SUPPLY = 1,000,000,000 shares  (10⁹)
DECIMALS     = 0
STANDARD     = SPL Token-2022
MINT PDA     = ["mint", creator_wallet_pubkey]`}
            </Formula>

            <SubSection id="s-3-2" num="3.2" label="Distribution split." />
            <P>
              The supply is split three ways at the moment of token creation. The
              float ratio <C>offered_pct</C> is chosen by the creator during
              onboarding, clamped on-chain to <C>MIN_OFFERED_PCT = 5%</C> and{" "}
              <C>MAX_OFFERED_PCT = 50%</C>. The other two slices are constants,
              denominated in basis points.
            </P>
            <DataTable
              headers={["Allocation", "Destination", "Default %", "Notes"]}
              rows={[
                ["offered_shares", "Pool vault (AMM)",            "5–50%", "Minted directly to pool_vault during launch-ipo. Becomes the IPO float."],
                ["amm_reserve",    "tf_config PDA ATA",          "5%",    "AMM_RESERVE_BPS = 500. Moved into pool_vault during activate_amm to seed AMM token reserves."],
                ["retained_shares", "Vesting vault",              "45–90%", "Locked. Released to creator in 5% tranches per dividend round (see §3.4)."],
              ]}
            />
            <Callout kind="note" title="A worked example">
              A creator with <C>offered_pct = 20%</C> mints 200,000,000 shares into the
              pool vault for the IPO, 50,000,000 shares (5% of supply) into the reserve
              vault, and 750,000,000 shares into the vesting vault. At the moment the
              presale ends, the 50M reserve is released into the pool vault to seed
              AMM liquidity. The 750M sits in vesting and trickles out at 5% per
              quarterly dividend round, meaning full unlock takes ~20 funded rounds,
              or roughly five years of consistent quarterly distributions.
            </Callout>

            <SubSection id="s-3-3" num="3.3" label="SPL Token-2022 and the transfer fee." />
            <P>
              Klout shares are SPL Token-2022 mints with the <C>TransferFee</C>{" "}
              extension enabled at <C>PLATFORM_TRANSFER_FEE_BPS = 100</C> (1%). The
              fee applies to every transfer of the token, not just trades on the
              Klout AMM, but also peer-to-peer transfers, wallet-to-wallet sweeps,
              and any third-party DEX routing that may exist in the future. The fee
              is collected automatically at the SPL layer and accrues to the platform
              treasury without requiring a separate instruction. This is the
              difference between the protocol's <em>trading</em> fee (charged inside
              the AMM, see §4.4) and the protocol's <em>transfer</em> fee (charged at
              the token standard layer on every movement).
            </P>
            <P>
              The token also uses the <C>MetadataPointer</C> extension to anchor each
              creator's display name, symbol, and metadata URI on-chain. The URI
              itself is an <C>ipfs://&lt;CID&gt;</C> reference to a Metaplex-standard
              JSON document (name, symbol, description, avatar image, external URL,
              and trait attributes for handle and platform) that is pinned to IPFS
              via Pinata at the moment of token creation. This eliminates the
              dependency on an off-chain metadata server: a wallet resolving a Klout
              token reads the URI from the on-chain mint, fetches the JSON from any
              IPFS gateway, and renders the correct creator identity even if the
              Klout platform itself is unavailable.
            </P>

            <SubSection id="s-3-4" num="3.4" label="Creator vesting." />
            <P>
              The retained portion of the creator's supply (anywhere from 45% to 90%
              depending on <C>offered_pct</C>) is locked in a vesting vault at the
              moment of token creation. The vault is an ATA controlled by the{" "}
              <C>vesting_account</C> PDA, which is itself derived from the creator
              wallet and the mint. Release is gated by dividend activity: each time
              a dividend round transitions to the <C>FUNDED</C> state, the protocol
              releases <C>DEFAULT_TRANCHE_BPS = 500</C> (5%) of the original locked
              amount to the creator. Replay is prevented by a per-round{" "}
              <C>vesting_release</C> PDA derived from <C>(vesting_account, round, year)</C>.
            </P>
            <Formula label="Vesting tranche per dividend round">
{`tranche = total_locked_amount × 0.05
released = Σ tranche  (over funded rounds)
remaining = total_locked_amount − released

Full release ≈ 20 funded rounds ≈ 5 years
(at the protocol's 4 rounds/year cadence)`}
            </Formula>
            <P>
              The design intent is alignment: the creator's largest holding only
              unlocks if they actually pay their holders. Skipped quarters mean
              skipped unlocks. A creator can voluntarily fund a round even with zero
              external revenue (e.g. paying out of pocket or treasury reserves), but
              cannot release vesting without funding.
            </P>

            {/* ─── §4 AMM ────────────────────────────────────── */}
            <SectionMarker id="amm" num="4" label="The Klout AMM" />

            <P>
              Klout uses a purpose-built constant-product AMM, not a Raydium fork and
              not a Serum/OpenBook orderbook. The choice is driven by the asymmetric
              liquidity profile of creator tokens: extremely concentrated around the
              IPO price at launch, with long-tail volatility as the underlying
              cashflow data updates. A CPMM with separable virtual and real reserves
              provides the simplest robust solution.
            </P>

            <SubSection id="s-4-1" num="4.1" label="Constant-product foundation." />
            <P>
              The core swap math is the canonical Uniswap-V2 invariant: at any
              quiescent state, <C>x × y = k</C>, where <C>x</C> is the SOL-denominated
              reserve and <C>y</C> is the share-denominated reserve. A buy of{" "}
              <C>Δx</C> SOL net of fees returns:
            </P>
            <Formula label="Constant-product swap output (buy)">
{`Δy = (y × Δx) / (x + Δx)

where:
  x  = sol_reserves  (virtual)
  y  = token_reserves  (virtual)
  Δx = sol_in_after_fee`}
            </Formula>
            <P>
              The same identity, transposed, governs sells. All calculations on-chain
              use <C>u128</C> intermediates with <C>checked_mul</C> /{" "}
              <C>checked_div</C> to eliminate overflow risk, and the result is
              clamped back to <C>u64</C> with a fallible cast that returns the{" "}
              <C>MathOverflow</C> error rather than wrapping silently.
            </P>

            <SubSection id="s-4-2" num="4.2" label="Virtual vs. real reserves." />
            <P>
              The pool state carries <Em>two pairs of reserves</Em>, which serve
              distinct purposes:
            </P>
            <DataTable
              headers={["Field", "Used for", "Affects price?"]}
              rows={[
                ["virtual_sol_reserves",   "Price calculation (the x in x·y=k)",           "Yes"],
                ["virtual_token_reserves", "Price calculation (the y in x·y=k)",           "Yes"],
                ["real_sol_reserves",      "Pool solvency (can the pool actually pay?)",   "No"],
                ["real_token_reserves",    "Pool solvency (does the pool hold enough?)",   "No"],
              ]}
            />
            <P>
              This separation is the architectural key to the LP system described
              in §5. A liquidity provider deposits SOL into <C>real_sol_reserves</C>{" "}
              without affecting <C>virtual_sol_reserves</C>. The pool gets <em>deeper</em>,{" "}
              so slippage decreases for the same trade size, without the AMM quoting
              a different price. The price function reads only the virtual pair; the
              real pair is consulted exclusively to verify that the pool actually
              has enough underlying to honor the outputs it has quoted.
            </P>

            <SubSection id="s-4-3" num="4.3" label="Pool solvency invariant." />
            <P>
              Every operation on the pool (buys, sells, deposits, withdrawals, fee
              claims) preserves the following invariant on the pool's lamport
              balance. Violating it means either a calculation bug or an unauthorized
              SOL movement.
            </P>
            <Formula label="Pool solvency invariant">
{`pool_state.lamports() − rent_exempt_min
   = real_sol_reserves + lp_fees_claimable`}
            </Formula>
            <P>
              In plain English: every lamport held by the pool account belongs to
              exactly one of two buckets. Either it is part of the active AMM
              liquidity (<C>real_sol_reserves</C>, available for trades and
              withdrawals), or it is owed to liquidity providers as accrued fees
              (<C>lp_fees_claimable</C>). The Synthetix-style accumulator{" "}
              <C>reward_per_weight_acc</C> is a pure accounting register and does
              not appear in the invariant; no SOL is held against it directly.
            </P>
            <Callout kind="note" title="Proof per operation">
              Each instruction in <C>creator-market-v2</C> is accompanied by a delta
              table showing how it moves <C>pool_lamports</C>, <C>real_sol_reserves</C>,
              and <C>lp_fees_claimable</C>. The invariant is checked by inspection at
              the call site; deviations are caught during testing. Future versions
              will assert the invariant directly inside each instruction as a
              defense-in-depth measure.
            </Callout>

            <SubSection id="s-4-4" num="4.4" label="Fee distribution." />
            <P>
              The AMM charges a single trading fee of <C>100 BPS</C> (1%) on every
              buy and sell. The fee is stored in <C>global_config.fee_basis_points</C>{" "}
              and can be adjusted by the protocol admin, but the program enforces a{" "}
              hard on-chain cap of <C>MAX_FEE_BPS = 1000</C> (10%). Any attempt to
              set a higher value is rejected by the program itself, not by policy.
              Users can verify this guarantee directly from the bytecode: the fee
              they pay can never exceed 10%, regardless of who controls the admin
              key. The collected fee is split three ways, computed and routed
              on-chain in the buy and sell instructions:
            </P>
            <DataTable
              headers={["Recipient", "Share", "Destination"]}
              rows={[
                ["Platform treasury", "35%", "Treasury wallet, transferred each trade"],
                ["Creator wallet",    "30%", "Creator's SOL wallet, transferred each trade"],
                ["LP fee pool",       "35%", "Added to lp_fees_claimable, claimable by NFT holders pro-rata"],
              ]}
            />
            <P>
              Notably, the creator's <C>30%</C> share is transferred <Em>instantly</Em>{" "}
              on every trade. There is no claim step, no batching, no waiting period.
              A live AMM with continuous trading produces a continuous SOL income
              stream for the creator independent of dividend funding. This is the
              second cashflow leg for creators on Klout; quarterly dividends are the
              first.
            </P>

            {/* ─── §5 LP SYSTEM ──────────────────────────────── */}
            <SectionMarker id="lp" num="5" label="Liquidity Provision" />

            <SubSection id="s-5-1" num="5.1" label="NFT-encoded positions." />
            <P>
              Each LP position is represented as a unique SPL Token-2022 NFT
              (supply 1, decimals 0) minted at deposit time. The NFT holder is the
              owner of the position. The on-chain account tracking the position is a
              PDA derived from the NFT mint: <C>["lp_pos_v2", nft_mint_pubkey]</C>.
              This design has two consequences. First, positions are transferable:
              the LP NFT can be sold, gifted, or used as collateral in unrelated
              protocols. Second, ownership is verifiable without trust: the program
              only needs to confirm that the signer owns the NFT to authorize a fee
              claim or a withdrawal.
            </P>

            <SubSection id="s-5-2" num="5.2" label="Synthetix-style accumulator." />
            <P>
              Liquidity providers earn the <C>35%</C> LP slice of every trade. The
              distribution mechanism is the classic Synthetix staking accumulator,
              adapted for SOL-denominated rewards. The pool maintains a running
              counter <C>reward_per_weight_acc</C> (u128 for precision). Each LP
              position records the value of the accumulator at the time of deposit
              (<C>reward_per_weight_at_deposit</C>) and a position weight equal to the
              deposited SOL amount.
            </P>
            <Formula label="LP reward accumulator update on each trade">
{`Δreward_per_weight = (lp_fee_lamports × 1e18) / total_position_weight
reward_per_weight_acc += Δreward_per_weight

pending(position) = position.weight ×
   (reward_per_weight_acc − position.reward_per_weight_at_deposit) / 1e18`}
            </Formula>
            <P>
              The 1e18 scaling factor keeps the integer math precise enough that even
              dust trades against very large pools register correctly. When an LP
              claims fees, the position's <C>reward_per_weight_at_deposit</C> is
              advanced to the current accumulator value and the pending amount is
              transferred from <C>lp_fees_claimable</C> to the NFT holder's wallet.
            </P>

            <SubSection id="s-5-3" num="5.3" label="Why LP deposits don't move price." />
            <P>
              In a vanilla Uniswap-style pool, adding liquidity requires the LP to
              deposit both sides of the pair (SOL and the token) in the current pool
              ratio. This either dilutes existing holders or requires the LP to
              acquire tokens at market price first. For long-tail creator tokens,
              either outcome is undesirable: the float is too small to support
              meaningful LP bootstrapping without significant slippage.
            </P>
            <P>
              The Klout AMM solves this by accepting <Em>single-sided SOL deposits</Em>{" "}
              that flow into <C>real_sol_reserves</C> only. Because the price-quoting
              function reads <C>virtual_sol_reserves</C>, an LP deposit changes the
              pool's solvency but not the quoted price. The trade-off is that LPs do
              not receive a corresponding token side; they receive only fee yield,
              not a claim on the share supply itself. This is the correct semantic
              for the asset: LPs are not buying into the creator's revenue; they
              are providing trading liquidity in exchange for trading fees.
            </P>

            <SubSection id="s-5-4" num="5.4" label="Withdrawal lock and auto-claim." />
            <P>
              Each LP position carries a 7-day withdrawal lock, starting from the
              deposit timestamp. During the lock period, the LP can claim accrued
              fees at any time via <C>claim_lp_fees</C>, but cannot withdraw principal.
              After the lock expires, <C>withdraw_liquidity</C> burns the NFT,
              auto-claims any remaining pending fees, and returns the principal SOL
              to the holder. The lock prevents fee-yield arbitrage where an attacker
              deposits seconds before a known large trade and withdraws immediately
              after, capturing fees without taking commensurate impermanence risk.
            </P>

            {/* ─── §6 REVENUE VERIFICATION ───────────────────── */}
            <SectionMarker id="revenue" num="6" label="Revenue Verification" />

            <SubSection id="s-6-1" num="6.1" label="The OAuth pipeline." />
            <P>
              A Klout share is only meaningful if the underlying revenue is real. The
              protocol verifies revenue via OAuth-authenticated reads from the
              platforms where that revenue originates. During onboarding a creator
              connects one or more of:
            </P>
            <DataTable
              headers={["Platform", "Source", "Metrics retrieved"]}
              rows={[
                ["YouTube",   "YouTube Data API + YouTube Analytics API",  "Subscribers, monthly views, RPM, estimated revenue"],
                ["X (Twitter)","X API v2",                                 "Followers, impressions, engagement rate"],
                ["TikTok",    "TikTok Open API + Apify aggregator",        "Followers, average views, posting cadence"],
              ]}
            />
            <P>
              The OAuth tokens are stored encrypted at rest (AES-256-GCM, key in
              environment) and refreshed on a daily metrics-update cron. The
              valuation algorithm consumes the latest metrics per platform and
              the verified revenue to compute the IPO price deterministically. The
              admin's role is restricted to verifying the authenticity of the
              reported revenue against the connected platform data; the admin does
              not set or override the resulting price.
            </P>

            <SubSection id="s-6-2" num="6.2" label="The off-chain oracle problem." />
            <P>
              Revenue lives on Web2 platforms. There is no way to verify a YouTube
              channel's monthly RPM purely from on-chain data; the data does not
              exist on-chain. Any system claiming to tokenize creator revenue must
              therefore solve an oracle problem: how can holders trust that the
              numbers driving distributions are correct?
            </P>
            <P>
              Klout's answer is graduated. Distributions are not driven by the
              platform's view of revenue; they are driven by the actual USDC the
              creator wires into the dividend distributor each quarter. The platform's
              role is in <em>producing the indicative IPO price from a deterministic
              valuation algorithm</em> and in <em>verifying that the creator's claimed
              revenue is consistent with the platform-API reading</em>. If a creator
              funds less than the implied
              yield, holders see that immediately on-chain and can sell the token.
              The cashflow itself is the oracle.
            </P>

            <SubSection id="s-6-3" num="6.3" label="Admin trust model." />
            <P>
              Klout's admin keys hold three powers, each gated by a config PDA
              (<C>tf_config</C> for the token factory, <C>dd_config</C> for the
              dividend distributor, and <C>global_v2</C> for the AMM). The admin
              does not drive the creator's lifecycle. The creator initiates every
              action from their own dashboard (token creation, IPO launch, dividend
              funding). The admin's powers are exercised automatically by the
              backend as a co-signer for the on-chain instructions that the program
              currently requires admin gating for, after the off-chain revenue
              verification has succeeded:
            </P>
            <DataTable
              headers={["Power", "Effect", "Mitigation"]}
              rows={[
                ["Verify creator revenue",  "Off-chain check that the creator's reported revenue matches the connected platform APIs before the algorithm runs", "Verification is auditable; resulting algorithmic price is visible on-chain before launch"],
                ["Co-sign token creation",  "Required on-chain signer for the creator-initiated initialize_creator instruction", "Mints are capped at 10⁹ shares; offered_pct clamped to 5–50%"],
                ["Update fee config",       "Change global AMM fee BPS",                       "Hard cap MAX_FEE_BPS = 1000 (10%) enforced on-chain"],
              ]}
            />
            <P>
              The admin <em>cannot</em> mint additional shares after the IPO completes
              (the <C>offered_shares_minted</C> flag is one-way, on-chain), cannot
              modify a creator's vesting schedule, cannot redirect trading fees,
              cannot rewrite Merkle roots after distributors are created, and cannot
              claim on a holder's behalf. The compromise of an admin key is bounded:
              new listings would be at risk, existing listings would not be.
            </P>

            {/* ─── §7 DIVIDENDS ──────────────────────────────── */}
            <SectionMarker id="dividends" num="7" label="Quarterly Dividends" />

            <SubSection id="s-7-1" num="7.1" label="Snapshot pipeline." />
            <P>
              Distributions are based on a single block-height snapshot of token
              holders taken when the quarterly round is prepared. The snapshot is
              produced by querying Helius's DAS API (Token-2022-aware) and paginating
              through every token account for the creator's mint, with a fallback to
              a direct <C>getProgramAccounts</C> call against the Token-2022 program
              with a memcmp filter on the mint address. This fallback returns the
              full set of holders, not a truncated top-N list, along with each
              account's owner and exact balance (read from bytes 32–40 and 64–72 of
              the SPL token account layout). Accounts that represent platform-
              controlled supply (the pool vault, the vesting vault, the creator's
              treasury ATA, the reserve vault) are excluded by address before
              allocations are computed.
            </P>
            <Formula label="Allocation per holder">
{`holder_share = holder_balance / eligible_supply
allocation_usdc = round.total_payout_usdc × holder_share

eligible_supply = total_supply − Σ(excluded_balances)`}
            </Formula>

            <SubSection id="s-7-2" num="7.2" label="Merkle tree construction." />
            <P>
              Once allocations are computed, the platform builds a Merkle tree where
              each leaf encodes a single holder allocation. The encoding is
              deliberately minimal and identical between off-chain construction
              (TypeScript) and on-chain verification (Anchor / Rust):
            </P>
            <Formula label="Merkle leaf encoding">
{`leaf = keccak256(
   wallet_pubkey_bytes_32  ||  amount_bytes_8_le
)`}
            </Formula>
            <P>
              The encoding is order-sensitive and uses keccak256 across both sides of
              the system. Off-chain the leaf is constructed in{" "}
              <C>merkleService.ts</C>; on-chain the same byte concatenation is
              re-hashed during claim verification. Any drift between the two would
              break every claim, which is why both pieces of code share a single
              <C>hashFn</C> wrapper backed by the same keccak primitive.
            </P>

            <SubSection id="s-7-3" num="7.3" label="IPFS anchoring." />
            <P>
              The full Merkle tree (including every leaf, the proofs, and the
              metadata) is uploaded to IPFS via Pinata, and the resulting CID is
              stored on the <C>DividendRound</C> record alongside the on-chain root
              hash. A holder can therefore verify their proof independently of the
              Klout backend by fetching the CID, reconstructing the tree, and
              checking that the on-chain root matches. This is the strongest property
              of the dividend system: a working IPFS gateway is sufficient to claim
              what is owed, with no dependency on Klout's API being available.
            </P>

            <SubSection id="s-7-4" num="7.4" label="Claim window and reversion." />
            <P>
              When a creator funds the distributor with USDC, the round transitions
              to <C>FUNDED</C> and the on-chain account starts a 90-day claim window.
              Each successful claim writes a <C>claim_status</C> PDA derived from{" "}
              <C>(distributor_pda, claimant_pubkey)</C>, which makes the operation
              one-shot per holder and round. Any USDC unclaimed at window expiry
              reverts to the creator wallet via a permissionless <C>reclaim</C>{" "}
              instruction. This bounds the protocol's exposure to lost-key holders
              and prevents indefinite USDC lockup in distributor PDAs.
            </P>

            {/* ─── §8 IPO ────────────────────────────────────── */}
            <SectionMarker id="ipo" num="8" label="IPO Mechanics" />

            <SubSection id="s-8-1" num="8.1" label="Fixed-price presale." />
            <P>
              The IPO is a fixed-price presale, not a Dutch auction or a bonding-curve
              fair-launch. The creator selects an <C>offered_pct</C> (5–50%); the
              platform's valuation algorithm then computes a per-share price in
              lamports from the creator's verified revenue and audience metrics.
              The creator initiates the on-chain token creation from their own
              dashboard, and the deterministic algorithm output is what gets written
              to the on-chain CreatorProfile. The admin's role is limited to
              verifying the authenticity of the revenue inputs that feed the
              algorithm. Shares are
              available to anyone with a Solana wallet at that fixed price until
              either the entire float sells out or the 7-day window expires.
              Slippage during presale is structurally zero; every buyer pays the
              same per-share price.
            </P>

            <SubSection id="s-8-2" num="8.2" label="Atomic end-of-presale flow." />
            <P>
              When the presale ends (by sell-out or by timer), the system must
              perform three on-chain operations to transition the creator to{" "}
              <C>LISTED</C>:
            </P>
            <CodeBlock label="End-of-presale sequence (ipoMonitorJob, 30s polling)">
{`1. end_presale
   ├─ if presale_complete is false:
   │   distribute presale SOL:
   │     95.0% → creator wallet
   │      2.5% → platform treasury
   │      2.5% → stays in pool_state as initial AMM SOL seed
   └─ flips presale_complete = true

2. release_reserve_vault                          (try/catch — idempotent)
   moves the 5% reserve from tf_config PDA's ATA
   into pool_vault, ensuring pool_vault has tokens

3. activate_amm
   reads token balance from pool_vault
   reads SOL balance from pool_state
   sets virtual_sol_reserves = presale_price × INITIAL_VIRTUAL_TOKEN_RESERVES
   so the initial AMM price equals the IPO price exactly
   flips amm_live = true`}
            </CodeBlock>
            <P>
              The three steps are executed sequentially by the off-chain monitor job.
              <C>release_reserve_vault</C> is the critical step: if the entire float
              sold out, the pool vault would have zero tokens at activation time, and{" "}
              <C>activate_amm</C> would fail its solvency precondition. By moving the
              5% reserve into the pool vault first, the AMM is guaranteed to have
              tokens to quote against. The call is wrapped in <C>try/catch</C>
              because on subsequent retries (e.g. after a slow-devnet timeout) the
              reserve may already have moved; the on-chain instruction rejects the
              double-move cleanly and execution continues.
            </P>
            <P>
              A subtle but important property of <C>activate_amm</C> is that the
              initial AMM quote is continuous with the IPO. Although 97.5% of the
              presale SOL has already left the pool by activation time, the
              instruction sets <C>virtual_sol_reserves</C> dynamically to{" "}
              <C>presale_price × INITIAL_VIRTUAL_TOKEN_RESERVES</C>, which makes
              the first quoted price on the AMM equal the IPO price exactly. The
              real reserves are decoupled from the price function (§4.2), so the
              token does not gap up or down at the moment of listing; price
              movement only begins with the first post-IPO trade. This eliminates
              an entire class of launch artefacts (snipe-bot front-running, false
              initial wicks, mispriced LP entry) that arise when an AMM is seeded
              with imbalanced real reserves alone.
            </P>

            <SubSection id="s-8-3" num="8.3" label="Presale SOL split." />
            <P>
              The economic rationale for the 95/2.5/2.5 split is straightforward.
              The creator receives the dominant share because they are the source of
              the underlying cashflow asset and bear the ongoing obligation to fund
              dividends. The platform takes a small operational cut, recognized as
              revenue. The final 2.5% remains in the pool state as the initial SOL
              side of the AMM. Without it, the post-presale pool would launch with
              effectively zero quote-side liquidity.
            </P>
            <P>
              The 2.5% seed is deliberately small; it is sufficient to bootstrap
              price discovery, but not to support meaningful exit volume. Depth
              is intended to be supplied by third-party liquidity providers, who
              deposit SOL into <C>real_sol_reserves</C> in exchange for a
              transferable LP NFT and a pro-rata claim on trading fees (§5). This
              keeps presale proceeds flowing primarily to the creator while
              outsourcing market-making to participants who are explicitly
              compensated for it, and it lets the realized depth of each pool
              scale with genuine market interest rather than with a fixed
              protocol subsidy. Until LPs commit capital, holders can still
              transact against the seed reserves, but realized slippage will
              reflect the thin book.
            </P>

            {/* ─── §9 SECURITY ───────────────────────────────── */}
            <SectionMarker id="security" num="9" label="Security Model" />

            <SubSection id="s-9-1" num="9.1" label="On-chain account constraints." />
            <P>
              Every Anchor instruction in the protocol verifies the structural
              identity of every account it touches. Mints are validated against the
              pool state's recorded mint; pool vaults are validated as the correct
              ATA of the pool state PDA; user token accounts are validated as the
              correct ATA of the user. There are no <C>UncheckedAccount</C> fields
              on critical paths. Admin instructions check{" "}
              <C>signer == config.admin</C> at the constraint layer, not in the
              instruction body, so failure happens before any state mutation.
            </P>

            <SubSection id="s-9-2" num="9.2" label="Integer math safety." />
            <P>
              Every arithmetic operation on financial quantities uses the checked
              variants (<C>checked_mul</C>, <C>checked_add</C>, <C>checked_sub</C>,{" "}
              <C>checked_div</C>) and returns the <C>MathOverflow</C> error on
              violation. Calculations that risk overflow at <C>u64</C> precision
              (notably <C>tokens_to_buy × presale_price</C> in the presale path) are
              promoted to <C>u128</C> intermediates and demoted back via{" "}
              <C>try_into()</C> so that overflow is detected rather than masked.
            </P>

            <SubSection id="s-9-3" num="9.3" label="Replay protection." />
            <P>
              Two operations require replay protection: vesting tranche release and
              dividend claim. Both are addressed by deriving a per-event PDA that
              the instruction creates exactly once, with subsequent attempts
              failing on account-already-initialized:
            </P>
            <DataTable
              headers={["PDA seed", "Protects against", "Initialized by"]}
              rows={[
                ['["vesting_release", vesting_account, round, year_le]', "Releasing the same vesting tranche twice", "vesting program release instruction"],
                ['["claim_status", distributor_pda, claimant]',          "Same wallet claiming twice in one round",  "dividend-distributor claim instruction"],
              ]}
            />

            <SubSection id="s-9-4" num="9.4" label="RPC resilience." />
            <P>
              Solana RPC endpoints expose two transaction-confirmation primitives:
              <C>signatureSubscribe</C> (WebSocket-based) and{" "}
              <C>getSignatureStatus</C> (HTTP polling). Anchor's default{" "}
              <C>.rpc()</C> uses the former, which is incompatible with HTTP-only RPC
              endpoints; the TCP connection drops after ~30 seconds even though the
              transaction has landed on chain. The protocol's backend bypasses this
              by routing every critical transaction through{" "}
              <C>sendAndConfirmPolling()</C>, a 3-second-interval poll of{" "}
              <C>getSignatureStatus</C> with a 120-second total budget. This makes
              the protocol's backend operations RPC-implementation-agnostic.
            </P>

            <SubSection id="s-9-5" num="9.5" label="Known limitations." />
            <Callout kind="warn" title="Where the protocol asks for trust">
              The protocol does not eliminate trust; it bounds it. Trust assumptions
              that remain in v1.0:
              <br /><br />
              <strong>(a)</strong> The creator drives the lifecycle (token
              creation, IPO launch, dividend funding) from their own dashboard,
              but the on-chain <C>initialize_creator</C> instruction currently
              requires the platform's admin key as a co-signer. In normal
              operation the admin co-signs whatever the creator initiates after
              revenue verification, and the price is the deterministic output of
              the valuation algorithm. A compromised admin key cannot mint
              additional shares of existing creators, but could refuse to co-sign
              legitimate creator actions, list bogus creators, or submit prices
              that deviate from the algorithm on new listings.
              <br /><br />
              <strong>(b)</strong> Revenue verification depends on platform APIs
              (YouTube, X, etc.). A creator who can manipulate their platform metrics
              (e.g. via inauthentic engagement) could inflate their indicative
              valuation. The verification pipeline mitigates this with a
              dedicated authenticity layer (bot-and-inauthentic-engagement
              detection, cross-platform anomaly checks, and weighting of metrics
              that are structurally harder to forge), but these are heuristics
              rather than guarantees and no listing-moment check can be 100%
              certain. The cashflow oracle (§6.2) catches the residual cases
              downstream but not at the listing moment.
              <br /><br />
              <strong>(c)</strong> Dividend funding is voluntary. The protocol cannot
              force a creator to fund a quarterly distribution. The disincentive is
              reputational and the secondary-market price effect of an unfunded
              quarter. A brand-to-creator sponsorship escrow with protocol-routed
              dividend allocation is on the roadmap (§11) to reduce reliance on
              voluntary funding over time.
            </Callout>

            {/* ─── §10 ECONOMICS ─────────────────────────────── */}
            <SectionMarker id="economics" num="10" label="Economics" />
            <P>
              The protocol earns from two distinct streams, both on-chain and
              automatic. The first is the platform's share of AMM trading fees:{" "}
              <C>35%</C> of the configurable trading fee (currently 1% of trade
              notional). The second is the 1% SPL Token-2022 transfer fee, which
              accrues on every share movement, including third-party DEX routing
              and peer-to-peer transfers. Both fees are non-discretionary at the
              program level; the platform admin can update the fee BPS within the{" "}
              <C>MAX_FEE_BPS</C> cap but cannot redirect collected fees to a
              different recipient.
            </P>
            <P>
              Creators earn from three streams. They keep <C>95%</C> of presale
              proceeds at IPO, receive <C>30%</C> of every AMM trading fee in real
              time, and unlock vested shares at <C>5%</C> per funded dividend round.
              Holders earn from one stream: their pro-rata share of every quarterly
              USDC distribution, plus any capital appreciation on the secondary
              market.
            </P>
            <DataTable
              headers={["Counterparty", "Cashflow leg", "Frequency"]}
              rows={[
                ["Platform",  "AMM fee 35% + transfer fee 1%",                  "Per trade / per transfer"],
                ["Creator",   "Presale 95% + AMM fee 30% + vesting tranche 5%", "One-time / per trade / per round"],
                ["LP",        "AMM fee 35% pool",                               "Per trade, claimable any time"],
                ["Holder",    "Quarterly USDC distribution",                    "Quarterly (per funded round)"],
              ]}
            />

            {/* ─── §11 ROADMAP ───────────────────────────────── */}
            <SectionMarker id="roadmap" num="11" label="Roadmap" />
            <P>
              The protocol is live on Solana Devnet as of Q1 2026 with the four
              programs described in this paper in production. Subsequent phases
              extend the system in three directions: deeper instruments, broader
              creator reach, and stronger compliance posture.
            </P>
            <DataTable
              headers={["Phase", "Window", "Deliverables"]}
              rows={[
                ["Foundation (done)", "Q1–Q2 2026", "V2 AMM, creator onboarding, quarterly distributions, bundles, leaderboard, real-time trading"],
                ["Growth",            "Q3 2026",    "First 50 verified creators, referral system, copy trading, mobile-PWA, viral embed widgets, mainnet"],
                ["Scale",             "Q4 2026",    "Institutional API access, premium analytics tier, portfolio sharing, multi-chain bridge exploration"],
                ["Ecosystem",         "2027",       "Creator index funds, broader platform revenue verification, underwriting partnerships, brand–creator sponsorship escrow with milestone-gated payouts and protocol-routed dividend allocation"],
              ]}
            />

            {/* ─── §12 CONCLUSION ────────────────────────────── */}
            <SectionMarker id="conclusion" num="12" label="Conclusion" />
            <P>
              The creator economy is the largest emerging asset class without a
              capital market. Klout proposes a specific way to build one: tokenize a
              fixed share of every creator's cashflow, list it on a purpose-built
              AMM, and distribute revenue quarterly in stablecoin through Merkle
              proofs. The architecture is conservative where it can be (a
              constant-product AMM, a standards-compliant token, a Merkle distributor
              that's been used in production by other protocols for years) and
              opinionated where it must be: separable virtual/real reserves so
              liquidity can be added without price impact, NFT-encoded LP positions
              so liquidity itself is transferable, and a vesting schedule whose
              unlocks are gated by actual dividend funding so the creator's largest
              holding is contingent on doing the work.
            </P>
            <P>
              We do not believe this is the final design. We believe it is a working
              one, running on Devnet with real users, real trades, and real
              quarterly distributions, and it is the foundation we intend to harden
              into a public, mainnet-grade financial venue for the next generation of
              culture. The market is here. The infrastructure is finally fast enough.
              The remaining problem is execution.
            </P>

            {/* ─── APPENDIX A ────────────────────────────────── */}
            <SectionMarker id="appendix-a" num="A" label="Appendix A — Program IDs" />
            <DataTable
              headers={["Program", "Address (Solana Devnet)"]}
              rows={[
                ["token-factory",         "GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6"],
                ["creator-market-v2",     "5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED"],
                ["vesting",               "97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt"],
                ["dividend-distributor",  "8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU"],
              ]}
            />
            <P>
              All four programs are deployed to Solana Devnet. Mainnet deployment is
              scheduled for Q3 2026 contingent on a third-party audit of{" "}
              <C>creator-market-v2</C> and <C>dividend-distributor</C>.
            </P>

            {/* ─── APPENDIX B ────────────────────────────────── */}
            <SectionMarker id="appendix-b" num="B" label="Appendix B — Key PDA Seeds" />
            <CodeBlock label="PDA derivations referenced throughout the paper">
{`token-factory:
  tf_config            = ["tf_config"]
  mint                 = ["mint", creator_wallet]
  creator_profile      = ["creator_profile", creator_wallet]
  reserve_vault        = ATA(mint, tf_config, Token-2022)

creator-market-v2:
  global_config        = ["global_v2"]
  pool_state           = ["pool_state_v2", mint]
  pool_vault           = ATA(mint, pool_state, Token-2022)
  lp_vault_state       = ["lp_vault_v2", pool_state]
  lp_nft_position      = ["lp_pos_v2", nft_mint]

vesting:
  vesting_config       = ["vesting_config"]
  vesting_account      = ["vesting", creator_wallet, mint]
  vesting_release      = ["vesting_release", vesting_account, round, year_le]
  vesting_vault        = ATA(mint, vesting_account, Token-2022)

dividend-distributor:
  dd_config            = ["dd_config"]
  distributor          = ["dividend_distributor", mint, round, year_le]
  claim_status         = ["claim_status", distributor, claimant]`}
            </CodeBlock>

            {/* ─── APPENDIX C ────────────────────────────────── */}
            <SectionMarker id="appendix-c" num="C" label="Appendix C — Glossary" />
            <div style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 760 }}>
              {[
                ["AMM", "Automated Market Maker. A program that quotes prices algorithmically from on-chain reserves, replacing the traditional orderbook."],
                ["ATA", "Associated Token Account. The canonical SPL token account for a given (owner, mint) pair, derived deterministically."],
                ["CPMM", "Constant-Product Market Maker. The class of AMM that preserves x · y = k across swaps."],
                ["Float", "The portion of total supply available for public trading. For Klout, set by offered_pct (5–50%)."],
                ["IPO", "Initial Public Offering. In Klout, the fixed-price presale phase before AMM trading."],
                ["LP", "Liquidity Provider. An actor who deposits SOL into a creator's pool in exchange for a share of trading fees."],
                ["Merkle proof", "A cryptographic proof of inclusion in a Merkle tree, verifiable by re-hashing along the path to the root."],
                ["PDA", "Program-Derived Address. A deterministic Solana address controlled by a program rather than a private key."],
                ["Reserve vault", "The 5% of supply held by the token-factory PDA, released into the AMM pool at activation to seed token-side liquidity."],
                ["SPL Token-2022", "The current SPL token standard on Solana, supporting extensions like TransferFee and MetadataPointer used by Klout."],
                ["Vesting tranche", "A 5% release of the creator's locked supply, gated by funding a quarterly dividend round."],
              ].map(([term, def]) => (
                <div key={term} style={{
                  display: "grid", gridTemplateColumns: "140px 1fr", gap: 18,
                  paddingBottom: 14, borderBottom: "1px solid rgba(255,255,255,0.05)",
                }}>
                  <div style={{
                    fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--lime)",
                    paddingTop: 2,
                  }}>
                    {term}
                  </div>
                  <div style={{
                    fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink-1)",
                    lineHeight: 1.6,
                  }}>
                    {def}
                  </div>
                </div>
              ))}
            </div>

            {/* ─── Closing bar ───────────────────────────────── */}
            <div style={{
              marginTop: 80, padding: "28px 24px",
              border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12,
              background: "var(--bg-1)", maxWidth: 760,
            }}>
              <div style={{
                fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--lime)",
                textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10,
              }}>
                / End of document
              </div>
              <div style={{
                fontFamily: "var(--font-sans)", fontSize: 14, color: "var(--ink-2)",
                lineHeight: 1.65,
              }}>
                Klout Whitepaper · v1.0 · May 2026 · Authors: Klout Labs.
                Comments and corrections may be submitted on GitHub or via the
                platform's contact page. This document is a technical specification,
                not investment advice; Klout shares are not securities and the
                protocol makes no guarantee of cashflow yields.
              </div>
              <div style={{ display: "flex", gap: 10, marginTop: 22 }}>
                <Link href="/" className="btn btn-primary" style={{ padding: "10px 18px" }}>
                  Back to Klout →
                </Link>
                <Link href="/creators" className="btn btn-ghost" style={{ padding: "10px 18px" }}>
                  Browse Creators
                </Link>
              </div>
            </div>

          </article>
        </div>
      </div>

      {/* ── Footer ──────────────────────────────────────────────── */}
      <footer style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
        <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-8 flex flex-wrap justify-between items-center gap-4">
          <p style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-4)", margin: 0 }}>
            © {new Date().getFullYear()} Klout-Market · Solana Devnet Beta · Whitepaper v1.0
          </p>
          <nav style={{ display: "flex", gap: 20, fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--ink-4)" }}>
            <Link href="/" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Home</Link>
            <Link href="/terms" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Terms</Link>
            <Link href="/privacy" className="hover:text-white transition-colors" style={{ textDecoration: "none", color: "inherit" }}>Privacy</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
