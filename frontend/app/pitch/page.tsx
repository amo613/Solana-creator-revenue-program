'use client'

import { useState, useEffect } from 'react'

// ─── Shared slide primitives ─────────────────────────────────────────────────

const TOTAL = 14

const C = {
  cyan:   '#00f2ff',
  purple: '#8B5CF6',
  green:  '#00ff88',
  amber:  '#f59e0b',
  night:  '#0B0E14',
  void:   '#050507',
}

function SlideBase({ idx, children, ambientColor = '#00f2ff' }: {
  idx: number
  children: React.ReactNode
  ambientColor?: string
}) {
  return (
    <div className="pitch-slide-base" style={{
      position: 'relative', width: '100%', aspectRatio: '16/9',
      background: C.night, borderRadius: 12, overflow: 'hidden',
      border: '1px solid rgba(255,255,255,0.05)',
      boxShadow: '0 40px 100px rgba(0,0,0,0.9)',
    }}>
      {/* Dot grid */}
      <div style={{
        position: 'absolute', inset: 0,
        backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.04) 1px, transparent 1px)',
        backgroundSize: '28px 28px', pointerEvents: 'none',
      }} />
      {/* Ambient glow */}
      <div className="pitch-ambient-glow" style={{
        position: 'absolute', top: '50%', left: '50%',
        transform: 'translate(-50%,-50%)',
        width: 600, height: 600, borderRadius: '50%', pointerEvents: 'none',
        background: `radial-gradient(circle, ${ambientColor}08 0%, transparent 65%)`,
      }} />
      {/* Slide number */}
      <div style={{
        position: 'absolute', top: 18, right: 22, zIndex: 10,
        fontFamily: 'var(--font-space), monospace',
        fontSize: 10, letterSpacing: '0.12em',
        color: 'rgba(255,255,255,0.18)',
      }}>
        {String(idx).padStart(2, '0')} / {String(TOTAL).padStart(2, '0')}
      </div>
      {children}
      {/* Progress bar */}
      <div style={{
        position: 'absolute', bottom: 0, left: 0, height: 2,
        width: `${(idx / TOTAL) * 100}%`,
        background: 'linear-gradient(90deg, #00f2ff, #8B5CF6)',
        boxShadow: '0 0 14px rgba(0,242,255,0.6)',
      }} />
    </div>
  )
}

// shared typographic helpers
const Label = ({ children, color = 'rgba(255,255,255,0.28)', style = {} }: {
  children: React.ReactNode, color?: string, style?: React.CSSProperties
}) => (
  <span style={{
    fontFamily: 'var(--font-space), monospace',
    fontSize: 10, letterSpacing: '0.14em', textTransform: 'uppercase' as const,
    color, ...style,
  }}>{children}</span>
)

const Headline = ({ children, size = 40, style = {} }: {
  children: React.ReactNode, size?: number, style?: React.CSSProperties
}) => (
  <h2 style={{
    fontFamily: 'var(--font-epilogue), sans-serif',
    fontWeight: 900, lineHeight: 1.05, letterSpacing: '-0.02em',
    fontSize: size, color: '#fff', margin: 0, ...style,
  }}>{children}</h2>
)

const Glass = ({ children, style = {}, cyan = false }: {
  children: React.ReactNode, style?: React.CSSProperties, cyan?: boolean
}) => (
  <div style={{
    background: 'rgba(255,255,255,0.03)',
    border: `1px solid ${cyan ? 'rgba(0,242,255,0.15)' : 'rgba(255,255,255,0.07)'}`,
    borderRadius: 12, backdropFilter: 'blur(12px)', ...style,
  }}>{children}</div>
)

// ─── Print-safe logo (SVG img gradient text breaks in PDF) ────────────────────

function KloutLogo({ size = 28 }: { size?: number }) {
  const starH = size
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: Math.round(size * 0.28) }}>
      <svg width={starH} height={starH} viewBox="15 4 110 104" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={`gStarPrint${size}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7C3AED" />
            <stop offset="50%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#00E5FF" />
          </linearGradient>
        </defs>
        <polygon
          points="70,8 82,43 119,44 90,67 101,102 70,81 39,102 50,67 21,44 58,43"
          fill={`url(#gStarPrint${size})`}
        />
      </svg>
      <span style={{
        fontFamily: 'var(--font-epilogue), system-ui, sans-serif',
        fontWeight: 900,
        fontSize: Math.round(size * 0.78),
        color: '#fff',
        letterSpacing: '-0.02em',
        lineHeight: 1,
      }}>Klout</span>
    </div>
  )
}

// ─── Slide 01 — Cover ─────────────────────────────────────────────────────────

const AVATARS = [
  { color1: '#7c3aed', color2: '#00f2ff', letter: 'M', sparkPoints: '0,20 12,16 24,18 36,8 48,10 60,4' },
  { color1: '#00f2ff', color2: '#00ff88', letter: 'N', sparkPoints: '0,18 12,14 24,16 36,10 48,6  60,2' },
  { color1: '#d946ef', color2: '#8B5CF6', letter: 'P', sparkPoints: '0,22 12,20 24,18 36,14 48,16 60,8' },
  { color1: '#f59e0b', color2: '#ef4444', letter: 'D', sparkPoints: '0,24 12,22 24,20 36,18 48,12 60,6' },
  { color1: '#00ff88', color2: '#22d3ee', letter: 'S', sparkPoints: '0,16 12,18 24,12 36,8  48,10 60,3' },
  { color1: '#8B5CF6', color2: '#d946ef', letter: 'K', sparkPoints: '0,20 12,18 24,22 36,16 48,8  60,4' },
]

function Slide01() {
  return (
    <SlideBase idx={1} ambientColor={C.purple}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', padding: '40px 52px', gap: 40 }}>
        {/* Left: headline */}
        <div style={{ flex: 1 }}>
          <div style={{ marginBottom: 20 }}>
            <KloutLogo size={28} />
          </div>
          <Headline size={clamp(28, 4.2, 52)} style={{ lineHeight: 1.08 }}>
            The Creator Economy<br />
            Has a Stock Market<br />
            <span style={{ color: C.cyan }}>Now.</span>
          </Headline>
          <p style={{
            fontFamily: 'var(--font-space), sans-serif',
            fontSize: 12, color: 'rgba(255,255,255,0.42)', lineHeight: 1.6,
            marginTop: 18, maxWidth: 380, margin: '18px 0 0',
          }}>
            Creators tokenize their revenue.<br />
            Supporters participate in their financial success.<br />
            <span style={{ color: C.cyan }}>On-chain. Non-custodial. Solana.</span>
          </p>
          <div style={{ marginTop: 28, display: 'flex', gap: 16 }}>
            <div style={{ padding: '6px 14px', background: `${C.cyan}15`, border: `1px solid ${C.cyan}30`, borderRadius: 20 }}>
              <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: C.cyan, letterSpacing: '0.1em' }}>PITCH DECK 2026</span>
            </div>
          </div>
        </div>

        {/* Right: avatar grid with sparklines */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {AVATARS.map((av, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'center' }}>
              <div style={{
                width: 52, height: 52, borderRadius: '50%',
                background: `linear-gradient(135deg, ${av.color1}, ${av.color2})`,
                border: `2px solid ${av.color1}60`,
                boxShadow: `0 0 16px ${av.color1}30`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <span style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 18, color: '#fff' }}>{av.letter}</span>
              </div>
              <svg viewBox="0 0 60 26" width="80" height="20" xmlns="http://www.w3.org/2000/svg" style={{ overflow: 'visible' }}>
                <defs>
                  <linearGradient id={`sg${i}`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor={av.color1} stopOpacity="0.3" />
                    <stop offset="100%" stopColor={av.color2} stopOpacity="0.9" />
                  </linearGradient>
                </defs>
                <polyline points={av.sparkPoints} fill="none" stroke={`url(#sg${i})`}
                  strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          ))}
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 02 — Problem ───────────────────────────────────────────────────────

