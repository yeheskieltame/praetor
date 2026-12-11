"use client";

import { useEffect, useRef } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";

export type Candle = { time: number; open: number; high: number; low: number; close: number };

const INK = "#14284b";
const MUTED = "#8a97ad";
const GRID = "#eef3fa";
const UP = "#12a37c";
const DOWN = "#e5484d";
const BLUE = "#2f7cf0";

/** One chart instance per mount; data and style switch through the series API. */
export default function PriceChart(props: { candles: Candle[]; kind: "area" | "candles"; digits: number; entries?: number[] }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | ISeriesApi<"Candlestick"> | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: MUTED, fontFamily: "Inter, system-ui, sans-serif", attributionLogo: false },
      grid: { vertLines: { color: GRID }, horzLines: { color: GRID } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: "#c9d6ea", labelBackgroundColor: INK }, horzLine: { color: "#c9d6ea", labelBackgroundColor: INK } },
    });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    if (series.current) c.removeSeries(series.current);
    const format = { type: "price" as const, precision: props.digits, minMove: 1 / 10 ** props.digits };
    if (props.kind === "candles") {
      const s = c.addSeries(CandlestickSeries, {
        upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceFormat: format,
      });
      s.setData(props.candles.map((k) => ({ ...k, time: k.time as UTCTimestamp })));
      series.current = s;
    } else {
      const up = props.candles.length > 1 && props.candles[props.candles.length - 1].close >= props.candles[0].open;
      const s = c.addSeries(AreaSeries, {
        lineColor: up ? BLUE : DOWN,
        topColor: up ? "rgba(77,163,255,0.28)" : "rgba(229,72,77,0.18)",
        bottomColor: "rgba(255,255,255,0)",
        lineWidth: 2,
        priceFormat: format,
      });
      s.setData(props.candles.map((k) => ({ time: k.time as UTCTimestamp, value: k.close })));
      series.current = s;
    }
    for (const price of props.entries ?? []) {
      series.current.createPriceLine({ price, color: INK, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "entry" });
    }
    c.timeScale().fitContent();
  }, [props.candles, props.kind, props.digits, props.entries]);

  return <div ref={box} className="chart-canvas" />;
}
