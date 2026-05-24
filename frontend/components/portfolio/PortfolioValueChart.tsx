"use client";

import { useEffect, useRef } from "react";
import type { UTCTimestamp } from "lightweight-charts";
import type { CurvePoint } from "@/lib/portfolio";

interface Props {
  /** Curve points in SOL (time = unix seconds). */
  points: CurvePoint[];
  /** SOL→USD spot; when present the chart renders USD, otherwise SOL. */
  solUsd: number | null;
  height?: number;
  /** Up vs down tints the line/fill (green when the window is up, red when down). */
  positive?: boolean;
}

export default function PortfolioValueChart({ points, solUsd, height = 200, positive = true }: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ReturnType<typeof import("lightweight-charts").createChart> | null>(null);
  const seriesRef = useRef<ReturnType<ReturnType<typeof import("lightweight-charts").createChart>["addAreaSeries"]> | null>(null);
  const dataRef = useRef<{ time: UTCTimestamp; value: number }[]>([]);

  const hasUsd = solUsd != null;
  const lineColor = positive ? "#d2ff3a" : "#ff5a6a";
  const topColor = positive ? "rgba(210,255,58,0.22)" : "rgba(255,90,106,0.20)";
  const bottomColor = positive ? "rgba(210,255,58,0.01)" : "rgba(255,90,106,0.01)";

  // Keep data in a ref and push to the series when it exists
  useEffect(() => {
    const mult = solUsd ?? 1;
    const pts = points
      .map((p) => ({ time: p.time as UTCTimestamp, value: p.value * mult }))
      .filter((p) => Number.isFinite(p.value));
    dataRef.current = pts;

    const series = seriesRef.current;
    const chart = chartRef.current;
    if (series && chart) {
      series.setData(pts);
      chart.timeScale().fitContent();
    }
  }, [points, solUsd]);

  // Update colors live without recreating the chart
  useEffect(() => {
    seriesRef.current?.applyOptions({ lineColor, topColor, bottomColor });
  }, [lineColor, topColor, bottomColor]);

  // Create chart once + ResizeObserver
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let chart: ReturnType<typeof import("lightweight-charts").createChart> | null = null;

    const resize = () => {
      const w = el.clientWidth;
      if (w <= 0) return;
      if (chartRef.current) {
        chartRef.current.applyOptions({ width: w, height });
        return;
      }
      import("lightweight-charts").then((mod) => {
        if (chartRef.current) return;
        chart = mod.createChart(el, {
          width: w,
          height,
          layout: { background: { color: "transparent" }, textColor: "rgba(255,255,255,0.35)", fontSize: 10 },
          grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.04)" } },
          crosshair: { mode: 0, vertLine: { labelVisible: false }, horzLine: { labelVisible: true } },
          rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.15, bottom: 0.08 } },
          timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
          handleScroll: false,
          handleScale: false,
        });
        const series = chart.addAreaSeries({
          lineColor,
          topColor,
          bottomColor,
          lineWidth: 2,
          priceLineVisible: false,
          lastValueVisible: false,
          priceFormat: hasUsd
            ? { type: "custom", formatter: (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`, minMove: 0.01 }
            : { type: "price", precision: 4, minMove: 0.0001 },
        });
        chartRef.current = chart;
        seriesRef.current = series;
        series.setData(dataRef.current);
        chart.timeScale().fitContent();
      });
    };

    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    return () => {
      ro.disconnect();
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
      seriesRef.current = null;
    };
    // Recreate when the price unit first flips (SOL→USD) so axis labels stay correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height, hasUsd]);

  return <div ref={elRef} style={{ width: "100%", height }} />;
}
