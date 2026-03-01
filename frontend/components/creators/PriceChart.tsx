"use client";

import { useEffect, useRef } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { formatSOL } from "@/lib/format";

const LAMPORTS_PER_SOL = 1e9;

interface PriceChartProps {
  chartRef: React.RefObject<HTMLDivElement | null>;
  creator: {
    tokenMint?: string | null;
    status?: string;
    ipoPricePerShareLamports?: string | number | null;
  };
  price: { pricePerToken?: string | number } | null;
  historyData: { trades?: Array<{ pricePerToken: string | number; timestamp: string }> } | null;
  className?: string;
}

export default function PriceChart({
  chartRef,
  creator,
  price,
  historyData,
  className = "",
}: PriceChartProps) {
  const chartInstanceRef = useRef<ReturnType<typeof import("lightweight-charts").createChart> | null>(null);
  const chartRunIdRef = useRef(0);

  const currentPriceSol =
    creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
      ? Number(creator.ipoPricePerShareLamports) / LAMPORTS_PER_SOL
      : price?.pricePerToken
        ? Number(price.pricePerToken) / LAMPORTS_PER_SOL
        : 0;

  useEffect(() => {
    if (!chartRef.current || !creator.tokenMint) return;

    const runId = ++chartRunIdRef.current;
    const trades = (historyData?.trades ?? []) as Array<{
      pricePerToken: string | number;
      timestamp: string;
    }>;
    const fallbackPriceSol =
      currentPriceSol > 0 ? currentPriceSol : 1 / LAMPORTS_PER_SOL;
    let chartData: { time: number; value: number }[];
    if (trades.length > 0) {
      chartData = trades.map((t) => {
        const raw = t.pricePerToken;
        const priceSol = Number(raw) / LAMPORTS_PER_SOL;
        const value =
          Number.isFinite(priceSol) && priceSol > 0 ? priceSol : fallbackPriceSol;
        return {
          time: Math.floor(new Date(t.timestamp).getTime() / 1000) as number,
          value,
        };
      });
      chartData.sort((a, b) => a.time - b.time);
    } else {
      const now = Math.floor(Date.now() / 1000);
      chartData = [
        { time: now - 86400, value: fallbackPriceSol },
        { time: now, value: fallbackPriceSol },
      ];
    }

    const el = chartRef.current;
    import("lightweight-charts").then((mod) => {
      if (runId !== chartRunIdRef.current) return;
      if (!el) return;
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
      const chart = mod.createChart(el, {
        width: el.clientWidth,
        height: 400,
        layout: {
          background: { color: "transparent" },
          textColor: "rgba(255,255,255,0.5)",
        },
        grid: {
          vertLines: { color: "rgba(255,255,255,0.05)" },
          horzLines: { color: "rgba(255,255,255,0.05)" },
        },
        crosshair: { mode: 0 },
        rightPriceScale: {
          borderColor: "rgba(255,255,255,0.1)",
          scaleMargins: { top: 0.1, bottom: 0.2 },
        },
        timeScale: { borderColor: "rgba(255,255,255,0.1)" },
      });

      const series = chart.addAreaSeries({
        lineColor: "#0ea5e9",
        topColor: "rgba(14,165,233,0.3)",
        bottomColor: "rgba(14,165,233,0.02)",
        lineWidth: 2,
        priceFormat: {
          type: "price",
          precision: 9,
          minMove: 1e-9,
        },
      });

      const points = chartData.map((d) => ({
        time: d.time as UTCTimestamp,
        value: d.value,
      }));
      series.setData(points);
      chart.timeScale().fitContent();
      chartInstanceRef.current = chart;
    });

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
    };
  }, [
    creator?.tokenMint,
    creator?.status,
    creator?.ipoPricePerShareLamports,
    price?.pricePerToken,
    historyData?.trades?.length,
    historyData?.trades?.[historyData.trades?.length ? historyData.trades.length - 1 : 0]?.timestamp,
    currentPriceSol,
  ]);

  const displayPrice =
    creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
      ? creator.ipoPricePerShareLamports
      : price?.pricePerToken ?? 0;

  return (
    <div className={className}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold text-lg">Price Chart</h2>
        <div className="text-right">
          <div className="text-2xl font-bold">
            {formatSOL(displayPrice)} SOL
          </div>
          <div className="text-sm text-white/40">per share</div>
        </div>
      </div>
      <div
        ref={chartRef}
        className="w-full rounded-lg overflow-hidden min-h-[320px]"
      />
    </div>
  );
}
