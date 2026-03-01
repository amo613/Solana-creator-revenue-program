"use client";

import { useEffect, useRef } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import { formatSOL } from "@/lib/format";
import LoadingThreeDotsPulse from "@/components/utils/LoadingThreeDotsPulse";

const LAMPORTS_PER_SOL = 1e9;
const CHART_MIN_HEIGHT = 320;

interface PriceChartProps {
  chartRef: React.RefObject<HTMLDivElement>;
  creator: {
    tokenMint?: string | null;
    status?: string;
    ipoPricePerShareLamports?: string | number | null;
  };
  price: { pricePerToken?: string | number } | null;
  historyData: { trades?: Array<{ pricePerToken: string | number; timestamp: string }> } | null;
  historyLoading?: boolean;
  className?: string;
}

function buildChartData(
  historyData: PriceChartProps["historyData"],
  currentPriceSol: number
): { time: number; value: number }[] {
  const trades = (historyData?.trades ?? []) as Array<{
    pricePerToken: string | number;
    timestamp: string;
  }>;
  const fallbackPriceSol = currentPriceSol > 0 ? currentPriceSol : 1 / LAMPORTS_PER_SOL;
  if (trades.length > 0) {
    const chartData = trades.map((t) => {
      const priceSol = Number(t.pricePerToken) / LAMPORTS_PER_SOL;
      const value =
        Number.isFinite(priceSol) && priceSol > 0 ? priceSol : fallbackPriceSol;
      return {
        time: Math.floor(new Date(t.timestamp).getTime() / 1000) as number,
        value,
      };
    });
    chartData.sort((a, b) => a.time - b.time);
    return chartData;
  }
  const now = Math.floor(Date.now() / 1000);
  return [
    { time: now - 86400, value: fallbackPriceSol },
    { time: now, value: fallbackPriceSol },
  ];
}

export default function PriceChart({
  chartRef,
  creator,
  price,
  historyData,
  historyLoading = false,
  className = "",
}: PriceChartProps) {
  const chartInstanceRef = useRef<ReturnType<typeof import("lightweight-charts").createChart> | null>(null);
  const seriesRef = useRef<ReturnType<ReturnType<typeof import("lightweight-charts").createChart>["addAreaSeries"]> | null>(null);
  const dataRef = useRef<{ time: number; value: number }[]>([]);

  const currentPriceSol =
    creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
      ? Number(creator.ipoPricePerShareLamports) / LAMPORTS_PER_SOL
      : price?.pricePerToken
        ? Number(price.pricePerToken) / LAMPORTS_PER_SOL
        : 0;

  // Data effect: keep dataRef updated and push to chart when it exists (no destroy/recreate)
  useEffect(() => {
    const chartData = buildChartData(historyData, currentPriceSol);
    dataRef.current = chartData;

    const chart = chartInstanceRef.current;
    const series = seriesRef.current;
    if (chart && series) {
      const points = chartData.map((d) => ({
        time: d.time as UTCTimestamp,
        value: d.value,
      }));
      series.setData(points);
      chart.timeScale().fitContent();
    }
  }, [
    creator?.status,
    creator?.ipoPricePerShareLamports,
    price?.pricePerToken,
    historyData?.trades,
    currentPriceSol,
  ]);

  // Create chart once per tokenMint + ResizeObserver for width/height (only when history loaded)
  useEffect(() => {
    if (historyLoading) return;
    const el = chartRef.current;
    if (!el || !creator.tokenMint) return;

    let chart: ReturnType<typeof import("lightweight-charts").createChart> | null = null;

    const resizeHandler = () => {
      const w = el.clientWidth;
      const h = Math.max(CHART_MIN_HEIGHT, el.clientHeight || CHART_MIN_HEIGHT);
      if (w <= 0) return;

      if (chartInstanceRef.current) {
        chartInstanceRef.current.applyOptions({ width: w, height: h });
        return;
      }

      import("lightweight-charts").then((mod) => {
        if (chartInstanceRef.current) return;
        chart = mod.createChart(el, {
          width: w,
          height: h,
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

        const seriesApi = chart.addAreaSeries({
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

        chartInstanceRef.current = chart;
        seriesRef.current = seriesApi;

        const points = dataRef.current.map((d) => ({
          time: d.time as UTCTimestamp,
          value: d.value,
        }));
        seriesApi.setData(points);
        chart.timeScale().fitContent();
      });
    };

    const ro = new ResizeObserver(resizeHandler);
    ro.observe(el);
    resizeHandler();

    return () => {
      ro.disconnect();
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
      }
      seriesRef.current = null;
    };
  }, [creator?.tokenMint, historyLoading]);

  const displayPrice =
    creator.status === "IPO_ACTIVE" && creator.ipoPricePerShareLamports
      ? creator.ipoPricePerShareLamports
      : price?.pricePerToken ?? 0;

  const showLoader = historyLoading || !creator?.tokenMint;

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
      {showLoader ? (
        <div
          className="w-full rounded-lg overflow-hidden bg-white/5 relative"
          style={{ minHeight: CHART_MIN_HEIGHT, height: 400 }}
          aria-busy="true"
        >
          <LoadingThreeDotsPulse />
        </div>
      ) : (
        <div
          ref={chartRef}
          className="w-full rounded-lg overflow-hidden"
          style={{ minHeight: CHART_MIN_HEIGHT, height: 400 }}
        />
      )}
    </div>
  );
}
