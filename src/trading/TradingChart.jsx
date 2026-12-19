import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import { CircleAlert, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { computePnl } from '../utils/calc.js';
import { fmtCompact, fmtNumber, fmtPct, fmtPips, fmtPrice, fmtSignedUsd, roundPrice } from '../utils/format.js';
import {
  calcEMA,
  calcRSI,
  calcSMA,
  createId,
  lastValue,
  positionSetupFromDrawing,
} from './market.js';
import { TOOL_HINTS } from './drawingTools.js';
import { INDICATOR_META } from './config.js';

const MONO = "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace";
const SANS = "'Inter Variable', Inter, system-ui, sans-serif";
const DEFAULT_VISIBLE = 130;
const RIGHT_OFFSET = 8;

const LINE_DEFS = {
  ema20: { period: 20, calc: calcEMA, color: INDICATOR_META.ema20.color, lineWidth: 2, lineStyle: LineStyle.Solid },
  ema50: { period: 50, calc: calcEMA, color: INDICATOR_META.ema50.color, lineWidth: 1, lineStyle: LineStyle.Solid },
  ema200: { period: 200, calc: calcEMA, color: INDICATOR_META.ema200.color, lineWidth: 1, lineStyle: LineStyle.Solid },
  sma20: { period: 20, calc: calcSMA, color: INDICATOR_META.sma20.color, lineWidth: 1, lineStyle: LineStyle.Dashed },
};

/* ------------------------------------------------------------------ */
/* Small math / canvas helpers                                        */
/* ------------------------------------------------------------------ */

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Draw a small rounded label and return its rectangle. */
function drawTag(ctx, text, x, y, options = {}) {
  const {
    align = 'left',
    bg = 'rgba(8, 8, 8, 0.92)',
    border = 'rgba(255, 255, 255, 0.22)',
    color = '#FFFFFF',
    font = `600 10px ${MONO}`,
    height = 18,
    padX = 6,
  } = options;
  ctx.save();
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width) + padX * 2;
  let left = x;
  if (align === 'right') left = x - width;
  else if (align === 'center') left = x - width / 2;
  roundRect(ctx, left, y, width, height, 5);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, left + padX, y + height / 2 + 0.5);
  ctx.restore();
  return { x: left, y, w: width, h: height };
}

