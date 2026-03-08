"use client";

import { usePriceAlerts } from "@/lib/hooks";
import Link from "next/link";

export default function PriceAlertToast() {
  const { notifications, dismissNotification } = usePriceAlerts();

  if (notifications.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-6 z-[999] flex flex-col gap-2 max-w-xs w-full pointer-events-none">
      {notifications.map((notif) => (
        <div
          key={notif.id}
          className="pointer-events-auto rounded-xl overflow-hidden"
          style={{
            background: "rgba(8,8,22,0.97)",
            border: "1px solid rgba(139,92,246,0.5)",
            boxShadow: "0 0 40px rgba(139,92,246,0.25), 0 8px 32px rgba(0,0,0,0.5)",
            backdropFilter: "blur(16px)",
          }}
        >
          {/* Header bar */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06]">
            <div className="flex items-center gap-2">
              <span
                className="inline-block w-2 h-2 rounded-full animate-pulse"
                style={{ background: "#8B5CF6", boxShadow: "0 0 8px #8B5CF6" }}
              />
              <span className="text-[10px] font-bold uppercase tracking-widest text-violet-400">
                Price Alert Triggered
              </span>
            </div>
            <button
              onClick={() => dismissNotification(notif.id)}
              className="text-white/30 hover:text-white/60 transition-colors ml-2"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          {/* Body */}
          <div className="px-4 py-3">
            <div className="flex items-center gap-2 mb-1">
              <Link
                href={`/creators/${encodeURIComponent(notif.creatorHandle)}`}
                className="text-sm font-bold text-white hover:text-violet-300 transition-colors"
                onClick={() => dismissNotification(notif.id)}
              >
                @{notif.creatorHandle}
              </Link>
              <span
                className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                style={
                  notif.direction === "ABOVE"
                    ? { background: "rgba(0,255,136,0.1)", border: "1px solid rgba(0,255,136,0.3)", color: "#00ff88" }
                    : { background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)", color: "#f87171" }
                }
              >
                {notif.direction === "ABOVE" ? "▲ ABOVE" : "▼ BELOW"}
              </span>
            </div>
            <p className="text-[12px] text-white/50">
              Hit your target of{" "}
              <span className="font-mono font-bold text-white/80">{notif.targetPriceSol} SOL</span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
