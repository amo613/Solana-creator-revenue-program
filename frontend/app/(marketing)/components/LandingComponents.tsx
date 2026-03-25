"use client";

import { useEffect, useRef, useState } from "react";

// ─── AnimateIn ────────────────────────────────────────────────────────────────
interface AnimateInProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  direction?: "up" | "left" | "right" | "none";
}

export function AnimateIn({
  children,
  className = "",
  delay = 0,
  direction = "up",
}: AnimateInProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (delay > 0) {
            timer = setTimeout(() => setVisible(true), delay);
          } else {
            setVisible(true);
          }
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [delay]);

  const getTransform = () => {
    if (visible) return "none";
    if (direction === "up") return "translateY(28px)";
    if (direction === "left") return "translateX(-28px)";
    if (direction === "right") return "translateX(28px)";
    return "none";
  };

  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: getTransform(),
        transition:
          "opacity 0.65s cubic-bezier(0.22,1,0.36,1), transform 0.65s cubic-bezier(0.22,1,0.36,1)",
        willChange: visible ? "auto" : "opacity, transform",
      }}
    >
      {children}
    </div>
  );
}

// ─── CounterStat ──────────────────────────────────────────────────────────────
interface CounterStatProps {
  value: number;
  prefix?: string;
  suffix?: string;
  label: string;
  sublabel?: string;
  duration?: number;
}