function drawDot(ctx, x, y, radius = 3, filled = true) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  if (filled) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(8, 8, 8, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function dashedLine(ctx, x1, y1, x2, y2, color = 'rgba(255,255,255,0.14)', dash = [3, 4]) {
  ctx.save();
  ctx.beginPath();
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function hatchRect(ctx, x, y, w, h, spacing = 8, color = 'rgba(255,255,255,0.10)') {
  if (w <= 1 || h <= 1) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let offset = -h; offset < w + h; offset += spacing) {
    ctx.moveTo(x + offset, y + h);
    ctx.lineTo(x + offset + h, y);
  }
  ctx.stroke();
  ctx.restore();
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  words.forEach((word) => {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !current) current = test;
    else {
      lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  return lines.slice(0, 4);
}

function drawTextBox(ctx, text, x, y, paneW, paneH) {
  ctx.save();
  ctx.font = `500 11px ${SANS}`;
  const lines = wrapText(ctx, text, 168);
  if (!lines.length) {
    ctx.restore();
    return;
  }
  const textWidth = Math.max(...lines.map((line) => ctx.measureText(line).width));
  const w = Math.min(paneW - 8, textWidth + 24);
  const h = lines.length * 15 + 10;
  const left = clamp(x, 4, Math.max(4, paneW - w - 4));
  const top = clamp(y, 4, Math.max(4, paneH - h - 4));
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 12;
  roundRect(ctx, left, top, w, h, 6);
  ctx.fillStyle = 'rgba(9, 9, 9, 0.9)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(left + 5, top + 6, 2, h - 12);
  ctx.fillStyle = '#F2F2F2';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  lines.forEach((line, index) => {
    ctx.fillText(line, left + 13, top + 12 + index * 15);
  });
  ctx.restore();
}

function extendFar(x0, y0, x1, y1, paneW, paneH) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.hypot(dx, dy);
  if (length < 0.0001) return null;
  const ux = dx / length;
  const uy = dy / length;
  const far = (paneW + paneH) * 2;
  return {
    ux,
    uy,
    back: { x: x0 - ux * far, y: y0 - uy * far },
    front: { x: x0 + ux * far, y: y0 + uy * far },
  };
}

/* ------------------------------------------------------------------ */
/* Position box renderer                                              */
/* ------------------------------------------------------------------ */

function drawPositionBox(ctx, bounds, data) {
  const {
    left,
    right,
    entryY,
    slY,
    tpY,
    isLong,
    meta,
    entryPrice,
    stopLoss,
    takeProfit,
    slPips,
    tpPips,
    rr,
    title,
    pnlText,
    preview = false,
  } = data;
  const { paneW, paneH } = bounds;
  const x1 = clamp(left, 6, Math.max(6, paneW - 170));
  const x2 = clamp(right, x1 + 60, paneW - 5);
  if (![entryY, slY, tpY].every(Number.isFinite) || x2 - x1 < 40) return;

  ctx.save();
  if (preview) ctx.globalAlpha = 0.85;

  // Take profit zone
  const tpTop = Math.min(entryY, tpY);
  const tpHeight = Math.abs(tpY - entryY);
  if (tpHeight > 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.065)';
    ctx.fillRect(x1, tpTop, x2 - x1, tpHeight);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.48)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x1 + 0.5, tpTop + 0.5, x2 - x1 - 1, tpHeight - 1);
    ctx.restore();
  }

  // Stop loss zone
  const slTop = Math.min(entryY, slY);
  const slHeight = Math.abs(slY - entryY);
  if (slHeight > 1) {
    ctx.fillStyle = 'rgba(255,255,255,0.028)';
    ctx.fillRect(x1, slTop, x2 - x1, slHeight);
    hatchRect(ctx, x1, slTop, x2 - x1, slHeight, 8, 'rgba(255,255,255,0.11)');
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x1 + 0.5, slTop + 0.5, x2 - x1 - 1, slHeight - 1);
    ctx.restore();
  }

  // Entry line
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = 'rgba(255,255,255,0.96)';
  ctx.lineWidth = 1.6;
  ctx.moveTo(x1, entryY);
  ctx.lineTo(x2, entryY);
  ctx.stroke();
  ctx.restore();

  // Labels, kept inside the drawing pane
  const labelTop = (y, preferAbove) => clamp(preferAbove ? y - 24 : y + 6, 4, Math.max(4, paneH - 22));
  const tpTagY = labelTop(tpY, tpY > entryY ? false : true);
  const slTagY = labelTop(slY, slY > entryY ? true : false);

  drawTag(ctx, `TP ${fmtPrice(takeProfit, meta)} · +${fmtPips(Math.abs(tpPips))} pips`, x1 + 6, tpTagY, {
    bg: 'rgba(8,8,8,0.86)',
    border: 'rgba(255,255,255,0.3)',
  });
  drawTag(ctx, `SL ${fmtPrice(stopLoss, meta)} · -${fmtPips(Math.abs(slPips))} pips`, x1 + 6, slTagY, {
    bg: 'rgba(8,8,8,0.86)',
    border: 'rgba(255,255,255,0.18)',
    color: '#DADADA',
  });

  // Entry chip
  drawTag(ctx, title || `${isLong ? 'LONG' : 'SHORT'} · ${fmtPrice(entryPrice, meta)}`, x1 + 6, entryY - 9, {
    bg: '#FFFFFF',
    border: '#FFFFFF',
    color: '#000000',
    font: `700 10px ${MONO}`,
  });

  // Risk-to-reward / P&L chip
  const rrValue = Number.isFinite(rr) ? `R:R 1:${rr.toFixed(2)}` : '';
  const chipText = [rrValue, pnlText].filter(Boolean).join(' · ');
  if (chipText && x2 - x1 > 150) {
    drawTag(ctx, chipText, x2 - 6, entryY - 9, {
      align: 'right',
      bg: 'rgba(8,8,8,0.9)',
      border: 'rgba(255,255,255,0.3)',
    });
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Chart component                                                    */
/* ------------------------------------------------------------------ */

export default function TradingChart({
  candles,
  symbol,
  symbolMeta,
  timeframe,
  resetKey,
  mode,
  indicators,
  drawings,
  onAddDrawing,
  tool,
  onToolChange,
  onPositionDrawn,
  paperTrade,
  currentPrice,
  loading,
  error,
  hasKey,
  onRetry,
  onOpenSettings,
}) {
  const stageRef = useRef(null);
  const chartHostRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const chartRef = useRef(null);
  const mainSeriesRef = useRef(null);
  const lineSeriesRefs = useRef({});
  const volumeSeriesRef = useRef(null);
  const rsiSeriesRef = useRef(null);
  const priceLineRef = useRef(null);

  const [draftPoints, setDraftPoints] = useState([]);
  const [textDraft, setTextDraft] = useState(null);
  const pointerRef = useRef(null);
  const skipTextCommitRef = useRef(false);
  const overlayRafRef = useRef(0);
  const overlayFallbackRef = useRef(0);
  const drawOverlayRef = useRef(() => {});
  const lastMetaRef = useRef(symbolMeta);
  const lastCandlesRef = useRef(candles);
  const lastResetKeyRef = useRef(null);
  const lastLenRef = useRef(0);

  lastMetaRef.current = symbolMeta;
  lastCandlesRef.current = candles;

  /* --------------------------- chart setup --------------------------- */

  useEffect(() => {
    const host = chartHostRef.current;
    if (!host) return undefined;

    const chart = createChart(host, {
      autoSize: true,
      layout: {
        background: { color: '#000000' },
        textColor: '#8A8A8A',
        fontSize: 10,
        fontFamily: MONO,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: '#141414' },
        horzLines: { color: '#141414' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(255,255,255,0.24)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#161616',
        },
        horzLine: {
          color: 'rgba(255,255,255,0.24)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#161616',
        },
      },
      rightPriceScale: {
        borderColor: '#1C1C1C',
        scaleMargins: { top: 0.09, bottom: 0.09 },
        minimumWidth: 70,
      },
      timeScale: {
        borderColor: '#1A1A1A',
        rightOffset: RIGHT_OFFSET,
        barSpacing: 8,
        minBarSpacing: 1.2,
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });

    const main = chart.addSeries(CandlestickSeries, {
      upColor: '#FFFFFF',
      downColor: '#444444',
      borderUpColor: '#FFFFFF',
      borderDownColor: '#444444',
      wickUpColor: '#FFFFFF',
      wickDownColor: '#444444',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: { type: 'price', precision: 5, minMove: 0.00001 },
    });

    chartRef.current = chart;
    mainSeriesRef.current = main;
    lineSeriesRefs.current = {};
    volumeSeriesRef.current = null;
    rsiSeriesRef.current = null;
    priceLineRef.current = null;

    return () => {
      if (overlayRafRef.current) cancelAnimationFrame(overlayRafRef.current);
      if (overlayFallbackRef.current) window.clearTimeout(overlayFallbackRef.current);
      overlayRafRef.current = 0;
      overlayFallbackRef.current = 0;
      try {
        chart.remove();
      } catch {
        /* already removed */
      }
      chartRef.current = null;
      mainSeriesRef.current = null;
      lineSeriesRefs.current = {};
      volumeSeriesRef.current = null;
      rsiSeriesRef.current = null;
      priceLineRef.current = null;
    };
  }, []);

  /* ------------------------- overlay scheduling ---------------------- */

  const scheduleOverlayRedraw = useCallback(() => {
    if (overlayRafRef.current) return;
    overlayRafRef.current = window.requestAnimationFrame(() => {
      overlayRafRef.current = 0;
      drawOverlayRef.current();
    });
    if (overlayFallbackRef.current) window.clearTimeout(overlayFallbackRef.current);
    overlayFallbackRef.current = window.setTimeout(() => {
      overlayFallbackRef.current = 0;
      if (overlayRafRef.current) {
        window.cancelAnimationFrame(overlayRafRef.current);
        overlayRafRef.current = 0;
      }
      drawOverlayRef.current();
    }, 70);
  }, []);

  const getGeom = useCallback(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    const stage = stageRef.current;
    if (!chart || !main || !stage) return null;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    let axisWidth = 76;
    try {
      axisWidth = chart.priceScale('right').width() || axisWidth;
    } catch {
      axisWidth = 76;
    }
    let paneHeight = 0;
    try {
      const panes = chart.panes();
      const first = panes && panes[0];
      paneHeight = first && typeof first.getHeight === 'function' ? first.getHeight() : 0;
    } catch {
      paneHeight = 0;
    }
    if (!Number.isFinite(paneHeight) || paneHeight <= 0) paneHeight = Math.max(10, rect.height - 28);
    const paneW = Math.max(10, Math.min(rect.width, rect.width - axisWidth));
    const paneH = Math.max(10, Math.min(rect.height, paneHeight));
    return { chart, main, rect, paneW, paneH, timeScale: chart.timeScale() };
  }, []);

  /* --------------------- time scale + resize redraw ------------------ */

  useEffect(() => {
    const chart = chartRef.current;
    const stage = stageRef.current;
    if (!chart || !stage) return undefined;
    const timeScale = chart.timeScale();
    const handler = () => scheduleOverlayRedraw();
    timeScale.subscribeVisibleLogicalRangeChange(handler);
    let observer = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => scheduleOverlayRedraw());
      observer.observe(stage);
    }
    window.addEventListener('resize', handler);
    return () => {
      try {
        timeScale.unsubscribeVisibleLogicalRangeChange(handler);
      } catch {
        /* ignore */
      }
      if (observer) observer.disconnect();
      window.removeEventListener('resize', handler);
    };
  }, [scheduleOverlayRedraw]);

  /* ----------------------- price format + time axis ------------------ */

  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main) return;
    const priceFormat = { type: 'price', precision: symbolMeta.digits, minMove: symbolMeta.tickSize };
    main.applyOptions({ priceFormat });
    Object.values(lineSeriesRefs.current).forEach((series) => {
      try {
        series.applyOptions({ priceFormat });
      } catch {
        /* ignore */
      }
    });
    const intraday = !['1D', '1W'].includes(timeframe);
    chart.applyOptions({
      timeScale: { timeVisible: intraday, secondsVisible: false },
    });
    scheduleOverlayRedraw();
  }, [symbolMeta, timeframe, scheduleOverlayRedraw]);

  /* --------------------------- indicator lines ----------------------- */

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const priceFormat = { type: 'price', precision: symbolMeta.digits, minMove: symbolMeta.tickSize };
    Object.entries(LINE_DEFS).forEach(([key, def]) => {
      const enabled = Boolean(indicators[key]);
      const existing = lineSeriesRefs.current[key];
      if (!enabled) {
        if (existing) {
          try {
            chart.removeSeries(existing);
          } catch {
            /* ignore */
          }
          delete lineSeriesRefs.current[key];
        }
        return;
      }
      let series = existing;
      if (!series) {
        series = chart.addSeries(LineSeries, {
          color: def.color,
          lineWidth: def.lineWidth,
          lineStyle: def.lineStyle,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          priceFormat,
        });
        lineSeriesRefs.current[key] = series;
      }
      try {
        series.applyOptions({ color: def.color, lineWidth: def.lineWidth, lineStyle: def.lineStyle, priceFormat });
        series.setData(def.calc(candles, def.period));
      } catch {
        /* ignore bad series state */
      }
    });
    scheduleOverlayRedraw();
  }, [candles, indicators, symbolMeta, scheduleOverlayRedraw]);

  /* ------------------------------ volume ----------------------------- */

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const existing = volumeSeriesRef.current;
    if (!indicators.volume) {
      if (existing) {
        try {
          chart.removeSeries(existing);
        } catch {
          /* ignore */
        }
        volumeSeriesRef.current = null;
      }
      return;
    }
    let series = existing;
    if (!series) {
      series = chart.addSeries(HistogramSeries, {
        priceScaleId: 'volume',
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: { type: 'volume' },
        color: 'rgba(255,255,255,0.28)',
      });
      try {
        series.priceScale().applyOptions({
          scaleMargins: { top: 0.82, bottom: 0 },
          borderVisible: false,
        });
      } catch {
        /* ignore */
      }
      volumeSeriesRef.current = series;
    }
    series.setData(
      candles.map((candle) => ({
        time: candle.time,
        value: candle.volume || 0,
        color: candle.close >= candle.open ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.12)',
      })),
    );
    scheduleOverlayRedraw();
  }, [candles, indicators.volume, scheduleOverlayRedraw]);

  /* ------------------------------- RSI ------------------------------- */

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return undefined;
    const enabled = Boolean(indicators.rsi);
    let series = rsiSeriesRef.current;

    if (!enabled) {
      if (series) {
        try {
          chart.removeSeries(series);
        } catch {
          /* ignore */
        }
        rsiSeriesRef.current = null;
      }
      try {
        if (chart.panes().length > 1) chart.removePane(1);
      } catch {
        /* ignore */
      }
      scheduleOverlayRedraw();
      const timer = window.setTimeout(scheduleOverlayRedraw, 120);
      return () => window.clearTimeout(timer);
    }

    const data = calcRSI(candles, 14);
    if (!series) {
      series = chart.addSeries(
        LineSeries,
        {
          color: '#DADADA',
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: true,
          crosshairMarkerVisible: false,
          priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
        },
        1,
      );
      try {
        const panes = chart.panes();
        if (panes[1] && typeof panes[1].setHeight === 'function') panes[1].setHeight(112);
      } catch {
        /* ignore */
      }
      try {
        series.priceScale().applyOptions({
          borderColor: '#1C1C1C',
          scaleMargins: { top: 0.14, bottom: 0.14 },
          minimumWidth: 70,
        });
      } catch {
        /* ignore */
      }
      try {
        series.createPriceLine({ price: 70, color: '#333333', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' });
        series.createPriceLine({ price: 30, color: '#333333', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: '' });
      } catch {
        /* ignore */
      }
      rsiSeriesRef.current = series;
    }
    try {
      series.setData(data);
    } catch {
      /* ignore */
    }
    scheduleOverlayRedraw();
    const timer = window.setTimeout(scheduleOverlayRedraw, 120);
    return () => window.clearTimeout(timer);
  }, [candles, indicators.rsi, symbolMeta, scheduleOverlayRedraw]);

  /* --------------------------- candle data --------------------------- */

  const updatePriceLine = useCallback((price) => {
    const main = mainSeriesRef.current;
    if (!main || !Number.isFinite(price)) return;
    try {
      if (!priceLineRef.current) {
        priceLineRef.current = main.createPriceLine({
          price,
          color: 'rgba(255,255,255,0.55)',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          axisLabelColor: '#FFFFFF',
          axisLabelTextColor: '#000000',
          title: '',
        });
      } else {
        priceLineRef.current.applyOptions({ price });
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main) return;
    if (!candles || candles.length === 0) {
      try {
        main.setData([]);
      } catch {
        /* ignore */
      }
      scheduleOverlayRedraw();
      return;
    }

    const timeScale = chart.timeScale();
    let prevRange = null;
    try {
      prevRange = timeScale.getVisibleLogicalRange();
    } catch {
      prevRange = null;
    }
    const prevLen = lastLenRef.current;
    const prevLast = prevLen - 1;
    const isReset = lastResetKeyRef.current !== resetKey;

    try {
      main.setData(candles);
    } catch {
      /* ignore */
    }

    const last = candles.length - 1;
    const price = Number.isFinite(currentPrice) ? currentPrice : candles[last].close;
    updatePriceLine(price);

    try {
      if (isReset || !prevRange) {
        const span = Math.min(DEFAULT_VISIBLE, Math.max(8, candles.length + RIGHT_OFFSET - 2));
        timeScale.setVisibleLogicalRange({ from: last + RIGHT_OFFSET - span, to: last + RIGHT_OFFSET });
        chart.priceScale('right').applyOptions({ autoScale: true });
      } else if (candles.length !== prevLen) {
        const wasAnchored = prevLen <= 1 || prevRange.to >= prevLast - 1.5;
        if (wasAnchored) {
          const span = Math.max(20, prevRange.to - prevRange.from);
          timeScale.setVisibleLogicalRange({ from: last + RIGHT_OFFSET - span, to: last + RIGHT_OFFSET });
        }
      }
    } catch {
      /* ignore range errors on tiny data sets */
    }

    lastLenRef.current = candles.length;
    lastResetKeyRef.current = resetKey;
    scheduleOverlayRedraw();
    const timer = window.setTimeout(scheduleOverlayRedraw, 90);
    return () => window.clearTimeout(timer);
    // currentPrice is applied through the live-price effect below, and the
    // price line is refreshed there too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, resetKey, updatePriceLine, scheduleOverlayRedraw]);

  /* ---------------------- live / current price tick ------------------ */

  useEffect(() => {
    const main = mainSeriesRef.current;
    if (!main || !candles || candles.length === 0) return;
    const price = Number(currentPrice);
    if (!Number.isFinite(price) || price <= 0) return;
    const lastCandle = candles[candles.length - 1];
    // In Backtest the last candle already holds this close. In Live, update
    // the last candle with the streaming quote.
    if (mode === 'live') {
      try {
        main.update({
          time: lastCandle.time,
          open: lastCandle.open,
          high: Math.max(lastCandle.high, price),
          low: Math.min(lastCandle.low, price),
          close: price,
        });
      } catch {
        /* ignore */
      }
    }
    updatePriceLine(price);
    scheduleOverlayRedraw();
  }, [currentPrice, candles, mode, updatePriceLine, scheduleOverlayRedraw]);

  /* --------------------------- overlay drawing ----------------------- */

  const eventToAnchor = (geom, event) => {
    const localX = event.clientX - geom.rect.left;
    const localY = event.clientY - geom.rect.top;
    if (localX < 0 || localY < 0 || localX > geom.paneW - 1 || localY > geom.paneH - 1) return null;
    let time = null;
    let rawPrice = null;
    try {
      time = geom.timeScale.coordinateToTime(localX);
      rawPrice = geom.main.coordinateToPrice(localY);
    } catch {
      return null;
    }
    if (typeof time !== 'number' || !Number.isFinite(time)) return null;
    if (rawPrice == null || !Number.isFinite(Number(rawPrice))) return null;
    const meta = lastMetaRef.current;
    const price = roundPrice(Number(rawPrice), meta);
    if (!(price > 0)) return null;
    return { time: Math.round(time), price };
  };

  const toXY = (geom, point) => {
    let x = null;
    let y = null;
    try {
      x = geom.timeScale.timeToCoordinate(point.time);
      y = geom.main.priceToCoordinate(point.price);
    } catch {
      return null;
    }
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  };

  const drawOverlay = () => {
    const geom = getGeom();
    const canvas = overlayCanvasRef.current;
    const stage = stageRef.current;
    if (!geom || !canvas || !stage) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = geom.rect;
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const { paneW, paneH, main, timeScale } = geom;
    const meta = lastMetaRef.current;
    const activeTool = tool !== 'cursor';
    const pointer = pointerRef.current;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, paneW, paneH);
    ctx.clip();

    /* Hover guide while a drawing tool is armed */
    if (activeTool && pointer && draftPoints.length === 0 && !textDraft) {
      const guide = toXY(geom, pointer);
      if (guide) {
        dashedLine(ctx, guide.x, 0, guide.x, paneH, 'rgba(255,255,255,0.15)', [3, 4]);
        dashedLine(ctx, 0, guide.y, paneW, guide.y, 'rgba(255,255,255,0.15)', [3, 4]);
        drawTag(ctx, fmtPrice(pointer.price, meta), paneW - 6, clamp(guide.y - 21, 4, paneH - 22), {
          align: 'right',
          bg: 'rgba(10,10,10,0.92)',
          border: 'rgba(255,255,255,0.25)',
        });
      }
    }

    /* Shared shape renderer */
    const renderShape = (shape, isPreview = false) => {
      const pts = shape.points || [];
      if (!pts.length) return;

      if (shape.type === 'text') {
        const p = pts[0];
        const xy = toXY(geom, p);
        if (!xy) return;
        // Notes are tied to a point in time and price. Hide them when that
        // point is scrolled out of view instead of pinning them to the edge.
        if (xy.x < -2 || xy.x > paneW + 2 || xy.y < -2 || xy.y > paneH + 2) return;
        drawTextBox(ctx, shape.text, xy.x + 8, xy.y - 8, paneW, paneH);
        drawDot(ctx, xy.x, xy.y, 2.5, true);
        return;
      }

      if (shape.type === 'horizontal') {
        let y = null;
        try {
          y = main.priceToCoordinate(pts[0].price);
        } catch {
          y = null;
        }
        if (y == null || !Number.isFinite(y)) return;
        ctx.save();
        ctx.globalAlpha = isPreview ? 0.75 : 1;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,255,255,0.88)';
        ctx.lineWidth = 1.3;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.moveTo(0, y);
        ctx.lineTo(paneW, y);
        ctx.stroke();
        ctx.restore();
        drawTag(ctx, `S/R ${fmtPrice(pts[0].price, meta)}`, paneW - 6, clamp(y - 23, 4, paneH - 22), {
          align: 'right',
          bg: 'rgba(8,8,8,0.9)',
          border: 'rgba(255,255,255,0.3)',
        });
        return;
      }

      if (shape.type === 'long' || shape.type === 'short') {
        if (pts.length < 2) return;
        const entry = Number(pts[0].price);
        const stop = Number(pts[1].price);
        const risk = Math.abs(entry - stop);
        if (!(risk > 0)) return;
        const isLong = shape.type === 'long';
        const dir = isLong ? 1 : -1;
        const tp = entry + dir * risk * 2;
        const stopPrice = entry - dir * risk;
        const p0 = toXY(geom, pts[0]);
        // Position tools live at their entry bar. Hide them when that bar is
        // outside the visible time or price range.
        if (!p0 || p0.x < -2 || p0.x > paneW + 2 || p0.y < -2 || p0.y > paneH + 2) return;
        let entryY = null;
        let slY = null;
        let tpY = null;
        try {
          entryY = main.priceToCoordinate(entry);
          slY = main.priceToCoordinate(stopPrice);
          tpY = main.priceToCoordinate(tp);
        } catch {
          return;
        }
        const slPips = risk / meta.pipSize;
        const tpPips = slPips * 2;
        const left = p0.x;
        drawPositionBox(ctx, { paneW, paneH }, {
          left,
          right: paneW - 5,
          entryY,
          slY,
          tpY,
          isLong,
          meta,
          entryPrice: entry,
          stopLoss: stopPrice,
          takeProfit: tp,
          slPips,
          tpPips,
          rr: 2,
          title: `${isLong ? 'LONG' : 'SHORT'} · ${fmtPrice(entry, meta)}`,
          preview: isPreview,
        });
        if (p0) drawDot(ctx, p0.x, p0.y, 3, true);
        const p1 = toXY(geom, pts[1]);
        if (p1) drawDot(ctx, p1.x, p1.y, 2.5, false);
        return;
      }

      if (shape.type === 'channel') {
        if (pts.length < 3) return;
        const a = toXY(geom, pts[0]);
        const b = toXY(geom, pts[1]);
        const c = toXY(geom, pts[2]);
        if (!a || !b || !c) return;
        const base = extendFar(a.x, a.y, b.x, b.y, paneW, paneH);
        if (!base) return;
        const parallel = {
          back: { x: c.x - base.ux * (paneW + paneH) * 2, y: c.y - base.uy * (paneW + paneH) * 2 },
          front: { x: c.x + base.ux * (paneW + paneH) * 2, y: c.y + base.uy * (paneW + paneH) * 2 },
        };
        ctx.save();
        if (isPreview) ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.moveTo(base.back.x, base.back.y);
        ctx.lineTo(base.front.x, base.front.y);
        ctx.lineTo(parallel.front.x, parallel.front.y);
        ctx.lineTo(parallel.back.x, parallel.back.y);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,255,255,0.055)';
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,255,255,0.88)';
        ctx.lineWidth = 1.4;
        ctx.moveTo(base.back.x, base.back.y);
        ctx.lineTo(base.front.x, base.front.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,255,255,0.62)';
        ctx.lineWidth = 1.2;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.moveTo(parallel.back.x, parallel.back.y);
        ctx.lineTo(parallel.front.x, parallel.front.y);
        ctx.stroke();
        ctx.restore();
        drawDot(ctx, a.x, a.y, 3, true);
        drawDot(ctx, b.x, b.y, 3, true);
        drawDot(ctx, c.x, c.y, 3, false);
        return;
      }

      if (shape.type === 'rect') {
        if (pts.length < 2) return;
        const a = toXY(geom, pts[0]);
        const b = toXY(geom, pts[1]);
        if (!a || !b) return;
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        if (w < 1 || h < 1) return;
        ctx.save();
        if (isPreview) ctx.globalAlpha = 0.82;
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1.2;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.strokeRect(x + 0.5, y + 0.5, w, h);
        ctx.restore();
        drawDot(ctx, a.x, a.y, 2.5, true);
        drawDot(ctx, b.x, b.y, 2.5, false);
        if (w > 48 && h > 26) {
          drawTag(ctx, 'ZONE', x + 6, y + 6, {
            bg: 'rgba(8,8,8,0.72)',
            border: 'rgba(255,255,255,0.16)',
            color: '#DADADA',
            font: `600 9px ${MONO}`,
            height: 16,
            padX: 5,
          });
        }
        return;
      }

      if (shape.type === 'ray' || shape.type === 'trendline') {
        if (pts.length < 2) return;
        const a = toXY(geom, pts[0]);
        const b = toXY(geom, pts[1]);
        if (!a || !b) return;
        const ext = extendFar(a.x, a.y, b.x, b.y, paneW, paneH);
        if (!ext) return;
        ctx.save();
        if (isPreview) ctx.globalAlpha = 0.8;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.4;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.moveTo(a.x, a.y);
        if (shape.type === 'ray') ctx.lineTo(ext.front.x, ext.front.y);
        else ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
        drawDot(ctx, a.x, a.y, 3, true);
        drawDot(ctx, b.x, b.y, shape.type === 'ray' ? 2.5 : 3, shape.type !== 'ray');
        return;
      }
    };

    /* Saved drawings */
    drawings.forEach((drawing) => renderShape(drawing, false));

    /* Draft preview */
    if (draftPoints.length > 0) {
      const xy = toXY(geom, draftPoints[0]);
      if (xy) drawDot(ctx, xy.x, xy.y, 3, true);
    }
    if (pointer) {
      if ((tool === 'long' || tool === 'short') && draftPoints.length === 1) {
        renderShape({ type: tool, points: [draftPoints[0], pointer] }, true);
      } else if (tool === 'channel') {
        if (draftPoints.length === 1) renderShape({ type: 'trendline', points: [draftPoints[0], pointer] }, true);
        else if (draftPoints.length === 2) renderShape({ type: 'channel', points: [draftPoints[0], draftPoints[1], pointer] }, true);
      } else if (['trendline', 'ray', 'rect'].includes(tool) && draftPoints.length === 1) {
        renderShape({ type: tool, points: [draftPoints[0], pointer] }, true);
      }
    }
    if (draftPoints.length === 2 && tool === 'channel') {
      const xy = toXY(geom, draftPoints[1]);
      if (xy) drawDot(ctx, xy.x, xy.y, 3, true);
    }

    /* Active paper trade */
    if (paperTrade) {
      const tradeMeta = lastMetaRef.current;
      let entryY = null;
      let slY = null;
      let tpY = null;
      try {
        entryY = main.priceToCoordinate(paperTrade.entryPrice);
        slY = main.priceToCoordinate(paperTrade.stopLoss);
        tpY = main.priceToCoordinate(paperTrade.takeProfit);
      } catch {
        entryY = null;
      }
      let entryX = null;
      try {
        entryX = timeScale.timeToCoordinate(paperTrade.entryTime);
      } catch {
        entryX = null;
      }
      const left = entryX == null || !Number.isFinite(entryX) ? Math.max(8, paneW - 230) : entryX;
      let pnlText = '';
      if (Number.isFinite(currentPrice)) {
        const { pnl, pipsMoved } = computePnl({
          direction: paperTrade.direction,
          entryPrice: paperTrade.entryPrice,
          exitPrice: currentPrice,
          lots: paperTrade.lots,
          meta: tradeMeta,
        });
        const pipsLabel = `${pipsMoved >= 0 ? '+' : ''}${fmtPips(pipsMoved)} pips`;
        pnlText = `${fmtSignedUsd(pnl)} · ${pipsLabel}`;
      }
      drawPositionBox(ctx, { paneW, paneH }, {
        left,
        right: paneW - 5,
        entryY,
        slY,
        tpY,
        isLong: paperTrade.direction === 'long',
        meta: tradeMeta,
        entryPrice: paperTrade.entryPrice,
        stopLoss: paperTrade.stopLoss,
        takeProfit: paperTrade.takeProfit,
        slPips: paperTrade.slPips,
        tpPips: paperTrade.tpPips,
        rr: paperTrade.rr,
        title: `${paperTrade.direction === 'long' ? 'LONG' : 'SHORT'} · ${fmtPrice(paperTrade.entryPrice, tradeMeta)}`,
        pnlText,
      });
    }

    ctx.restore();
  };

  drawOverlayRef.current = drawOverlay;

  /* redraw when inputs change */
  useEffect(() => {
    scheduleOverlayRedraw();
  }, [drawings, draftPoints, textDraft, paperTrade, symbolMeta, currentPrice, indicators, resetKey, scheduleOverlayRedraw]);

  /* clear draft state on tool/context changes */
  useEffect(() => {
    setDraftPoints([]);
    setTextDraft(null);
    pointerRef.current = null;
    skipTextCommitRef.current = false;
    scheduleOverlayRedraw();
  }, [tool, symbol, timeframe, scheduleOverlayRedraw]);

  /* Escape cancels the active tool or draft */
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (tool !== 'cursor' || draftPoints.length > 0 || textDraft) {
        skipTextCommitRef.current = true;
        setDraftPoints([]);
        setTextDraft(null);
        pointerRef.current = null;
        if (tool !== 'cursor') onToolChange('cursor');
        scheduleOverlayRedraw();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, draftPoints.length, textDraft, onToolChange, scheduleOverlayRedraw]);

  /* --------------------------- interactions -------------------------- */

  const completeDrawing = (drawing) => {
    const clean = {
      id: createId('d'),
      type: drawing.type,
      points: drawing.points.map((p) => ({ time: Math.round(p.time), price: Number(p.price) })),
    };
    if (drawing.type === 'text') clean.text = drawing.text;
    onAddDrawing(clean);
    if (clean.type === 'long' || clean.type === 'short') {
      const setup = positionSetupFromDrawing(clean, lastMetaRef.current);
      if (setup) onPositionDrawn?.(setup);
    }
    setDraftPoints([]);
    pointerRef.current = null;
    setTextDraft(null);
    onToolChange('cursor');
  };

  const handleOverlayClick = (event) => {
    if (tool === 'cursor' || textDraft) return;
    event.preventDefault();
    event.stopPropagation();
    const geom = getGeom();
    if (!geom) return;
    const anchor = eventToAnchor(geom, event);
    if (!anchor) return;

    if (tool === 'text') {
      const localX = event.clientX - geom.rect.left;
      const localY = event.clientY - geom.rect.top;
      skipTextCommitRef.current = false;
      setDraftPoints([]);
      setTextDraft({
        x: clamp(localX - 4, 4, Math.max(4, geom.paneW - 200)),
        y: clamp(localY - 15, 4, Math.max(4, geom.paneH - 40)),
        time: anchor.time,
        price: anchor.price,
        value: '',
      });
      return;
    }

    if (tool === 'horizontal') {
      completeDrawing({ type: 'horizontal', points: [anchor] });
      return;
    }

    const needed = tool === 'channel' ? 3 : ['trendline', 'ray', 'long', 'short', 'rect'].includes(tool) ? 2 : 0;
    if (!needed) return;
    const nextPoints = [...draftPoints, anchor];
    if (nextPoints.length === 2) {
      const a = toXY(geom, nextPoints[0]);
      const b = toXY(geom, nextPoints[1]);
      const pixelDistance = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 999;
      if (pixelDistance < 4) return;
      if ((tool === 'long' || tool === 'short') && Math.abs(nextPoints[1].price - nextPoints[0].price) <= symbolMeta.tickSize * 2) return;
    }
    if (nextPoints.length >= needed) {
      completeDrawing({ type: tool, points: nextPoints.slice(0, needed) });
    } else {
      setDraftPoints(nextPoints);
    }
  };

  const handleOverlayMove = (event) => {
    if (tool === 'cursor') return;
    const geom = getGeom();
    if (!geom) return;
    const anchor = eventToAnchor(geom, event);
    pointerRef.current = anchor;
    if (tool !== 'cursor') scheduleOverlayRedraw();
  };

  const handleOverlayLeave = () => {
    pointerRef.current = null;
    scheduleOverlayRedraw();
  };

  const commitTextDraft = () => {
    if (skipTextCommitRef.current) {
      skipTextCommitRef.current = false;
      return;
    }
    if (!textDraft) return;
    const text = textDraft.value.trim();
    const draft = textDraft;
    setTextDraft(null);
    if (text) {
      completeDrawing({
        type: 'text',
        points: [{ time: draft.time, price: draft.price }],
        text: text.slice(0, 90),
      });
    }
  };

  /* ----------------------------- legend ------------------------------ */

  const legend = useMemo(() => {
    if (!candles || candles.length === 0) return null;
    const last = candles[candles.length - 1];
    const prev = candles.length > 1 ? candles[candles.length - 2] : null;
    const close = Number.isFinite(currentPrice) ? currentPrice : last.close;
    const high = Math.max(last.high, close);
    const low = Math.min(last.low, close);
    const base = prev ? prev.close : last.open;
    const abs = close - base;
    const pct = base > 0 ? (abs / base) * 100 : 0;

    const chips = [];
    if (indicators.ema20) chips.push({ key: 'ema20', label: 'EMA 20', color: INDICATOR_META.ema20.color, value: lastValue(calcEMA(candles, 20)) });
    if (indicators.ema50) chips.push({ key: 'ema50', label: 'EMA 50', color: INDICATOR_META.ema50.color, value: lastValue(calcEMA(candles, 50)) });
    if (indicators.ema200) chips.push({ key: 'ema200', label: 'EMA 200', color: INDICATOR_META.ema200.color, value: lastValue(calcEMA(candles, 200)) });
    if (indicators.sma20) chips.push({ key: 'sma20', label: 'SMA 20', color: INDICATOR_META.sma20.color, value: lastValue(calcSMA(candles, 20)) });
    if (indicators.volume) chips.push({ key: 'volume', label: 'VOL', color: '#9C9C9C', value: last.volume, volume: true });
    if (indicators.rsi) chips.push({ key: 'rsi', label: 'RSI 14', color: '#DADADA', value: lastValue(calcRSI(candles, 14)), rsi: true });

    return { last, close, high, low, abs, pct, chips };
  }, [candles, currentPrice, indicators]);

  const hint = TOOL_HINTS[tool] || '';
  const showEmpty = !loading && !error && (!candles || candles.length === 0);
  const drawingActive = tool !== 'cursor';

  return (
    <div className="chart-stage" ref={stageRef}>
      <div className="chart-host" ref={chartHostRef} />

      <canvas
        ref={overlayCanvasRef}
        className={`chart-overlay${drawingActive ? ' is-drawing' : ''}${tool === 'text' ? ' is-text' : ''}`}
        onClick={handleOverlayClick}
        onPointerMove={handleOverlayMove}
        onPointerLeave={handleOverlayLeave}
        aria-hidden="true"
      />

      {textDraft ? (
        <input
          className="chart-text-input"
          style={{ left: `${textDraft.x}px`, top: `${textDraft.y}px` }}
          value={textDraft.value}
          autoFocus
          maxLength={90}
          placeholder="Type note, press Enter"
          aria-label="Text note"
          onChange={(event) => setTextDraft((prev) => (prev ? { ...prev, value: event.target.value } : prev))}
          onBlur={commitTextDraft}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              skipTextCommitRef.current = true;
              setTextDraft(null);
              onToolChange('cursor');
            }
          }}
        />
      ) : null}

      {legend ? (
        <div className="chart-legend">
          <div className="legend-row">
            <span className="legend-symbol">{symbol}</span>
            <span className="legend-name">{symbolMeta.name}</span>
            <span className="legend-badge">{symbolMeta.kind}</span>
          </div>
          <div className="legend-row legend-ohlc">
            <span><em>O</em>{fmtPrice(legend.last.open, symbolMeta)}</span>
            <span><em>H</em>{fmtPrice(legend.high, symbolMeta)}</span>
            <span><em>L</em>{fmtPrice(legend.low, symbolMeta)}</span>
            <span className="legend-close"><em>C</em>{fmtPrice(legend.close, symbolMeta)}</span>
            <span className={`legend-change ${legend.abs >= 0 ? 'is-up' : 'is-down'}`}>
              {legend.abs >= 0 ? '+' : ''}{fmtPrice(legend.abs, symbolMeta)} ({fmtPct(legend.pct)})
            </span>
          </div>
          {legend.chips.length ? (
            <div className="legend-row indicator-legend">
              {legend.chips.map((chip) => (
                <span className="indicator-chip" key={chip.key}>
                  <i style={{ background: chip.color }} />
                  {chip.label}
                  <b>
                    {chip.value == null
                      ? '—'
                      : chip.volume
                        ? fmtCompact(chip.value)
                        : chip.rsi
                          ? fmtNumber(chip.value, 1)
                          : fmtPrice(chip.value, symbolMeta)}
                  </b>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="chart-mode-chip">
        <i className={`mode-dot${mode === 'live' ? ' is-live' : ''}`} />
        {mode === 'live' ? 'Live market' : 'Backtest replay'}
      </div>

      {hint ? (
        <div className="chart-hint" role="status">
          {hint}
        </div>
      ) : null}

      {loading ? (
        <div className="chart-state" role="status">
          <Loader2 size={20} className="spin" />
          <strong>Loading candles…</strong>
          <span>{symbol} · {timeframe} · Twelve Data</span>
        </div>
      ) : null}

      {!loading && error ? (
        <div className="chart-state chart-state-error" role="alert">
          <span className="chart-state-icon">
            {!hasKey ? <KeyRound size={18} /> : <CircleAlert size={18} />}
          </span>
          <strong>{!hasKey ? 'Add your Twelve Data API key' : 'Could not load this chart'}</strong>
          <span>{error}</span>
          <div className="chart-state-actions">
            {!hasKey || /key/i.test(error) ? (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenSettings}>
                <KeyRound size={13} /> Open Settings
              </button>
            ) : null}
            <button type="button" className="btn btn-sm" onClick={onRetry}>
              <RefreshCw size={13} /> Try again
            </button>
          </div>
        </div>
      ) : null}

      {showEmpty ? (
        <div className="chart-state" role="status">
          <strong>No candles to show</strong>
          <span>Pick another symbol or timeframe, then try again.</span>
        </div>
      ) : null}
    </div>
  );
}