function Slide02() {
  const problems = [
    {
      icon: 'payments', color: C.amber, title: 'Creators capture 0% of enterprise value',
      sub: 'YouTube, Spotify, TikTok take 30–55% of revenue.\nThe creator IS the product — but owns none of the upside.',
    },
    {
      icon: 'group', color: C.purple, title: 'Early supporters build careers, get nothing',
      sub: 'The fan there from 1K subscribers helped make the 10M creator —\nwith zero financial return.',
    },
    {
      icon: 'trending_down', color: '#ef4444', title: 'No financial instrument for creator economy',
      sub: '$500B industry. Zero public markets.\nNo way to raise capital without selling to an agency.',
    },
  ]
  return (
    <SlideBase idx={2} ambientColor={C.amber}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 16 }}>
        <div>
          <Label>The Problem</Label>
          <Headline size={38} style={{ marginTop: 6 }}>
            Creators build empires.<br />
            <span style={{ color: C.amber }}>Everyone else profits.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10, justifyContent: 'center' }}>
          {problems.map((p, i) => (
            <Glass key={i} style={{ padding: '14px 18px', display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <div style={{
                width: 36, height: 36, borderRadius: 10, flexShrink: 0,
                background: `${p.color}15`, border: `1px solid ${p.color}30`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: p.color }}>{p.icon}</span>
              </div>
              <div>
                <div style={{ fontFamily: 'var(--font-space)', fontWeight: 600, fontSize: 13, color: '#fff', marginBottom: 3 }}>{p.title}</div>
                <div style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>{p.sub}</div>
              </div>
            </Glass>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          {[
            ['200M+', 'Professional creators'],
            ['$500B', 'Creator economy by 2027'],
            ['0', 'Financial instruments for this market'],
          ].map(([num, label], i) => (
            <Glass key={i} style={{ padding: '10px 14px' }}>
              <div style={{
                fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 22,
                color: [C.cyan, C.purple, C.green][i], lineHeight: 1,
              }}>{num}</div>
              <Label style={{ marginTop: 3, display: 'block' }}>{label}</Label>
            </Glass>
          ))}
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 03 — Solution ──────────────────────────────────────────────────────

function Slide03() {
  const steps = [
    { icon: 'brush', color: C.purple, title: 'Register & Verify', sub: 'Connect socials, verify revenue via platform APIs' },
    { icon: 'rocket_launch', color: C.cyan, title: 'Token Launch', sub: 'Community buys participation tokens at fixed price' },
    { icon: 'savings', color: C.green, title: 'Revenue Distributions', sub: 'Quarterly USDC on-chain · Merkle-verified' },
  ]
  return (
    <SlideBase idx={3} ambientColor={C.cyan}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 16 }}>
        <div>
          <Label>The Solution</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            Klout turns creator success into a<br />
            <span style={{ color: C.cyan }}>tradeable financial instrument.</span>
          </Headline>
        </div>
        {/* 3-step flow */}
        <div style={{ display: 'flex', gap: 0, alignItems: 'stretch' }}>
          {steps.map((s, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', flex: 1 }}>
              <div style={{
                flex: 1, padding: '14px 16px',
                background: `${s.color}08`, border: `1px solid ${s.color}20`, borderRadius: 12,
                display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8,
              }}>
                <div style={{
                  width: 40, height: 40, borderRadius: '50%',
                  background: `${s.color}15`, border: `2px solid ${s.color}40`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: `0 0 20px ${s.color}20`,
                }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 20, color: s.color }}>{s.icon}</span>
                </div>
                <div style={{ fontFamily: 'var(--font-space)', fontWeight: 700, fontSize: 11, color: '#fff' }}>{s.title}</div>
                <div style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>{s.sub}</div>
              </div>
              {i < 2 && (
                <div style={{ width: 24, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 18, color: 'rgba(255,255,255,0.2)' }}>arrow_forward</span>
                </div>
              )}
            </div>
          ))}
        </div>
        {/* For creators vs participants */}
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {[
            { label: 'For Creators', color: C.purple, icon: 'person', items: ['Raise capital without losing creative control', 'Tokenize future revenue rights — not equity', 'Retained shares on-chain vested (protocol-locked)', 'Quarterly USDC distributions · defined 5-year term'] },
            { label: 'For Participants', color: C.cyan, icon: 'trending_up', items: ['Participate financially in creators you believe in', 'Trade tokens on AMM 24/7, non-custodial', 'Earn USDC every quarter · Merkle-verified on-chain', 'Milestone voting · community accountability governance'] },
          ].map((col, i) => (
            <Glass key={i} style={{ padding: '14px 16px', borderColor: `${col.color}15` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 16, color: col.color }}>{col.icon}</span>
                <Label color={col.color}>{col.label}</Label>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {col.items.map((item, j) => (
                  <div key={j} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <span style={{ color: col.color, fontSize: 12, lineHeight: 1.6 }}>›</span>
                    <span style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>{item}</span>
                  </div>
                ))}
              </div>
            </Glass>
          ))}
        </div>
        {/* Key differentiator + Why Solana */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <div style={{ padding: '10px 16px', borderLeft: `2px solid ${C.cyan}`, background: `${C.cyan}05`, borderRadius: '0 8px 8px 0' }}>
            <p style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.5)', margin: 0 }}>
              <span style={{ color: C.cyan, fontWeight: 600 }}>Not a donation. Not NFTs. Not a fan token.</span>
              {'  '}Actual revenue participation rights — on-chain, verifiable, tradeable. 5-year term. On-chain vesting.
            </p>
          </div>
          <div style={{ padding: '8px 14px', background: 'rgba(0,242,255,0.04)', border: '1px solid rgba(0,242,255,0.12)', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap' }}>
            <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: C.cyan, letterSpacing: '0.1em', textTransform: 'uppercase' as const, flexShrink: 0 }}>Only on Solana →</span>
            {([
              ['bolt', 'SPL Token-2022 TransferFee — revenue routing built into the token'],
              ['speed', '400ms finality · $0.00001 per tx'],
              ['account_tree', 'Merkle proof verification fully on-chain'],
              ['lock', 'Non-custodial · no intermediaries'],
            ] as [string, string][]).map(([icon, text], i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 12, color: `${C.cyan}90` }}>{icon}</span>
                <span style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>{text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 04 — How It Works ──────────────────────────────────────────────────

function Slide04() {
  const nodes = [
    { num: '①', icon: 'app_registration', color: C.purple, title: 'Creator Registers', sub: 'Connects YouTube/Socials. Verified monthly income.' },
    { num: '②', icon: 'calculate', color: '#22d3ee', title: 'Valuation', sub: 'Algorithm: Revenue × Audience × Growth.' },
    { num: '③', icon: 'rocket_launch', color: C.cyan, title: 'Token Launch', sub: 'Fixed-Price Sale (5–50%). Retained shares cliff-vested on-chain.' },
    { num: '④', icon: 'candlestick_chart', color: C.green, title: 'Live Trading', sub: 'Own V2 AMM on Solana. 24/7 tradeable. 1% fee. Milestone governance.' },
    { num: '⑤', icon: 'savings', color: '#10b981', title: 'Distributions', sub: 'Quarterly USDC · Merkle-verified · 5-year window · On-chain.' },
  ]
  return (
    <SlideBase idx={4} ambientColor={C.purple}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '40px 52px', gap: 20 }}>
        <div>
          <Label>Mechanics</Label>
          <Headline size={38} style={{ marginTop: 6 }}>
            Five steps. Fully automated.<br />
            <span style={{ color: C.purple }}>End-to-end on-chain.</span>
          </Headline>
        </div>
        {/* Timeline */}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', position: 'relative' }}>
          {/* Connecting line */}
          <div style={{ position: 'absolute', top: '50%', left: '10%', right: '10%', height: 1, background: 'rgba(255,255,255,0.08)', transform: 'translateY(-50%)' }} />
          <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', gap: 8, position: 'relative' }}>
            {nodes.map((n, i) => (
              <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 52, height: 52, borderRadius: '50%', flexShrink: 0,
                  background: `${n.color}15`, border: `2px solid ${n.color}50`,
                  boxShadow: `0 0 24px ${n.color}25`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  position: 'relative', zIndex: 1,
                }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 22, color: n.color }}>{n.icon}</span>
                </div>
                <Glass style={{ padding: '10px 10px', textAlign: 'center', width: '100%' }}>
                  <div style={{ fontFamily: 'var(--font-space)', fontWeight: 700, fontSize: 11, color: n.color, marginBottom: 4 }}>{n.title}</div>
                  <div style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>{n.sub}</div>
                </Glass>
              </div>
            ))}
          </div>
        </div>
        <div style={{ padding: '8px 14px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 8 }}>
          <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.06em' }}>
            1B tokens per creator · 5-Year Revenue Participation · On-chain Vesting · BVI entity · SPL Token-2022 · Non-custodial · Helius-indexed
          </span>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 05 — Product ───────────────────────────────────────────────────────

function MockTradingWindow() {
  return (
    <div style={{ width: '100%', height: '100%', background: '#0B0E14', borderRadius: 8, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 12, color: '#fff' }}>@MrBeast</span>
        <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: C.green }}>+4.2%</span>
      </div>
      <div style={{ flex: 1, background: 'rgba(0,242,255,0.05)', borderRadius: 4, position: 'relative', overflow: 'hidden' }}>
        <svg viewBox="0 0 120 50" width="100%" height="100%" preserveAspectRatio="none">
          <defs>
            <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#00f2ff" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#00f2ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M0,40 L20,36 L40,30 L55,32 L70,24 L85,18 L100,12 L120,8 L120,50 L0,50 Z" fill="url(#cg)" />
          <polyline points="0,40 20,36 40,30 55,32 70,24 85,18 100,12 120,8" fill="none" stroke="#00f2ff" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {['Buy', 'Sell'].map((label, i) => (
          <div key={i} style={{
            flex: 1, padding: '4px 0', textAlign: 'center', borderRadius: 4,
            background: i === 0 ? `${C.green}20` : `rgba(239,68,68,0.15)`,
            border: `1px solid ${i === 0 ? C.green : '#ef4444'}30`,
          }}>
            <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: i === 0 ? C.green : '#ef4444' }}>{label}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function MockIPOWindow() {
  return (
    <div style={{ width: '100%', height: '100%', background: '#0B0E14', borderRadius: 8, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontFamily: 'var(--font-space)', fontWeight: 700, fontSize: 10, color: C.purple }}>TOKEN LAUNCH</span>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 14, color: '#fff' }}>@Ninja</span>
        <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: C.amber }}>6d 4h left</span>
      </div>
      <div style={{ background: 'rgba(255,255,255,0.05)', borderRadius: 4, height: 8, overflow: 'hidden' }}>
        <div style={{ width: '73%', height: '100%', background: `linear-gradient(90deg, ${C.purple}, ${C.cyan})`, borderRadius: 4 }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.4)' }}>73% sold</span>
        <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: C.cyan }}>0.0015 SOL</span>
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 3, overflow: 'hidden' }}>
        {['A4x...', 'B7y...', 'C2z...'].map((w, i) => (
          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 6px', background: 'rgba(255,255,255,0.02)', borderRadius: 4 }}>
            <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.35)' }}>{w}</span>
            <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: C.green }}>+{(10 + i * 7) * 1000}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function MockLeaderboardWindow() {
  return (
    <div style={{ width: '100%', height: '100%', background: '#0B0E14', borderRadius: 8, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.08)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontFamily: 'var(--font-space)', fontWeight: 700, fontSize: 10, color: C.amber }}>LIVE FEED</span>
      {[
        { action: '🐋 Bought', creator: '@MrBeast', amount: '12.4 SOL', color: C.green },
        { action: '📢 Posted', creator: '@Pokimane', amount: 'New update', color: C.cyan },
        { action: '🚀 Launch', creator: '@NewCreator', amount: 'IPO live', color: C.purple },
        { action: '💰 Dist.', creator: '@Ninja', amount: '$2,400 USDC', color: C.green },
      ].map((item, i) => (
        <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 6px', background: 'rgba(255,255,255,0.025)', borderRadius: 4 }}>
          <span style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.5)' }}>{item.action} {item.creator}</span>
          <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: item.color }}>{item.amount}</span>
        </div>
      ))}
    </div>
  )
}

