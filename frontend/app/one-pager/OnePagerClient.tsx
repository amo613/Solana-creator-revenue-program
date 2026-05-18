"use client";

import Link from "next/link";

const LIME = "#d2ff3a";
const INK = "#f2f4f7";
const INK_DIM = "#9aa0a8";
const INK_MUTE = "#5e6470";
const BG = "#070708";
const PANEL_BORDER = "rgba(255,255,255,0.08)";
const LIME_SOFT_BORDER = "rgba(210,255,58,0.22)";

function KloutMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
    >
      <path
        d="M16 2 L19.6 12.4 L30.4 12.8 L21.8 19.6 L25 30 L16 23.6 L7 30 L10.2 19.6 L1.6 12.8 L12.4 12.4 Z"
        fill={LIME}
        stroke={LIME}
        strokeLinejoin="round"
        strokeWidth={1.2}
      />
    </svg>
  );
}

function XIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M18.244 2H21.5l-7.49 8.56L23 22h-6.844l-5.36-7.01L4.5 22H1.24l8.02-9.17L1 2h7.02l4.84 6.4L18.244 2Zm-1.2 18h1.86L7.04 4h-1.96l11.964 16Z" />
    </svg>
  );
}

function DownloadIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function Pill({ children, color = LIME }: { children: React.ReactNode; color?: string }) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "5px 12px",
        borderRadius: 999,
        border: `1px solid ${LIME_SOFT_BORDER}`,
        background: "rgba(210,255,58,0.06)",
        color,
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: 10.5,
        letterSpacing: "0.18em",
        textTransform: "uppercase",
        fontWeight: 500,
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 999, background: color }} />
      {children}
    </span>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: 10,
        color: INK_MUTE,
        letterSpacing: "0.22em",
        textTransform: "uppercase",
        display: "flex",
        alignItems: "center",
        gap: 10,
        marginBottom: 14,
      }}
    >
      <span>{children}</span>
      <span style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.07)" }} />
    </div>
  );
}

function StatBlock({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div
      style={{
        flex: 1,
        padding: "16px 18px",
        border: `1px solid ${PANEL_BORDER}`,
        borderRadius: 10,
        background: "rgba(255,255,255,0.015)",
      }}
    >
      <div
        style={{
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 26,
          color: LIME,
          letterSpacing: "-0.02em",
          fontWeight: 500,
          lineHeight: 1,
        }}
      >
        {value}
      </div>
      <div
        style={{
          color: INK_DIM,
          fontSize: 10.5,
          letterSpacing: "0.16em",
          textTransform: "uppercase",
          marginTop: 8,
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        }}
      >
        {label}
      </div>
    </div>
  );
}

function Step({
  num,
  title,
  desc,
}: {
  num: string;
  title: string;
  desc: string;
}) {
  return (
    <div
      style={{
        padding: "14px 16px",
        border: `1px solid ${PANEL_BORDER}`,
        borderRadius: 10,
        background: "rgba(255,255,255,0.02)",
        position: "relative",
      }}
    >
      <div
        style={{
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 10,
          color: LIME,
          letterSpacing: "0.18em",
          marginBottom: 8,
        }}
      >
        {num}
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "-0.01em", marginBottom: 4 }}>
        {title}
      </div>
      <div style={{ fontSize: 11, color: INK_DIM, lineHeight: 1.45 }}>{desc}</div>
    </div>
  );
}

function Founder({
  img,
  name,
  role,
}: {
  img: string;
  name: string;
  role: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
      <div
        style={{
          width: "100%",
          aspectRatio: "1 / 1",
          maxWidth: 130,
          borderRadius: 14,
          overflow: "hidden",
          border: `1px solid ${LIME_SOFT_BORDER}`,
          background: "#0c0e12",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img}
          alt={name}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      </div>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: "-0.01em" }}>{name}</div>
        <div
          style={{
            fontFamily: "'JetBrains Mono', ui-monospace, monospace",
            fontSize: 9.5,
            color: LIME,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            marginTop: 4,
          }}
        >
          {role}
        </div>
      </div>
    </div>
  );
}

