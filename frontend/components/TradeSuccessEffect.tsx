"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// ─── Types ─────────────────────────────────────────────────────────────────
export type TradeEffectType = "buy" | "sell" | "dividend" | "vesting";

interface Toast {
    id: number;
    type: TradeEffectType;
    message: string;
    txSig?: string;
}

// ─── Toast item ─────────────────────────────────────────────────────────────
function ToastEl({ toast, onDone }: { toast: Toast; onDone: () => void }) {
    useEffect(() => {
        const t = setTimeout(onDone, 4000);
        return () => clearTimeout(t);
    }, [onDone]);

    const cfg = {
        buy: { bg: "rgba(74,222,128,0.12)", border: "rgba(74,222,128,0.35)", text: "#4ade80", icon: "✅" },
        sell: { bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.35)", text: "#f87171", icon: "✅" },
        dividend: { bg: "rgba(250,204,21,0.12)", border: "rgba(250,204,21,0.35)", text: "#fbbf24", icon: "🎉" },
        vesting: { bg: "rgba(167,139,250,0.12)", border: "rgba(167,139,250,0.35)", text: "#a78bfa", icon: "🔓" },
    }[toast.type];

    return (
        <div style={{
            background: cfg.bg,
            border: `1px solid ${cfg.border}`,
            borderRadius: 12,
            padding: "12px 18px",
            maxWidth: 340,
            color: cfg.text,
            fontWeight: 600,
            fontSize: 14,
            lineHeight: 1.5,
            marginBottom: 8,
            animation: "tradeToastIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both",
            backdropFilter: "blur(16px)",
            boxShadow: `0 4px 24px ${cfg.border}`,
        }}>
            {cfg.icon} {toast.message}
            {toast.txSig && (
                <a
                    href={`https://solscan.io/tx/${toast.txSig}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ display: "block", marginTop: 4, fontSize: 11, opacity: 0.7, color: "inherit" }}
                >
                    View on Solscan ↗
                </a>
            )}
        </div>
    );
}

// ─── Particle canvas ─────────────────────────────────────────────────────────
function ParticleCanvas({ type, onDone }: { type: TradeEffectType; onDone: () => void }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;

        const colors = {
            buy: ["#4ade80", "#22c55e", "#86efac", "#bbf7d0", "#ffffff"],
            sell: ["#f87171", "#fbbf24", "#fd8f3c", "#ffffff", "#fecdd3"],
            dividend: ["#fbbf24", "#f59e0b", "#fcd34d", "#fde68a", "#fffbeb", "#ffffff"],
            vesting: ["#a78bfa", "#8b5cf6", "#c4b5fd", "#ddd6fe", "#ede9fe", "#ffffff"],
        }[type];

        type Particle = {
            x: number; y: number; vx: number; vy: number;
            r: number; color: string; alpha: number; shape: "circle" | "rect";
        };

        const COUNT = type === "dividend" ? 140 : 60;
        const originX = canvas.width / 2;
        const originY = type === "dividend" ? -10 : canvas.height * 0.6;

        const particles: Particle[] = Array.from({ length: COUNT }, () => {
            const angle = Math.random() * Math.PI * 2;
            const speed = type === "dividend" ? 3 + Math.random() * 8 : 4 + Math.random() * 10;
            return {
                x: originX + (Math.random() - 0.5) * 100,
                y: originY,
                vx: Math.cos(angle) * speed,
                vy: type === "dividend" ? speed * (0.5 + Math.random()) : Math.sin(angle) * speed - 4,
                r: 3 + Math.random() * 5,
                color: colors[Math.floor(Math.random() * colors.length)],
                alpha: 1,
                shape: Math.random() > 0.5 ? "rect" : "circle",
            };
        });

        let raf = 0;
        let finished = false;

        const draw = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            let anyVisible = false;
            for (const p of particles) {
                p.x += p.vx;
                p.y += p.vy;
                p.vy += 0.25;
                p.vx *= 0.98;
                p.alpha -= 0.012;
                if (p.alpha <= 0) continue;
                anyVisible = true;
                ctx.globalAlpha = p.alpha;
                ctx.fillStyle = p.color;
                if (p.shape === "circle") {
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.alpha * 8);
                    ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
                    ctx.restore();
                }
                ctx.globalAlpha = 1;
            }
            if (!anyVisible && !finished) { finished = true; onDone(); return; }
            raf = requestAnimationFrame(draw);
        };

        raf = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(raf);
    }, [type, onDone]);

    return (
        <canvas
            ref={canvasRef}
            style={{ position: "fixed", inset: 0, zIndex: 9999, pointerEvents: "none" }}
        />
    );
}

// ─── Hook ────────────────────────────────────────────────────────────────────
// Returns `trigger` and `portal` (a React element).
// Use as: {portal} in JSX — NOT <Portal /> — to avoid remount on every state change.
export function useTradeEffect() {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [particle, setParticle] = useState<{ id: number; type: TradeEffectType } | null>(null);
    const nextId = useRef(1);

    const trigger = useCallback((type: TradeEffectType, message: string, txSig?: string) => {
        const id = nextId.current++;
        setToasts((prev) => [...prev, { id, type, message, txSig }]);
        // Particles only for dividend/vesting — buy/sell use toast only
        if (type === "dividend" || type === "vesting") {
            setParticle({ id, type });
        }
    }, []);

    const removeToast = useCallback((id: number) => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
    }, []);

    const clearParticle = useCallback(() => setParticle(null), []);

    // Build the portal as a stable React element — consumers render {portal}, NOT <Portal />
    // This way React reconciles normally without unmounting/remounting on each state change.
    const portal = typeof window === "undefined" ? null : createPortal(
        <>
            <style>{`
        @keyframes tradeToastIn {
          from { opacity: 0; transform: translateX(40px) scale(0.9); }
          to   { opacity: 1; transform: translateX(0) scale(1); }
        }
      `}</style>

            {/* Toast stack – bottom right */}
            {toasts.length > 0 && (
                <div style={{
                    position: "fixed", bottom: 24, right: 24,
                    zIndex: 10000, display: "flex", flexDirection: "column-reverse",
                    alignItems: "flex-end",
                }}>
                    {toasts.map((t) => (
                        <ToastEl key={t.id} toast={t} onDone={() => removeToast(t.id)} />
                    ))}
                </div>
            )}

            {/* Particle canvas */}
            {particle && (
                <ParticleCanvas key={particle.id} type={particle.type} onDone={clearParticle} />
            )}
        </>,
        document.body
    );

    return { trigger, portal };
}