export function CounterStat({
  value,
  prefix = "",
  suffix = "",
  label,
  sublabel,
  duration = 1800,
}: CounterStatProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [display, setDisplay] = useState(0);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !started) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [started]);

  useEffect(() => {
    if (!started) return;
    const startTime = performance.now();
    let rafId: number;
    const tick = (now: number) => {
      const t = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(eased * value);
      if (t < 1) rafId = requestAnimationFrame(tick);
      else setDisplay(value);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [started, value, duration]);

  return (
    <div ref={ref} className="text-center">
      <p
        className="text-3xl sm:text-4xl font-black tabular-nums"
        style={{
          background: "linear-gradient(90deg, #00f2ff 0%, #8B5CF6 100%)",
          WebkitBackgroundClip: "text",
          WebkitTextFillColor: "transparent",
          backgroundClip: "text",
        }}
      >
        {prefix}
        {Math.floor(display).toLocaleString()}
        {suffix}
      </p>
      <p className="text-xs uppercase tracking-[0.2em] text-white/45 font-mono mt-2">
        {label}
      </p>
      {sublabel && (
        <p className="text-[10px] text-white/25 font-mono mt-0.5">{sublabel}</p>
      )}
    </div>
  );
}

// ─── HeroPreviewCard ──────────────────────────────────────────────────────────
const ACTIVITY_FEED = [
  { icon: "▲", color: "#00ff88", text: "bought 15,000 shares", time: "2m" },
  { icon: "💎", color: "#fbbf24", text: "claimed $312 USDC reward", time: "7m" },
  { icon: "🚀", color: "#c084fc", text: "IPO launched · 20% float", time: "18m" },
];

export function HeroPreviewCard() {
  return (
    <div
      className="glass-panel rounded-3xl p-5 border border-white/[0.08] relative overflow-hidden"
      style={{
        boxShadow:
          "0 0 80px rgba(0,242,255,0.06), 0 0 40px rgba(139,92,246,0.04), 0 0 0 1px rgba(255,255,255,0.05)",
      }}
    >
      <div className="absolute -top-20 -right-16 w-48 h-48 rounded-full bg-neon-cyan/5 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-16 -left-12 w-40 h-40 rounded-full bg-neon-purple/5 blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span
            className="w-2 h-2 rounded-full bg-neon-cyan block flex-shrink-0"
            style={{
              boxShadow: "0 0 8px #00f2ff",
              animation: "dot-pulse 2s ease-in-out infinite",
            }}
          />
          <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-white/40">
            Live Market
          </span>
        </div>
        <span className="text-[10px] font-mono text-neon-cyan/55">
          3 active IPOs
        </span>
      </div>

      {/* Sparkline chart */}
      <div className="rounded-xl bg-white/[0.025] border border-white/[0.05] p-3 mb-4">
        <p className="text-[9px] font-mono uppercase tracking-[0.16em] text-white/22 mb-2">
          Platform Index · 7d
        </p>
        <svg
          width="100%"
          height="52"
          viewBox="0 0 300 52"
          fill="none"
          preserveAspectRatio="none"
          className="block"
        >
          <defs>
            <linearGradient
              id="spkLine"
              x1="0"
              y1="0"
              x2="300"
              y2="0"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#8B5CF6" />
              <stop offset="55%" stopColor="#00f2ff" />
              <stop offset="100%" stopColor="#00f2ff" />
            </linearGradient>
            <linearGradient
              id="spkFill"
              x1="0"
              y1="0"
              x2="0"
              y2="52"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#00f2ff" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#00f2ff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0,46 C12,44 22,40 36,34 S52,38 64,28 S80,32 94,20 S110,24 122,14 S140,18 152,10 S168,4 182,3 S198,9 210,4 S226,1 240,2 S256,6 268,3 S284,4 300,1 L300,52 L0,52 Z"
            fill="url(#spkFill)"
          />
          <path
            className="landing-sparkline"
            d="M0,46 C12,44 22,40 36,34 S52,38 64,28 S80,32 94,20 S110,24 122,14 S140,18 152,10 S168,4 182,3 S198,9 210,4 S226,1 240,2 S256,6 268,3 S284,4 300,1"
            stroke="url(#spkLine)"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
        <div className="flex items-center justify-between mt-1.5">
          <span className="text-[9px] text-white/20 font-mono">All creators</span>
          <span className="text-[11px] font-bold text-neon-cyan">+34.2% ↑</span>
        </div>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 gap-2 mb-4">
        {[
          { label: "Top Gain", value: "+124%", color: "#00ff88" },
          { label: "Holders", value: "847", color: "#00f2ff" },
          { label: "Q1 Paid", value: "$8.4K", color: "#fbbf24" },
        ].map((s) => (
          <div
            key={s.label}
            className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-2.5 text-center"
          >
            <p className="text-[9px] text-white/28 font-mono uppercase tracking-[0.1em]">
              {s.label}
            </p>
            <p className="text-sm font-bold mt-1" style={{ color: s.color }}>
              {s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Recent activity */}
      <div className="space-y-2">
        <p className="text-[9px] font-mono uppercase tracking-[0.14em] text-white/20">
          Recent
        </p>
        {ACTIVITY_FEED.map((item, i) => (
          <div key={i} className="flex items-center gap-2 text-[11px]">
            <span style={{ color: item.color }} className="flex-shrink-0 text-xs">
              {item.icon}
            </span>
            <span className="text-white/48 flex-1 truncate">{item.text}</span>
            <span className="text-white/20 font-mono flex-shrink-0">{item.time}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── LandingActivityBar ───────────────────────────────────────────────────────
const TICKER_ITEMS = [
  { badge: "BUY", cls: "badge-neon-buy", icon: "▲", text: "@crypnova bought 12,500 shares · 0.24 SOL" },
  { badge: "USDC", cls: "badge-neon-dividend", icon: "💎", text: "@zentrader claimed $214 reward" },
  { badge: "IPO", cls: "badge-neon-ipo", icon: "🚀", text: "@streamKing IPO launched · 20% float" },
  { badge: "BUY", cls: "badge-neon-buy", icon: "▲", text: "@hodlr99 bought 3,200 shares · 0.06 SOL" },
  { badge: "SELL", cls: "badge-neon-sell", icon: "▼", text: "@daxvault sold 8,000 shares · 0.15 SOL" },
  { badge: "NEW", cls: "badge-neon-new", icon: "✨", text: "@pixel_alpha joined the platform" },
  { badge: "USDC", cls: "badge-neon-dividend", icon: "💎", text: "@finfluencer claimed $88 reward" },
  { badge: "BUY", cls: "badge-neon-buy", icon: "▲", text: "@moonshot bought 25,000 shares · 0.48 SOL" },
];

export function LandingActivityBar() {
  const doubled = [...TICKER_ITEMS, ...TICKER_ITEMS];
  return (
    <div
      className="relative overflow-hidden py-3"
      style={{
        background: "rgba(0,0,0,0.25)",
        borderTop: "1px solid rgba(255,255,255,0.04)",
        borderBottom: "1px solid rgba(255,255,255,0.04)",
        maskImage: "linear-gradient(to right, transparent, black 5%, black 95%, transparent)",
        WebkitMaskImage:
          "linear-gradient(to right, transparent, black 5%, black 95%, transparent)",
      }}
    >
      <div
        className="flex items-center whitespace-nowrap"
        style={{ animation: "ticker-scroll 55s linear infinite", willChange: "transform" }}
      >
        {doubled.map((item, i) => (
          <span key={i} className="inline-flex items-center gap-2 px-4">
            <span className="w-px h-3 bg-white/8 flex-shrink-0" />
            <span className={`activity-ticker-badge ${item.cls}`}>
              {item.icon} {item.badge}
            </span>
            <span className="text-[11px] text-white/48">{item.text}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
