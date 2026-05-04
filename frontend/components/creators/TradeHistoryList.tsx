"use client";

interface Trade {
  isBuy: boolean;
  tokenAmount: string | number;
  solAmount: string | number;
  pricePerToken: string | number;
  timestamp: string;
  txSignature?: string;
}

interface TradeHistoryListProps {
  historyData: { trades?: Trade[] } | null;
  historyLoading: boolean;
}

export default function TradeHistoryList({ historyData, historyLoading }: TradeHistoryListProps) {
  const trades = (historyData?.trades ?? [])
    .slice()
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 50);

  return (
    <div className="panel overflow-hidden">
      <div
        className="flex items-center justify-between"
        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span className="font-mono text-[11px] uppercase tracking-[0.08em]" style={{ color: "var(--ink-3)" }}>
          / Trades
        </span>
        <span className="live-dot font-mono text-[10px]" style={{ color: "var(--down)" }}>● LIVE</span>
      </div>

      {historyLoading ? (
        <div className="px-5 py-12 text-center">
          <p className="font-mono text-[12px] animate-pulse" style={{ color: "var(--ink-3)" }}>Loading…</p>
        </div>
      ) : trades.length > 0 ? (
        <div style={{ maxHeight: 480, overflowY: "auto", scrollbarWidth: "none" } as any}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr className="font-mono text-[10px] uppercase" style={{ color: "var(--ink-3)" }}>
              <th style={{ textAlign: "left",  padding: "9px 18px", fontWeight: 400 }}>Time</th>
              <th style={{ textAlign: "left",  padding: "9px 8px",  fontWeight: 400 }}>Side</th>
              <th style={{ textAlign: "right", padding: "9px 8px",  fontWeight: 400 }}>Price</th>
              <th style={{ textAlign: "right", padding: "9px 8px",  fontWeight: 400 }}>Size</th>
              <th style={{ textAlign: "right", padding: "9px 18px", fontWeight: 400 }}>SOL</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t, i) => {
              const rawTs = t.timestamp;
              const tsMs = typeof rawTs === "number"
                ? (rawTs < 1e12 ? rawTs * 1000 : rawTs)
                : (isNaN(Number(rawTs)) ? Date.parse(rawTs) : Number(rawTs) < 1e12 ? Number(rawTs) * 1000 : Number(rawTs));
              const ts = new Date(tsMs);
              const timeStr = isNaN(ts.getTime())
                ? "—"
                : `${ts.getHours().toString().padStart(2, "0")}:${ts.getMinutes().toString().padStart(2, "0")}:${ts.getSeconds().toString().padStart(2, "0")}`;
              const priceSol = Number(t.pricePerToken) / 1e9;
              const priceDisplay = priceSol > 0 ? priceSol.toFixed(8) : "—";
              const size = Number(t.tokenAmount ?? 0);
              const sizeDisplay = size >= 1_000_000
                ? `${(size / 1_000_000).toFixed(1)}M`
                : size >= 1_000
                ? `${(size / 1_000).toFixed(1)}K`
                : String(size);
              const solAmt = Number(t.solAmount) / 1e9;
              const solDisplay = solAmt > 0 ? solAmt.toFixed(4) : "—";

              return (
                <tr
                  key={t.txSignature ?? `tx-${i}`}
                  style={{ borderTop: "1px solid rgba(255,255,255,0.04)" }}
                >
                  <td className="font-mono" style={{ padding: "8px 18px", color: "var(--ink-3)", fontSize: 11 }}>{timeStr}</td>
                  <td className="font-mono font-medium" style={{ padding: "8px 8px", fontSize: 11, color: t.isBuy ? "var(--up)" : "var(--down)" }}>
                    {t.isBuy ? "BUY" : "SELL"}
                  </td>
                  <td className="font-mono tabular" style={{ padding: "8px 8px", textAlign: "right", fontSize: 11, color: "var(--ink-1)" }}>{priceDisplay}</td>
                  <td className="font-mono tabular" style={{ padding: "8px 8px", textAlign: "right", fontSize: 11, color: "var(--ink-1)" }}>{sizeDisplay}</td>
                  <td className="font-mono tabular" style={{ padding: "8px 18px", textAlign: "right", fontSize: 11, color: "var(--ink-2)" }}>{solDisplay}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      ) : (
        <div className="px-5 py-12 text-center">
          <p className="font-mono text-[12px]" style={{ color: "var(--ink-3)" }}>No trades recorded yet</p>
        </div>
      )}
    </div>
  );
}