function Slide05() {
  const screens = [
    { title: 'Live AMM Trading', component: <MockTradingWindow />, rotate: '-8deg', translate: '-4px' },
    { title: 'Token Launch Hub', component: <MockIPOWindow />, rotate: '0deg', translate: '-20px' },
    { title: 'Real-time Market Intelligence', component: <MockLeaderboardWindow />, rotate: '8deg', translate: '-4px' },
  ]
  return (
    <SlideBase idx={5} ambientColor={C.cyan}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '34px 52px', gap: 16 }}>
        <div style={{ textAlign: 'center' }}>
          <Headline size={40} style={{ marginBottom: 4 }}>
            Built. Live. <span style={{ color: C.cyan }}>Beautiful.</span>
          </Headline>
          <p style={{ fontFamily: 'sans-serif', fontSize: 12, color: 'rgba(255,255,255,0.4)', margin: 0 }}>Production-grade. Running on Solana Devnet today.</p>
        </div>
        {/* Screenshot mockups */}
        <div style={{ flex: 1, display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'center', perspective: 1200 }}>
          {screens.map((s, i) => (
            <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
              <div style={{
                width: '100%', height: 200,
                transform: `rotateY(${s.rotate}) translateY(${s.translate})`,
                boxShadow: `0 20px 60px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.06)`,
                borderRadius: 10, overflow: 'hidden',
                transition: 'transform 0.3s ease',
              }}>
                {s.component}
              </div>
              <Label style={{ fontSize: 9, textAlign: 'center' }}>{s.title}</Label>
            </div>
          ))}
        </div>
        {/* Bottom stats */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          {[
            ['V2 AMM', 'Live on Solana', C.cyan],
            ['4 Platforms', 'YouTube · Twitch · TikTok · Instagram', C.purple],
            ['Real-time', 'Webhook-indexed via Helius', C.green],
          ].map(([title, sub, color], i) => (
            <Glass key={i} style={{ padding: '8px 12px', borderColor: `${color}15` }}>
              <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 16, color: color as string }}>{title}</div>
              <Label style={{ marginTop: 2, display: 'block', lineHeight: 1.4 }}>{sub}</Label>
            </Glass>
          ))}
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 06 — Market Size ───────────────────────────────────────────────────