export default function OnePagerClient() {
  const handleDownload = () => {
    if (typeof window !== "undefined") {
      window.print();
    }
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: BG,
        color: INK,
        padding: "40px 20px 60px",
        fontFamily: "'Inter', system-ui, -apple-system, sans-serif",
      }}
    >
      {/* ── Action bar (hidden in print) ─────────────────────────────── */}
      <div
        className="no-print"
        style={{
          maxWidth: 820,
          margin: "0 auto 24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <Link
          href="/"
          style={{
            color: INK_DIM,
            fontSize: 12,
            textDecoration: "none",
            fontFamily: "'JetBrains Mono', ui-monospace, monospace",
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          ← Back
        </Link>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a
            href="https://x.com/KLOUT_Market"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 14px",
              borderRadius: 10,
              border: `1px solid ${PANEL_BORDER}`,
              background: "rgba(255,255,255,0.03)",
              color: INK,
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: "0.04em",
              textDecoration: "none",
            }}
          >
            <XIcon size={13} />
            Follow @KLOUT_Market
          </a>
          <button
            onClick={handleDownload}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "9px 16px",
              borderRadius: 10,
              border: "none",
              background: LIME,
              color: "#0a0b0d",
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.04em",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            <DownloadIcon size={13} />
            Download PDF
          </button>
        </div>
      </div>

      {/* ── The one-pager itself (this is what prints) ───────────────── */}
      <article
        className="one-pager-sheet"
        style={{
          maxWidth: 780,
          margin: "0 auto",
          background: "#0a0b0d",
          border: `1px solid ${PANEL_BORDER}`,
          borderRadius: 16,
          padding: "32px 38px 28px",
          position: "relative",
        }}
      >
        {/* Header */}
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 22,
          }}
        >
          <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
            <KloutMark size={24} />
            <span style={{ fontSize: 19, fontWeight: 800, letterSpacing: "-0.01em" }}>Klout</span>
          </div>
          <Pill>Live on Solana Devnet</Pill>
        </header>

        {/* Hero */}
        <section style={{ marginBottom: 24 }}>
          <div
            style={{
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: 10,
              color: INK_MUTE,
              letterSpacing: "0.22em",
              textTransform: "uppercase",
              marginBottom: 12,
            }}
          >
            One-Pager · 2026
          </div>
          <h1
            style={{
              fontSize: 38,
              lineHeight: 1.02,
              letterSpacing: "-0.035em",
              fontWeight: 800,
              margin: 0,
            }}
          >
            The stock market{" "}
            <span
              style={{
                fontFamily: "'Instrument Serif', serif",
                fontStyle: "italic",
                color: LIME,
                fontWeight: 400,
              }}
            >
              for creators.
            </span>
          </h1>
          <p
            style={{
              marginTop: 14,
              maxWidth: 620,
              fontSize: 13,
              lineHeight: 1.55,
              color: INK_DIM,
            }}
          >
            Klout turns creator success into a tradeable financial instrument. Supporters buy
            participation tokens at launch, trade them 24/7 on our own AMM, and earn quarterly
            USDC distributions tied to the creator&apos;s verified revenue.
          </p>
        </section>

        {/* Stat row */}
        <section style={{ display: "flex", gap: 10, marginBottom: 24 }}>
          <StatBlock value="25+" label="Creators onboarded" />
          <StatBlock value="24 / 7" label="On-chain trading" />
          <StatBlock value="Quarterly" label="USDC distributions" />
        </section>

        {/* How it works */}
        <section style={{ marginBottom: 22 }}>
          <Eyebrow>How it works</Eyebrow>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 10,
            }}
          >
            <Step
              num="01"
              title="Register"
              desc="Creator connects socials. Revenue is verified through platform APIs."
            />
            <Step
              num="02"
              title="Launch"
              desc="A fixed-price token launch opens to the community. Creator allocation vests on-chain."
            />
            <Step
              num="03"
              title="Trade"
              desc="Tokens trade 24/7 on our own AMM. Liquidity providers earn a share of every trade."
            />
            <Step
              num="04"
              title="Earn"
              desc="Verified revenue is distributed quarterly in USDC over a 5-year window."
            />
          </div>
        </section>

        {/* Why */}
        <section style={{ marginBottom: 22 }}>
          <Eyebrow>Why Klout</Eyebrow>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div
              style={{
                padding: "14px 16px",
                border: `1px solid ${PANEL_BORDER}`,
                borderRadius: 10,
                background: "rgba(255,255,255,0.02)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, color: LIME }}>
                Real yield, not hype
              </div>
              <div style={{ fontSize: 11.5, color: INK_DIM, lineHeight: 1.5 }}>
                Distributions are tied to verified creator revenue — not speculation. Holders earn
                while creators keep building.
              </div>
            </div>
            <div
              style={{
                padding: "14px 16px",
                border: `1px solid ${PANEL_BORDER}`,
                borderRadius: 10,
                background: "rgba(255,255,255,0.02)",
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6, color: LIME }}>
                Aligned incentives
              </div>
              <div style={{ fontSize: 11.5, color: INK_DIM, lineHeight: 1.5 }}>
                Trading fees split between the platform, the creator, and the liquidity
                providers. Everyone wins when the creator wins.
              </div>
            </div>
          </div>
        </section>

        {/* Founders */}
        <section style={{ marginBottom: 20 }}>
          <Eyebrow>Founders</Eyebrow>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 16,
              justifyItems: "center",
            }}
          >
            <Founder img="/pitch/assets/armin-comic.png" name="Armin" role="Co-Founder · CEO" />
            <Founder img="/pitch/assets/adesoye-comic.jpg" name="Adesoye" role="Co-Founder · CMO" />
            <Founder img="/pitch/assets/taku.jpg" name="Taku" role="Co-Founder · CTO" />
          </div>
        </section>

        {/* Footer */}
        <footer
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 18,
            borderTop: `1px solid ${PANEL_BORDER}`,
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: 10,
              color: INK_MUTE,
              letterSpacing: "0.2em",
              textTransform: "uppercase",
            }}
          >
            Klout · 2026 · klout.online
          </div>
          <a
            href="https://x.com/KLOUT_Market"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 11,
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              color: LIME,
              textDecoration: "none",
              letterSpacing: "0.1em",
            }}
          >
            <XIcon size={11} />
            @KLOUT_Market
          </a>
        </footer>
      </article>

      {/* ── Print + PDF rules ─────────────────────────────────────────
          Goal: the printed/saved-PDF page looks identical to what is on
          screen. Avoid backdrop-filter, blend modes, and complex shadows
          that some PDF renderers drop. */}
      <style jsx global>{`
        @page {
          size: A4 portrait;
          margin: 0;
        }
        @media print {
          html, body {
            background: #070708 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print {
            display: none !important;
          }
          .one-pager-sheet {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 22px 28px !important;
            background: #070708 !important;
            page-break-inside: avoid;
          }
          /* Make sure every panel keeps its colors when saved to PDF */
          .one-pager-sheet * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>
    </div>
  );
}
