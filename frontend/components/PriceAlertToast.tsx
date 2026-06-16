"use client";

// Global in-app toasts — price alerts AND the general notify() fan-out (dividends, IPO,
// deals, …). Both shapes arrive on the same WS (usePriceAlerts); here we normalize each
// to ToastCardData and render the ONE shared <ToastCard> (same look as the trade toasts).
import { usePriceAlerts, AlertNotification } from "@/lib/hooks";
import ToastCard, { ToastCardData } from "@/components/ToastCard";
import { useRouter } from "next/navigation";

// ctaUrl is built from FRONTEND_URL (same-origin) → route client-side (no reload).
function toPath(url: string): string | null {
  try { const u = new URL(url, window.location.origin); return u.origin === window.location.origin ? u.pathname + u.search : null; }
  catch { return url.startsWith("/") ? url : null; }
}

export default function PriceAlertToast() {
  const { notifications, dismissNotification } = usePriceAlerts();
  const router = useRouter();
  if (notifications.length === 0) return null;

  const toCard = (n: AlertNotification): ToastCardData => {
    const dismiss = () => dismissNotification(n.id);
    if (n.kind === "price") {
      const up = n.direction !== "BELOW";
      return {
        id: n.id, badge: "Price alert", accent: up ? "var(--up)" : "var(--down)",
        heading: `@${n.creatorHandle}`,
        body: `Hit your target of ${n.targetPriceSol} SOL (${up ? "▲ above" : "▼ below"}).`,
        linkText: "View creator →",
        onLink: () => { dismiss(); router.push(`/creators/${encodeURIComponent(n.creatorHandle ?? "")}`); },
        onDismiss: dismiss,
      };
    }
    // notify() event — internal ctaUrl → client-side nav
    return {
      id: n.id, badge: n.badge || "Notification", accent: "var(--lime)",
      heading: n.heading || "", body: n.body || "",
      linkText: n.ctaText,
      onLink: n.ctaUrl && n.ctaText ? () => { dismiss(); const p = toPath(n.ctaUrl!); if (p) router.push(p); else window.location.href = n.ctaUrl!; } : undefined,
      onDismiss: dismiss,
    };
  };

  return (
    <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 999, display: "flex", flexDirection: "column", gap: 10, maxWidth: 360, width: "100%", pointerEvents: "none" }}>
      {notifications.map((n) => <ToastCard key={n.id} d={toCard(n)} />)}
    </div>
  );
}