function Slide06() {
  return (
    <SlideBase idx={6} ambientColor={C.purple}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '38px 52px', gap: 14 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 2 }}>
            <Label>Market Opportunity</Label>
            <span style={{ padding: '2px 8px', background: `${C.purple}18`, border: `1px solid ${C.purple}35`, borderRadius: 4, fontFamily: 'var(--font-space)', fontSize: 8, color: C.purple, letterSpacing: '0.1em', textTransform: 'uppercase' as const }}>RWA / Tokenisation × DeFi</span>
          </div>
          <Headline size={36} style={{ marginTop: 4 }}>
            The category doesn&apos;t exist yet.<br />
            <span style={{ color: C.purple }}>We&apos;re building it.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24, alignItems: 'center' }}>
          {/* Concentric circles */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <div style={{ position: 'relative', width: 210, height: 210, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {/* Outer ring */}
              <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: '2px solid rgba(139,92,246,0.35)' }} />
              {/* Mid ring */}
              <div style={{ position: 'absolute', inset: 28, borderRadius: '50%', border: '2px solid rgba(0,242,255,0.4)', background: 'rgba(0,242,255,0.03)' }} />
              {/* Inner */}
              <div style={{
                position: 'absolute', inset: 64, borderRadius: '50%',
                border: '2px solid rgba(0,255,136,0.55)', background: 'rgba(0,255,136,0.08)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <span style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 14, color: C.green }}>$2B</span>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {[
                { dot: C.purple, label: 'TAM', value: '$500B', desc: 'Global Creator Economy' },
                { dot: C.cyan, label: 'SAM', value: '$85B', desc: 'Top-tier + DeFi community' },
                { dot: C.green, label: 'SOM', value: '$2B', desc: 'Year 1–2 on Solana' },
              ].map((r, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 9, height: 9, borderRadius: '50%', border: `2px solid ${r.dot}`, flexShrink: 0 }} />
                  <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>
                    {r.label}&nbsp;<span style={{ color: r.dot, fontWeight: 600 }}>{r.value}</span>&nbsp;— {r.desc}
                  </span>
                </div>
              ))}
            </div>
          </div>
          {/* Charts */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Glass style={{ padding: '12px 14px' }}>
              <Label style={{ marginBottom: 6, display: 'block' }}>Creator Economy Revenue (Global)</Label>
              <svg viewBox="0 0 240 52" width="100%" height="52" xmlns="http://www.w3.org/2000/svg">
                <defs><linearGradient id="cgm" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.35"/><stop offset="100%" stopColor="#8B5CF6" stopOpacity="0"/></linearGradient></defs>
                <line x1="0" y1="13" x2="240" y2="13" stroke="rgba(255,255,255,0.05)" strokeWidth="1"/>
                <line x1="0" y1="26" x2="240" y2="26" stroke="rgba(255,255,255,0.05)" strokeWidth="1"/>
                <line x1="0" y1="39" x2="240" y2="39" stroke="rgba(255,255,255,0.05)" strokeWidth="1"/>
                <path d="M0,46 L40,42 L80,38 L110,32 L150,22 L190,12 L220,6 L240,2 L240,52 L0,52 Z" fill="url(#cgm)"/>
                <polyline points="0,46 40,42 80,38 110,32 150,22 190,12 220,6 240,2" fill="none" stroke="#8B5CF6" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <text x="195" y="10" fill="#8B5CF6" fontFamily="var(--font-space)" fontSize="8" fontWeight="600">$500B</text>
              </svg>
            </Glass>
            <Glass style={{ padding: '12px 14px' }}>
              <Label style={{ marginBottom: 6, display: 'block' }}>On-chain Consumer Wallets</Label>
              <svg viewBox="0 0 240 52" width="100%" height="52" xmlns="http://www.w3.org/2000/svg">
                <defs><linearGradient id="owm" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#00f2ff" stopOpacity="0.3"/><stop offset="100%" stopColor="#00f2ff" stopOpacity="0"/></linearGradient></defs>
                <line x1="0" y1="13" x2="240" y2="13" stroke="rgba(255,255,255,0.05)" strokeWidth="1"/>
                <line x1="0" y1="26" x2="240" y2="26" stroke="rgba(255,255,255,0.05)" strokeWidth="1"/>
                <path d="M0,48 L50,46 L100,42 L140,34 L180,20 L220,8 L240,4 L240,52 L0,52 Z" fill="url(#owm)"/>
                <polyline points="0,48 50,46 100,42 140,34 180,20 220,8 240,4" fill="none" stroke="#00f2ff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <text x="198" y="10" fill="#00f2ff" fontFamily="var(--font-space)" fontSize="8" fontWeight="600">100M+</text>
              </svg>
            </Glass>
            <div style={{ padding: '8px 12px', borderLeft: `2px solid ${C.cyan}`, background: `${C.cyan}05` }}>
              <p style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.5)', margin: 0, lineHeight: 1.5 }}>
                <span style={{ color: C.cyan, fontWeight: 600 }}>Creator Revenue Rights = Real World Assets — tokenized on-chain.</span><br />
                RWA/Tokenisation × DeFi intersection: $0 today. Klout owns it.
              </p>
            </div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          {[['200M+', 'Professional creators', C.purple], ['50M', 'Crypto-native creator fans', C.cyan], ['$156B', 'Creator economy revenue/year', C.green]].map(([n, l, c], i) => (
            <Glass key={i} style={{ padding: '8px 12px' }}>
              <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 20, color: c as string }}>{n}</div>
              <Label style={{ marginTop: 2, display: 'block' }}>{l}</Label>
            </Glass>
          ))}
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 07 — Business Model ────────────────────────────────────────────────

function Slide07() {
  return (
    <SlideBase idx={7} ambientColor={C.green}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Business Model</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            Revenue streams that scale<br />
            <span style={{ color: C.green }}>automatically with volume.</span>
          </Headline>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          {[
            { icon: 'bolt', color: C.cyan, title: 'TRADING FEES', pct: '1%', sub: 'on every buy & sell', desc: '50% Platform · 50% Creator\nVolume-driven. Scales with activity.' },
            { icon: 'sync_alt', color: C.purple, title: 'TRANSFER FEE', pct: '1%', sub: 'on every token transfer', desc: 'Built into SPL Token-2022.\nCollected automatically — zero friction.' },
            { icon: 'star', color: C.amber, title: 'PREMIUM (ROADMAP)', pct: 'SaaS', sub: 'recurring creator revenue', desc: 'Analytics · API access\nBundle mgmt · Priority listing' },
          ].map((card, i) => (
            <div key={i} style={{ padding: '16px', background: `${card.color}06`, border: `1px solid ${card.color}20`, borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 18, color: card.color }}>{card.icon}</span>
                <Label color={card.color} style={{ fontSize: 9 }}>{card.title}</Label>
              </div>
              <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 28, color: '#fff', lineHeight: 1 }}>{card.pct}</div>
              <div style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: `${card.color}80` }}>{card.sub}</div>
              <div style={{ height: 1, background: `linear-gradient(90deg, transparent, ${card.color}30, transparent)` }} />
              <div style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>{card.desc}</div>
            </div>
          ))}
        </div>
        <Glass style={{ padding: '12px 16px', flex: 1 }}>
          <Label style={{ marginBottom: 8, display: 'block' }}>Unit Economics — Monthly Platform Revenue (@ $150 SOL)</Label>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {['', 'Conservative', 'Base Case', 'Aggressive'].map((h, i) => (
                  <th key={i} style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.25)', padding: '4px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', textAlign: i === 0 ? 'left' : 'center', letterSpacing: '0.08em', textTransform: 'uppercase' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                ['Active Creators', '50', '200', '1,000'],
                ['Avg Daily Volume', '0.5 SOL', '2 SOL', '10 SOL'],
                ['Monthly Platform Fee', '~$750', '~$12,000', '~$300,000'],
                ['Annual Revenue', '~$9K', '~$144K', '~$3.6M'],
              ].map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j} style={{
                      fontFamily: j === 0 ? 'sans-serif' : 'var(--font-space)',
                      fontSize: 11, padding: '5px 10px',
                      color: j === 0 ? 'rgba(255,255,255,0.4)' : j === 2 ? C.cyan : 'rgba(255,255,255,0.65)',
                      fontWeight: j === 2 ? 600 : 400,
                      textAlign: j === 0 ? 'left' : 'center',
                      borderBottom: '1px solid rgba(255,255,255,0.04)',
                    }}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Glass>
      </div>
    </SlideBase>
  )
}

// ─── Slide 08 — Traction ──────────────────────────────────────────────────────

function Slide08() {
  const checks = [
    ['check_circle', C.green, 'V2 Custom AMM — deployed on Solana Devnet'],
    ['check_circle', C.green, 'Token Launch flow — end-to-end functional'],
    ['check_circle', C.green, 'Quarterly distributions — Merkle-Tree verified'],
    ['check_circle', C.green, 'YouTube / Twitch OAuth — revenue verification pipeline'],
    ['check_circle', C.green, 'Real-time Whale Watch — WebSocket + Helius indexed'],
    ['check_circle', C.green, 'Creator categories, Bundles, Index baskets — Live'],
    ['check_circle', C.green, 'Leaderboard, Comments, Badges, Live Feed — Live'],
    ['check_circle', C.green, 'Milestones: holder voting on creator accountability goals — Live'],
    ['check_circle', C.green, 'Price alerts, Watchlist, Dividend calendar — Live'],
    ['pending', C.amber, 'BVI legal entity — in progress'],
    ['pending', C.amber, 'Mainnet deployment — ready to ship'],
  ]
  const milestones = [
    { date: 'Q4 2025', label: 'Done', color: C.green, icon: 'check', sub: 'Core protocol · Onboarding · V1 AMM' },
    { date: 'Q1 2026', label: 'Done', color: C.green, icon: 'check', sub: 'V2 AMM · Bundles · Leaderboard · Categories' },
    { date: 'Q2 2026', label: 'NOW', color: C.cyan, icon: 'location_on', sub: 'BVI entity · Mainnet prep · Seed round' },
    { date: 'Q3 2026', label: 'Next', color: C.purple, icon: 'rocket_launch', sub: '50 creators · Mainnet · Series A path' },
  ]
  return (
    <SlideBase idx={8} ambientColor={C.green}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Traction & Proof of Work</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            Not just a whitepaper.<br />
            <span style={{ color: C.green }}>Built. Tested. Live.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <Label style={{ marginBottom: 6, display: 'block' }}>Platform Capabilities — Live on Devnet</Label>
            {checks.map(([icon, color, text], i) => (
              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <span className="material-symbols-outlined" style={{ fontSize: 13, color: color as string, flexShrink: 0, marginTop: 1 }}>{icon}</span>
                <span style={{ fontFamily: 'sans-serif', fontSize: 11, color: i < 9 ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.35)', lineHeight: 1.4 }}>{text}</span>
              </div>
            ))}
          </div>
          <div>
            <Label style={{ marginBottom: 12, display: 'block' }}>Development Timeline</Label>
            <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', gap: 0 }}>
              <div style={{ position: 'absolute', left: 15, top: 8, bottom: 8, width: 1, background: 'rgba(255,255,255,0.07)' }} />
              {milestones.map((m, i) => (
                <div key={i} style={{ display: 'flex', gap: 14, alignItems: 'flex-start', paddingBottom: 16 }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: '50%', flexShrink: 0, zIndex: 1,
                    background: i < 2 ? m.color : `${m.color}15`,
                    border: i < 2 ? 'none' : `2px solid ${m.color}60`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: `0 0 16px ${m.color}30`,
                  }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 14, color: i < 2 ? '#000' : m.color }}>{m.icon}</span>
                  </div>
                  <div>
                    <div style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: m.color, fontWeight: 700, letterSpacing: '0.08em' }}>{m.date} — {m.label}</div>
                    <div style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>{m.sub}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 09 — Tech Moat ─────────────────────────────────────────────────────

function Slide09() {
  const cards = [
    { icon: 'settings_suggest', color: C.cyan, title: 'OWN V2 AMM — NOT A FORK', body: 'Custom Constant-Product Market Maker built for creator token economics. No Raydium dependency. No migration step. Price precision: ×10M lamport scaling.' },
    { icon: 'token', color: C.purple, title: 'SPL TOKEN-2022 STANDARD', body: 'Revenue auto-routing built into the token. TransferFee Extension: 1% on every transfer — no extra TX. MetadataPointer: on-chain creator identity.' },
    { icon: 'lock', color: C.amber, title: 'ON-CHAIN VESTING SYSTEM', body: 'Creator retained shares (50–95%) locked via VestingAccount PDA. Protocol-enforced cliff vesting — no post-IPO dump possible. Solana runtime guards: zero human intervention. Investors structurally protected by code, not promises.' },
    { icon: 'verified_user', color: C.green, title: 'BILATERAL PROTECTION LAYER', body: 'Investors: Merkle-verified distributions (can\'t be skipped), admin-verified revenue, holder Milestone voting rights, 90-day claim window. Creators: retained majority, BVI legal structure, defined 5-year participation window.' },
  ]
  return (
    <SlideBase idx={9} ambientColor={C.cyan}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Security & Technology Moat</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            Security-first. Engineered to protect<br />
            <span style={{ color: C.cyan }}>every stakeholder.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gridTemplateRows: '1fr 1fr', gap: 12 }}>
          {cards.map((c, i) => (
            <Glass key={i} style={{ padding: '16px', border: `1px solid ${c.color}15` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 20, color: c.color }}>{c.icon}</span>
                <Label color={c.color} style={{ fontSize: 9 }}>{c.title}</Label>
              </div>
              <p style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.5)', lineHeight: 1.55, margin: 0 }}>{c.body}</p>
            </Glass>
          ))}
        </div>
        <div style={{ padding: '8px 14px', background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 8, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <Label>Stack</Label>
          {['Solana', 'Anchor 0.30.1', 'SPL Token-2022', 'Fastify', 'Prisma', 'Next.js 14', 'Helius', 'Redis', 'PostgreSQL'].map((t, i) => (
            <span key={i} style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.35)' }}>{t}{i < 8 ? ' ·' : ''}</span>
          ))}
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 10 — Competition ───────────────────────────────────────────────────

function Slide10() {
  const matrixRows = [
    ['Revenue share',   '❌', '❌', '❌', '✅'],
    ['On-chain',        '✅', '✅', '❌', '✅'],
    ['Tradeable',       '✅', '✅', '❌', '✅'],
    ['Own AMM',         '❌', '❌', '❌', '✅'],
    ['Quarterly yield', '❌', '❌', '❌', '✅'],
    ['Vesting lock',    '❌', '❌', '❌', '✅'],
    ['5-year term',     '❌', '❌', '❌', '✅'],
    ['Milestones',      '❌', '❌', '❌', '✅'],
    ['Verified revenue','❌', '❌', '❌', '✅'],
  ]
  return (
    <SlideBase idx={10} ambientColor={C.cyan}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Competitive Landscape</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            The quadrant no one occupies.<br />
            <span style={{ color: C.cyan }}>Until now.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
          {/* Quadrant */}
          <div style={{ position: 'relative', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10, overflow: 'hidden' }}>
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.1)' }} />
            <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.1)' }} />
            {/* Axis labels */}
            <div style={{ position: 'absolute', top: 6, left: '50%', transform: 'translateX(-50%)', fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.25)' }}>ON-CHAIN</div>
            <div style={{ position: 'absolute', bottom: 6, left: '50%', transform: 'translateX(-50%)', fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.25)' }}>OFF-CHAIN</div>
            <div style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%) rotate(-90deg)', fontFamily: 'var(--font-space)', fontSize: 8, color: 'rgba(255,255,255,0.2)' }}>FAN</div>
            <div style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%) rotate(90deg)', fontFamily: 'var(--font-space)', fontSize: 8, color: 'rgba(255,255,255,0.2)' }}>REVENUE</div>
            {/* Competitors */}
            <div style={{ position: 'absolute', top: '14%', left: '8%' }}>
              {['Rally (dead)', 'Friend.tech'].map((n, i) => (
                <div key={i} style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.3)', padding: '2px 6px', background: 'rgba(255,255,255,0.04)', borderRadius: 4, marginBottom: 4 }}>{n}</div>
              ))}
            </div>
            <div style={{ position: 'absolute', bottom: '14%', left: '8%' }}>
              {['Patreon', 'YT Memberships'].map((n, i) => (
                <div key={i} style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.3)', padding: '2px 6px', background: 'rgba(255,255,255,0.04)', borderRadius: 4, marginBottom: 4 }}>{n}</div>
              ))}
            </div>
            <div style={{ position: 'absolute', bottom: '14%', right: '8%' }}>
              <div style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.3)', padding: '2px 6px', background: 'rgba(255,255,255,0.04)', borderRadius: 4 }}>Private Equity</div>
            </div>
            {/* KLOUT — top right, highlighted */}
            <div style={{ position: 'absolute', top: '10%', right: '8%', padding: '8px 12px', background: `${C.cyan}12`, border: `1.5px solid ${C.cyan}50`, borderRadius: 8, boxShadow: `0 0 24px ${C.cyan}20` }}>
              <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 14, color: C.cyan }}>KLOUT</div>
              <div style={{ fontFamily: 'var(--font-space)', fontSize: 8, color: `${C.cyan}80` }}>only one here →</div>
            </div>
          </div>
          {/* Matrix table */}
          <div>
            <Label style={{ marginBottom: 10, display: 'block' }}>Feature Comparison</Label>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  {['', 'Rally', 'Friend', 'Patreon', 'Klout'].map((h, i) => (
                    <th key={i} style={{
                      fontFamily: 'var(--font-space)', fontSize: 9, color: i === 4 ? C.cyan : 'rgba(255,255,255,0.3)',
                      padding: '4px 6px', borderBottom: '1px solid rgba(255,255,255,0.06)',
                      textAlign: i === 0 ? 'left' : 'center',
                      background: i === 4 ? `${C.cyan}06` : 'transparent',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} style={{
                        padding: '4px 6px', textAlign: j === 0 ? 'left' : 'center',
                        fontFamily: j === 0 ? 'var(--font-space)' : 'inherit',
                        fontSize: j === 0 ? 10 : 13,
                        color: j === 0 ? 'rgba(255,255,255,0.5)' : j === 4 && cell === '✅' ? C.green : 'rgba(255,255,255,0.5)',
                        fontWeight: j === 4 && cell === '✅' ? 600 : 400,
                        background: j === 4 ? `${C.cyan}04` : 'transparent',
                        borderBottom: '1px solid rgba(255,255,255,0.04)',
                      }}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: 12, padding: '8px 12px', borderLeft: `2px solid ${C.cyan}`, background: `${C.cyan}04` }}>
              <p style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.45)', margin: 0, lineHeight: 1.5 }}>
                Rally & BitClout died because fan tokens had no fundamental value.<br />
                <span style={{ color: C.cyan, fontWeight: 600 }}>Klout tokens have real yield: verified quarterly revenue. That&apos;s the moat.</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 11 — Team ──────────────────────────────────────────────────────────

function Slide11() {
  return (
    <SlideBase idx={13} ambientColor={C.purple}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 52px', gap: 24 }}>
        <div style={{ textAlign: 'center' }}>
          <Label>The Team</Label>
          <Headline size={40} style={{ marginTop: 6 }}>The people building this.</Headline>
        </div>
        {/* Founder */}
        <div style={{ textAlign: 'center', maxWidth: 340 }}>
          <div style={{
            width: 88, height: 88, borderRadius: '50%', margin: '0 auto 14px',
            background: `${C.cyan}10`, border: `2px solid ${C.cyan}40`,
            boxShadow: `0 0 32px ${C.cyan}20`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <span className="material-symbols-outlined" style={{ fontSize: 36, color: `${C.cyan}70` }}>person</span>
          </div>
          <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 22, color: '#fff', marginBottom: 4 }}>[Founder Name]</div>
          <div style={{ fontFamily: 'var(--font-space)', fontSize: 11, color: C.cyan, letterSpacing: '0.08em', marginBottom: 12 }}>Founder & CEO</div>
          <div style={{ fontFamily: 'sans-serif', fontSize: 12, color: 'rgba(255,255,255,0.5)', lineHeight: 1.6 }}>
            [X] years in Blockchain / DeFi / Creator Economy<br />
            Previously: [Company / Achievement]<br />
            Built: [Relevant project or milestone]
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 14 }}>
            {['Twitter', 'LinkedIn', 'GitHub'].map(s => (
              <div key={s} style={{ padding: '4px 10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 20 }}>
                <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>{s}</span>
              </div>
            ))}
          </div>
        </div>
        {/* Advisors row */}
        <div style={{ width: '100%' }}>
          <Label style={{ textAlign: 'center', display: 'block', marginBottom: 12 }}>Advisors & Support</Label>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
            {[
              { name: '[Advisor Name]', role: '[Role / Company]', color: C.purple },
              { name: '[Advisor Name]', role: '[Role / Company]', color: C.green },
              { name: 'Hiring', role: 'Senior Solana Dev', color: C.cyan, dashed: true },
            ].map((a, i) => (
              <div key={i} style={{
                padding: '12px 16px', width: 160, textAlign: 'center',
                background: a.dashed ? `${C.cyan}03` : 'rgba(255,255,255,0.03)',
                border: `${a.dashed ? '1.5px dashed' : '1px solid'} ${a.color}${a.dashed ? '30' : '20'}`,
                borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
              }}>
                <div style={{ width: 36, height: 36, borderRadius: '50%', background: `${a.color}12`, border: `1px solid ${a.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 16, color: `${a.color}80` }}>{a.dashed ? 'person_add' : 'person'}</span>
                </div>
                <div style={{ fontFamily: 'var(--font-space)', fontWeight: 600, fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>{a.name}</div>
                <div style={{ fontFamily: 'sans-serif', fontSize: 10, color: 'rgba(255,255,255,0.3)' }}>{a.role}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 12 — Why Now ───────────────────────────────────────────────────────

function Slide12() {
  const arrows = [
    {
      icon: 'trending_up', color: C.amber, title: 'CREATOR ECONOMY INFLECTION',
      big: '$500B+', bigSub: 'Total creator economy value 2025',
      body: (
        <span>
          YouTube alone paid <b style={{ color: '#fcd34d' }}>$70B+</b> to creators in 2025.
          Add TikTok, Instagram, Twitch, Kick, Rumble, Spotify — the combined payout ecosystem is massive and accelerating.
          Klout supports <i>all</i> platforms — we treat them all as verified revenue sources.
        </span>
      ),
    },
    {
      icon: 'link', color: C.cyan, title: 'ON-CHAIN IS CONSUMER-READY',
      big: '12M+', bigSub: 'Phantom + Solflare wallets combined',
      body: (
        <span>
          Phantom: <b style={{ color: '#00f2ff' }}>10M+</b> users · Solflare: <b style={{ color: '#00f2ff' }}>2M+</b> users.
          Solana: 400ms finality · $0.00001 fees · mobile-native. Non-crypto users actively onboarded in 2025.
        </span>
      ),
    },
    {
      icon: 'verified', color: C.green, title: 'REVENUE IS NOW VERIFIABLE',
      big: 'API', bigSub: 'YouTube · Twitch · TikTok · Instagram',
      body: 'Platform APIs deliver real subscriber + revenue data. Not self-reported — API-verified. Klout plugs into all major platforms. The yield is real and auditable.',
    },
  ]
  return (
    <SlideBase idx={11} ambientColor={C.amber}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Timing</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            Three forces converging.<br />
            <span style={{ color: C.amber }}>Right now.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          {arrows.map((a, i) => (
            <div key={i} style={{ padding: '18px', background: `${a.color}06`, border: `1px solid ${a.color}20`, borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 22, color: a.color }}>{a.icon}</span>
                <Label color={a.color} style={{ fontSize: 9 }}>{a.title}</Label>
              </div>
              <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 30, color: a.color, lineHeight: 1 }}>{a.big}</div>
              <div style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: `${a.color}80` }}>{a.bigSub}</div>
              <div style={{ height: 1, background: `linear-gradient(90deg, transparent, ${a.color}25, transparent)` }} />
              <p style={{ fontFamily: 'sans-serif', fontSize: 11, color: 'rgba(255,255,255,0.5)', lineHeight: 1.55, margin: 0 }}>{a.body}</p>
            </div>
          ))}
        </div>
        <div style={{ padding: '14px 20px', background: `${C.amber}06`, border: `1.5px solid ${C.amber}25`, borderRadius: 12, textAlign: 'center' }}>
          <p style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 14, color: C.amber, margin: 0, letterSpacing: '0.02em' }}>
            Creator Economy &nbsp;×&nbsp; On-chain Finance &nbsp;×&nbsp; Verifiable Revenue &nbsp;=&nbsp; <span style={{ color: '#fff' }}>THE MOMENT</span>
          </p>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 13 — Roadmap ───────────────────────────────────────────────────────

function Slide13() {
  const phases = [
    {
      date: 'Q1/Q2 2026', label: 'DONE', color: C.green, icon: 'check_circle',
      title: 'Foundation',
      items: [
        { done: true, text: 'V2 AMM live' },
        { done: true, text: 'Creator onboarding pipeline' },
        { done: true, text: 'Quarterly distributions' },
        { done: true, text: 'Real-time infrastructure' },
        { done: true, text: 'Bundles · Leaderboard · Categories' },
        { done: false, text: 'BVI entity · Mainnet prep', current: true },
      ],
    },
    {
      date: 'Q3 2026', label: 'GROWTH', color: C.cyan, icon: 'rocket_launch',
      title: 'Launch',
      items: [
        { text: 'Mainnet launch' },
        { text: 'First 50 verified creators' },
        { text: 'Referral system' },
        { text: 'Copy trading' },
        { text: 'Mobile PWA' },
        { text: 'Creator Embed Widgets' },
      ],
    },
    {
      date: 'Q4 2026', label: 'SCALE', color: C.purple, icon: 'auto_graph',
      title: 'Expand',
      items: [
        { text: 'Institutional API access' },
        { text: 'Premium analytics tier' },
        { text: 'Creator Seasons' },
        { text: 'Portfolio share cards' },
        { text: '500 creators target' },
      ],
    },
    {
      date: '2027', label: 'ECOSYSTEM', color: 'rgba(255,255,255,0.3)', icon: 'public',
      title: 'Dominate',
      items: [
        { text: 'Creator Index Funds' },
        { text: 'TikTok + Instagram verify' },
        { text: 'IPO Underwriting partners' },
        { text: 'Multi-chain bridge' },
        { text: '$1B platform volume' },
      ],
    },
  ]
  return (
    <SlideBase idx={12} ambientColor={C.purple}>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>Roadmap</Label>
          <Headline size={36} style={{ marginTop: 6 }}>
            We know exactly<br />
            <span style={{ color: C.purple }}>where we&apos;re going.</span>
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
          {phases.map((p, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ padding: '5px 10px', background: `${p.color}15`, border: `1px solid ${p.color}30`, borderRadius: 6, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span className="material-symbols-outlined" style={{ fontSize: 12, color: p.color }}>{p.icon}</span>
                <span style={{ fontFamily: 'var(--font-space)', fontSize: 9, fontWeight: 700, color: p.color, letterSpacing: '0.08em' }}>{p.date} — {p.label}</span>
              </div>
              <div style={{ fontFamily: 'var(--font-space)', fontWeight: 600, fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>{p.title}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {p.items.map((item, j) => (
                  <div key={j} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <span style={{ color: (item as {done?:boolean;current?:boolean;text:string}).done ? p.color : (item as {done?:boolean;current?:boolean;text:string}).current ? C.amber : 'rgba(255,255,255,0.2)', fontSize: 11, lineHeight: 1.5, flexShrink: 0 }}>
                      {(item as {done?:boolean}).done ? '✓' : (item as {current?:boolean}).current ? '→' : '▷'}
                    </span>
                    <span style={{ fontFamily: 'sans-serif', fontSize: 10.5, color: (item as {done?:boolean}).done ? 'rgba(255,255,255,0.6)' : (item as {current?:boolean}).current ? `${C.amber}90` : 'rgba(255,255,255,0.4)', lineHeight: 1.5 }}>{item.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        {/* Phase progress bar */}
        <div style={{ display: 'flex', gap: 3 }}>
          <div style={{ flex: 1, height: 4, background: C.green, borderRadius: 2, boxShadow: `0 0 8px ${C.green}60` }} />
          <div style={{ flex: 1, height: 4, background: `${C.cyan}90`, borderRadius: 2 }} />
          <div style={{ flex: 1, height: 4, background: `${C.purple}60`, borderRadius: 2 }} />
          <div style={{ flex: 1, height: 4, background: 'rgba(255,255,255,0.08)', borderRadius: 2 }} />
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide 14 — The Ask ───────────────────────────────────────────────────────

function Slide14() {
  return (
    <SlideBase idx={14} ambientColor={C.cyan}>
      {/* Extra cyan progress bar glow for finale */}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', padding: '36px 52px', gap: 14 }}>
        <div>
          <Label>The Ask</Label>
          <Headline size={40} style={{ marginTop: 6 }}>
            Raising&nbsp;
            <span style={{ color: C.cyan, textShadow: `0 0 30px ${C.cyan}60` }}>$750K</span>
            &nbsp;Seed Round
          </Headline>
        </div>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, alignItems: 'start' }}>
          {/* Round details */}
          <Glass style={{ padding: '18px', border: `1px solid ${C.cyan}15` }}>
            <Label color={`${C.cyan}80`} style={{ marginBottom: 14, display: 'block' }}>Round Details</Label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <Label>Raise Target</Label>
                <div style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 26, color: C.cyan, lineHeight: 1, marginTop: 2 }}>$750K</div>
              </div>
              <div style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />
              {[
                ['Type', 'SAFE Note'],
                ['Pre-Money Val.', '$3.5M'],
                ['Post-Money Val.', '$4.25M'],
                ['Dilution', '~17.6%'],
                ['Min. Check', '$25K'],
                ['Runway', '18 months'],
              ].map(([k, v], i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Label>{k}</Label>
                  <span style={{
                    fontFamily: 'var(--font-space)', fontSize: 11,
                    color: i === 1 || i === 2 ? C.cyan : 'rgba(255,255,255,0.65)',
                    fontWeight: i === 1 || i === 2 ? 600 : 400,
                  }}>{v}</span>
                </div>
              ))}
            </div>
          </Glass>
          {/* Use of funds */}
          <Glass style={{ padding: '18px' }}>
            <Label style={{ marginBottom: 10, display: 'block' }}>Use of Funds — $750K</Label>
            {/* CSS pie via conic-gradient — 38/25/22/15 */}
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
              <div style={{
                width: 80, height: 80, borderRadius: '50%',
                background: `conic-gradient(${C.cyan} 0% 38%, ${C.purple} 38% 63%, ${C.amber} 63% 85%, rgba(255,255,255,0.18) 85% 100%)`,
                boxShadow: `0 0 24px ${C.cyan}20`,
              }} />
            </div>
            {[
              [C.cyan,                   '38%  $285K', 'Engineering'],
              [C.purple,                 '25%  $188K', 'Creator Acquisition'],
              [C.amber,                  '22%  $165K', 'Legal & Compliance'],
              ['rgba(255,255,255,0.22)', '15%  $112K', 'Infra & Buffer'],
            ].map(([color, pct, label], i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
                <div style={{ width: 9, height: 9, borderRadius: 2, background: color as string, flexShrink: 0 }} />
                <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.55)' }}>
                  <b style={{ color: 'rgba(255,255,255,0.8)', fontFamily: 'var(--font-epilogue)' }}>{pct}</b>
                  {'  '}{label}
                </span>
              </div>
            ))}
            <div style={{ marginTop: 10, padding: '8px 10px', background: `${C.cyan}06`, border: `1px solid ${C.cyan}12`, borderRadius: 8 }}>
              <div style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.35)', lineHeight: 1.5 }}>
                Product already built. Capital deploys to<br />legal compliance + team growth + creator acquisition.
              </div>
            </div>
          </Glass>
          {/* Milestones */}
          <Glass style={{ padding: '18px', border: `1px solid ${C.green}15` }}>
            <Label color={`${C.green}80`} style={{ marginBottom: 14, display: 'block' }}>18-Month Milestones</Label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {[
                ['check_circle', C.green,                  'BVI entity + legal opinion live'],
                ['rocket_launch', C.green,                 'Mainnet deployment'],
                ['group_add', C.green,                     'First 50 verified creators onboarded'],
                ['show_chart', C.green,                    '$1M+ trading volume'],
                ['verified_user', C.cyan,                  'Geo-compliance + creator agreements'],
                ['auto_graph', C.purple,                   'Series A ready — $10M+ path'],
                ['flag', 'rgba(139,92,246,0.45)',           'Target: 500 creators · $50M volume'],
              ].map(([icon, color, text], i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                  <span className="material-symbols-outlined" style={{ fontSize: 13, color: color as string, flexShrink: 0, marginTop: 1 }}>{icon}</span>
                  <span style={{ fontFamily: 'sans-serif', fontSize: 10.5, color: i < 5 ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.38)', lineHeight: 1.45 }}>{text}</span>
                </div>
              ))}
            </div>
          </Glass>
        </div>
        {/* Vision statement */}
        <div style={{ padding: '14px 24px', background: 'linear-gradient(90deg, rgba(0,242,255,0.05), rgba(139,92,246,0.05))', border: `1px solid ${C.cyan}15`, borderRadius: 12, textAlign: 'center' }}>
          <p style={{ fontFamily: 'var(--font-epilogue)', fontWeight: 900, fontSize: 14, color: 'rgba(255,255,255,0.75)', margin: 0, lineHeight: 1.5 }}>
            &quot;We are building the <span style={{ color: C.cyan }}>Bloomberg Terminal</span> for the creator economy.<br />
            Every creator. Every fan. Every dollar —&nbsp;<span style={{ color: C.green }}>on-chain.</span>&quot;
          </p>
        </div>
        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KloutLogo size={22} />
            <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.2)' }}>— Creator Participation Economy</span>
          </div>
          <span style={{ fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.2)' }}>
            [founder@klout.market] · klout.market
          </span>
        </div>
      </div>
    </SlideBase>
  )
}

// ─── Slide registry ───────────────────────────────────────────────────────────

const SLIDES = [
  Slide01, Slide02, Slide03, Slide04, Slide05,
  Slide06, Slide07, Slide08, Slide09, Slide10,
  Slide12, Slide13, Slide11, Slide14,
]

const SLIDE_LABELS = [
  'Cover', 'Problem', 'Solution', 'How It Works', 'Product',
  'Market Size', 'Business Model', 'Traction', 'Tech Moat', 'Competition',
  'Why Now', 'Roadmap', 'Team', 'The Ask',
]

// Utility: responsive font size (approximated for inline styles)
function clamp(minPx: number, vw: number, maxPx: number): number {
  // Return the vw-based value clamped. Since we can't use CSS clamp() in inline styles trivially,
  // we use the mid value. This will look fine at 1200px viewport width.
  const mid = Math.round(vw * 12)
  return Math.min(Math.max(mid, minPx), maxPx)
}

// ─── Main export ─────────────────────────────────────────────────────────────

export default function PitchDeck() {
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ') {
        e.preventDefault()
        setCurrent(c => Math.min(c + 1, TOTAL - 1))
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault()
        setCurrent(c => Math.max(c - 1, 0))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const SlideComponent = SLIDES[current]

  return (
    <>
    <style dangerouslySetInnerHTML={{ __html: `
      #pitch-print-overlay { display: none; }
      @media print {
        @page { size: 297mm 167mm; margin: 0; }
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        #pitch-interactive { display: none !important; }
        #pitch-print-overlay { display: block !important; background: #050507; }
        .pitch-slide-page {
          page-break-after: always;
          break-after: page;
          width: 100% !important;
          height: 167mm !important;
          overflow: hidden !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .pitch-slide-page:last-child {
          page-break-after: avoid;
          break-after: avoid;
        }
        .pitch-slide-base {
          width: 100% !important;
          height: 100% !important;
          aspect-ratio: unset !important;
          border-radius: 0 !important;
        }
        .pitch-ambient-glow { display: none !important; }
      }
    `}} />
    <div id="pitch-print-overlay">
      {SLIDES.map((SlideComp, i) => (
        <div key={i} className="pitch-slide-page">
          <SlideComp />
        </div>
      ))}
    </div>
    <main id="pitch-interactive" style={{
      background: C.void, minHeight: '100vh',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      padding: '20px 24px', gap: 16, userSelect: 'none',
    }}>
      {/* Slide */}
      <div style={{ width: '100%', maxWidth: 1200 }}>
        <SlideComponent />
      </div>

      {/* Navigation bar */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 16,
        padding: '10px 20px', background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.07)', borderRadius: 40,
      }}>
        {/* Prev */}
        <button
          onClick={() => setCurrent(c => Math.max(c - 1, 0))}
          disabled={current === 0}
          style={{
            background: 'none', border: 'none', cursor: current === 0 ? 'default' : 'pointer',
            color: current === 0 ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.6)',
            display: 'flex', alignItems: 'center', padding: 0,
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>arrow_back_ios</span>
        </button>

        {/* Dot indicators */}
        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
          {SLIDES.map((_, i) => (
            <button
              key={i}
              title={SLIDE_LABELS[i]}
              onClick={() => setCurrent(i)}
              style={{
                width: i === current ? 20 : 6,
                height: 6,
                borderRadius: 3,
                background: i === current ? C.cyan : 'rgba(255,255,255,0.15)',
                border: 'none', cursor: 'pointer', padding: 0,
                transition: 'all 0.25s ease',
                boxShadow: i === current ? `0 0 8px ${C.cyan}80` : 'none',
              }}
            />
          ))}
        </div>

        {/* Next */}
        <button
          onClick={() => setCurrent(c => Math.min(c + 1, TOTAL - 1))}
          disabled={current === TOTAL - 1}
          style={{
            background: 'none', border: 'none', cursor: current === TOTAL - 1 ? 'default' : 'pointer',
            color: current === TOTAL - 1 ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,0.6)',
            display: 'flex', alignItems: 'center', padding: 0,
          }}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 20 }}>arrow_forward_ios</span>
        </button>

        {/* Slide label */}
        <div style={{ minWidth: 100, fontFamily: 'var(--font-space)', fontSize: 10, color: 'rgba(255,255,255,0.3)', letterSpacing: '0.08em' }}>
          {String(current + 1).padStart(2, '0')}&nbsp;·&nbsp;{SLIDE_LABELS[current]}
        </div>
        {/* Divider */}
        <div style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.1)', flexShrink: 0 }} />
        {/* Download as PDF */}
        <button
          onClick={() => window.print()}
          title="Download as PDF (14 slides)"
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'rgba(255,255,255,0.28)', display: 'flex', alignItems: 'center',
            padding: '2px 2px', borderRadius: 6, transition: 'color 0.2s',
            lineHeight: 1,
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.75)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.28)')}
        >
          <span className="material-symbols-outlined" style={{ fontSize: 17 }}>picture_as_pdf</span>
        </button>
      </div>

      {/* Keyboard hint */}
      <p style={{ fontFamily: 'var(--font-space)', fontSize: 9, color: 'rgba(255,255,255,0.15)', letterSpacing: '0.1em', textTransform: 'uppercase', margin: 0 }}>
        ← → Arrow keys to navigate
      </p>
    </main>
    </>
  )
}
