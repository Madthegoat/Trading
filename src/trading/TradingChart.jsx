import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import {
  Camera,
  CircleAlert,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Minimize2,
  RefreshCw,
  Trash2,
  Unlock,
} from 'lucide-react';
import { computePnl } from '../utils/calc.js';
import { fmtCompact, fmtNumber, fmtPct, fmtPips, fmtPrice, fmtSignedUsd, roundPrice } from '../utils/format.js';
import {
  calcEMA,
  calcRSI,
  calcSMA,
  createId,
  lastValue,
  positionLevels,
  positionSetupFromDrawing,
} from './market.js';
import { TOOL_HINTS } from './drawingTools.js';
import { INDICATOR_META, ZONE_COLORS } from './config.js';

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

function drawTextBox(ctx, text, x, y, paneW, paneH, rgb = '255,255,255') {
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
  ctx.strokeStyle = `rgba(${rgb},0.34)`;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = `rgb(${rgb})`;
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

function rgbOf(shape, fallback = 'white') {
  const key = shape?.color && ZONE_COLORS[shape.color] ? shape.color : fallback;
  return ZONE_COLORS[key].rgb;
}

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
    opacity = 1,
    accentRgb = '255,255,255',
  } = data;
  const { paneW, paneH } = bounds;
  const x1 = clamp(left, 6, Math.max(6, paneW - 90));
  const x2 = clamp(right, x1 + 40, paneW - 5);
  if (![entryY, slY, tpY].every(Number.isFinite) || x2 - x1 < 24) return;

  ctx.save();
  ctx.globalAlpha = (preview ? 0.85 : 1) * Math.min(1, Math.max(0.25, opacity));

  // Take profit zone (green tint)
  const tpTop = Math.min(entryY, tpY);
  const tpHeight = Math.abs(tpY - entryY);
  if (tpHeight > 1) {
    ctx.fillStyle = 'rgba(35,178,109,0.15)';
    ctx.fillRect(x1, tpTop, x2 - x1, tpHeight);
    ctx.save();
    ctx.strokeStyle = 'rgba(35,178,109,0.72)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x1 + 0.5, tpTop + 0.5, x2 - x1 - 1, tpHeight - 1);
    ctx.restore();
  }

  // Stop loss zone (red tint)
  const slTop = Math.min(entryY, slY);
  const slHeight = Math.abs(slY - entryY);
  if (slHeight > 1) {
    ctx.fillStyle = 'rgba(229,72,77,0.18)';
    ctx.fillRect(x1, slTop, x2 - x1, slHeight);
    hatchRect(ctx, x1, slTop, x2 - x1, slHeight, 8, 'rgba(229,72,77,0.22)');
    ctx.save();
    ctx.strokeStyle = 'rgba(229,72,77,0.72)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x1 + 0.5, slTop + 0.5, x2 - x1 - 1, slHeight - 1);
    ctx.restore();
  }

  // Entry line
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = `rgba(${accentRgb},0.96)`;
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
    border: 'rgba(35,178,109,0.55)',
    color: '#A7F3D0',
  });
  drawTag(ctx, `SL ${fmtPrice(stopLoss, meta)} · -${fmtPips(Math.abs(slPips))} pips`, x1 + 6, slTagY, {
    bg: 'rgba(8,8,8,0.86)',
    border: 'rgba(229,72,77,0.55)',
    color: '#FECACA',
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
  allCandles,
  cursor,
  onSelectCursor,
  selectBarMode,
  magnet,
  rr,
  selectedId,
  onSelectDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onCloneDrawing,
  onToggleLock,
  isFullscreen,
  onToggleFullscreen,
  onToggleMagnet,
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
  const quickBarRef = useRef(null);
  const pointerRef = useRef(null);
  const dragRef = useRef(null);
  const interactionsRef = useRef({});
  const exportBusyRef = useRef(false);

  const [draftPoints, setDraftPoints] = useState([]);
  const [textDraft, setTextDraft] = useState(null);
  const [dragPreview, setDragPreview] = useState(null);
  const skipTextCommitRef = useRef(false);
  const overlayRafRef = useRef(0);
  const overlayFallbackRef = useRef(0);
  const drawOverlayRef = useRef(() => {});
  const lastMetaRef = useRef(symbolMeta);
  const lastCandlesRef = useRef(candles);
  const lastAllCandlesRef = useRef(allCandles || candles || []);
  const lastMagnetRef = useRef(Boolean(magnet));
  const dragPreviewRef = useRef(null);
  const lastResetKeyRef = useRef(null);
  const lastLenRef = useRef(0);
  const lastSeriesCandlesRef = useRef([]);

  lastMetaRef.current = symbolMeta;
  lastCandlesRef.current = candles;
  lastAllCandlesRef.current = allCandles || candles || [];
  lastMagnetRef.current = Boolean(magnet);
  dragPreviewRef.current = dragPreview;

  const shownDrawings = dragPreview ? drawings.map((item) => (item.id === dragPreview.id ? dragPreview : item)) : drawings;
  const selectedDrawing = shownDrawings.find((item) => item.id === selectedId) || null;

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
      lastSeriesCandlesRef.current = [];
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
    const prevSeries = lastSeriesCandlesRef.current || [];
    const curLast = candles[candles.length - 1];
    const prevLastBar = prevSeries[prevSeries.length - 1];
    const sameStart = prevSeries.length > 0 && candles.length > 0 && prevSeries[0].time === candles[0].time;
    const tailOnly =
      !isReset && prevSeries.length === candles.length && sameStart && prevLastBar?.time === curLast.time;
    const appendedOne =
      !isReset &&
      prevSeries.length > 0 &&
      candles.length === prevSeries.length + 1 &&
      sameStart &&
      curLast.time >= prevLastBar.time;

    try {
      if (tailOnly || appendedOne) main.update(curLast);
      else main.setData(candles);
    } catch {
      /* ignore */
    }
    lastSeriesCandlesRef.current = candles;

    const last = candles.length - 1;
    const price = Number.isFinite(currentPrice) ? currentPrice : candles[last].close;
    updatePriceLine(price);

    try {
      if (isReset || !prevRange) {
        const span = Math.min(DEFAULT_VISIBLE, Math.max(8, candles.length + RIGHT_OFFSET - 2));
        if (mode === 'backtest') {
          // In Backtest the last visible bar is the replay cut. Center the
          // view on it so switching timeframes shows the same moment.
          const leftPad = Math.round(span * 0.62);
          timeScale.setVisibleLogicalRange({ from: last - leftPad, to: last + (span - leftPad) });
        } else {
          timeScale.setVisibleLogicalRange({ from: last + RIGHT_OFFSET - span, to: last + RIGHT_OFFSET });
        }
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

  /* --------------------------- overlay helpers ----------------------- */

  const timeToX = (geom, time) => {
    try {
      const x = geom.timeScale.timeToCoordinate(time);
      return x == null || !Number.isFinite(x) ? null : x;
    } catch {
      return null;
    }
  };

  const priceToY = (geom, price) => {
    try {
      const y = geom.main.priceToCoordinate(price);
      return y == null || !Number.isFinite(y) ? null : y;
    } catch {
      return null;
    }
  };

  const toXY = (geom, point) => {
    if (!point) return null;
    // A stored drawing can come from another timeframe, where its Unix
    // timestamp is not an exact bar time on this chart. Use the nearest bar.
    const x = timeToX(geom, mapTimeToActiveBar(point.time));
    const y = priceToY(geom, point.price);
    if (x == null || y == null) return null;
    return { x, y };
  };

  const findBarIndex = (time) => {
    const list = lastAllCandlesRef.current || [];
    let lo = 0;
    let hi = list.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const t = list[mid].time;
      if (t === time) return mid;
      if (t < time) lo = mid + 1;
      else hi = mid - 1;
    }
    return -1;
  };

  const nearestBarIndexForTime = (time) => {
    const list = lastAllCandlesRef.current || [];
    if (!list.length) return -1;
    const target = Number(time);
    if (!Number.isFinite(target)) return 0;
    const exact = findBarIndex(target);
    if (exact >= 0) return exact;
    if (target <= list[0].time) return 0;
    if (target >= list[list.length - 1].time) return list.length - 1;
    let lo = 0;
    let hi = list.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].time < target) lo = mid + 1;
      else hi = mid;
    }
    const prev = Math.max(0, lo - 1);
    return Math.abs(list[lo].time - target) < Math.abs(list[prev].time - target) ? lo : prev;
  };

  const mapTimeToActiveBar = (time) => {
    const list = lastAllCandlesRef.current || [];
    if (!list.length || !Number.isFinite(Number(time))) return time;
    if (findBarIndex(Number(time)) >= 0) return time;
    const idx = nearestBarIndexForTime(time);
    return idx >= 0 ? list[idx].time : time;
  };

  const barTimeByIndex = (idx) => {
    const list = lastAllCandlesRef.current || [];
    if (!list.length) return null;
    return list[clamp(idx, 0, list.length - 1)].time;
  };

  const barIndexAtX = (geom, x) => {
    const list = lastAllCandlesRef.current || [];
    if (!list.length) return 0;
    let logical = null;
    try {
      logical = geom.timeScale.coordinateToLogical(x);
    } catch {
      logical = null;
    }
    if (logical == null || !Number.isFinite(logical)) return 0;
    return clamp(Math.round(logical), 0, list.length - 1);
  };

  const xyToAnchor = (geom, localX, localY, useMagnet = false) => {
    if (localX < 0 || localY < 0 || localX > geom.paneW - 1 || localY > geom.paneH - 1) return null;
    let time = null;
    let rawPrice = null;
    try {
      time = geom.timeScale.coordinateToTime(localX);
      rawPrice = geom.main.coordinateToPrice(localY);
    } catch {
      time = null;
      rawPrice = null;
    }
    if (time == null || !Number.isFinite(time)) {
      // The x position can sit in the empty space past the last bar.
      // Use the nearest candle time so drags still work there.
      const list = lastAllCandlesRef.current || [];
      if (list.length) time = list[barIndexAtX(geom, localX)].time;
    }
    if (typeof time !== 'number' || !Number.isFinite(time)) return null;
    if (rawPrice == null || !Number.isFinite(Number(rawPrice))) return null;
    const meta = lastMetaRef.current;
    let price = roundPrice(Number(rawPrice), meta);
    if (!(price > 0)) return null;
    if (useMagnet) {
      const list = lastAllCandlesRef.current || [];
      if (list.length) {
        const candle = list[barIndexAtX(geom, localX)];
        if (candle) {
          let best = price;
          let bestDiff = Infinity;
          [candle.open, candle.high, candle.low, candle.close].forEach((value) => {
            if (!Number.isFinite(value)) return;
            const diff = Math.abs(value - price);
            if (diff < bestDiff) {
              bestDiff = diff;
              best = value;
            }
          });
          price = roundPrice(best, meta);
          time = candle.time;
        }
      }
    }
    return { time: Math.round(time), price };
  };

  const eventToAnchor = (geom, event, { snap = lastMagnetRef.current } = {}) => {
    const localX = event.clientX - geom.rect.left;
    const localY = event.clientY - geom.rect.top;
    return xyToAnchor(geom, localX, localY, snap);
  };

  const getPositionLayout = (geom, shape) => {
    const meta = lastMetaRef.current;
    const levels = positionLevels(shape, meta);
    if (!levels) return null;
    const origin = toXY(geom, shape.points[0]);
    if (!origin) return null;
    const entryY = priceToY(geom, levels.entryPrice);
    const slY = priceToY(geom, levels.stopLoss);
    const tpY = priceToY(geom, levels.takeProfit);
    if (entryY == null || slY == null || tpY == null) return null;
    const list = lastAllCandlesRef.current || [];
    let endTime = shape.points[2]?.time;
    if (endTime == null) {
      const idx = nearestBarIndexForTime(shape.points[0].time);
      if (idx >= 0 && list.length) {
        endTime = list[clamp(idx + 40, 0, list.length - 1)].time;
      }
    }
    let x2 = endTime != null ? timeToX(geom, mapTimeToActiveBar(endTime)) : null;
    if (x2 == null) {
      let spacing = 8;
      try {
        spacing = geom.timeScale.options().barSpacing || 8;
      } catch {
        spacing = 8;
      }
      x2 = origin.x + 40 * spacing;
    }
    const x1 = origin.x;
    return {
      levels,
      x1,
      x2: Math.max(x1 + 14, x2),
      endTime,
      entryY,
      slY,
      tpY,
      isLong: levels.isLong,
    };
  };

  const getHandles = (geom, shape) => {
    const out = [];
    if (!shape) return out;
    if (shape.type === 'long' || shape.type === 'short') {
      const lay = getPositionLayout(geom, shape);
      if (!lay) return out;
      out.push({ id: 'entry', x: lay.x2, y: lay.entryY, cursor: 'ns-resize' });
      out.push({ id: 'sl', x: lay.x2, y: lay.slY, cursor: 'ns-resize' });
      out.push({ id: 'tp', x: lay.x2, y: lay.tpY, cursor: 'ns-resize' });
      out.push({ id: 'left', x: lay.x1, y: lay.entryY, cursor: 'ew-resize' });
      out.push({ id: 'right', x: lay.x2, y: (lay.entryY + lay.slY) / 2, cursor: 'ew-resize' });
      return out;
    }
    if (shape.type === 'rect') {
      if (shape.points.length < 2) return out;
      const a = toXY(geom, shape.points[0]);
      const b = toXY(geom, shape.points[1]);
      if (!a || !b) return out;
      const left = Math.min(a.x, b.x);
      const right = Math.max(a.x, b.x);
      const top = Math.min(a.y, b.y);
      const bottom = Math.max(a.y, b.y);
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      out.push({ id: 'nw', x: left, y: top, cursor: 'nwse-resize' });
      out.push({ id: 'ne', x: right, y: top, cursor: 'nesw-resize' });
      out.push({ id: 'sw', x: left, y: bottom, cursor: 'nesw-resize' });
      out.push({ id: 'se', x: right, y: bottom, cursor: 'nwse-resize' });
      out.push({ id: 'n', x: cx, y: top, cursor: 'ns-resize' });
      out.push({ id: 's', x: cx, y: bottom, cursor: 'ns-resize' });
      out.push({ id: 'w', x: left, y: cy, cursor: 'ew-resize' });
      out.push({ id: 'e', x: right, y: cy, cursor: 'ew-resize' });
      return out;
    }
    if (shape.type === 'horizontal') {
      const y = priceToY(geom, shape.points[0]?.price);
      if (y == null) return out;
      out.push({ id: 'line', x: Math.max(10, geom.paneW - 16), y, cursor: 'ns-resize' });
      return out;
    }
    if (shape.type === 'trendline' || shape.type === 'ray' || shape.type === 'channel') {
      shape.points.forEach((point, index) => {
        const xy = toXY(geom, point);
        if (xy) out.push({ id: `p${index}`, x: xy.x, y: xy.y, cursor: 'move' });
      });
      return out;
    }
    if (shape.type === 'text') {
      const xy = toXY(geom, shape.points[0]);
      if (xy) out.push({ id: 'p0', x: xy.x, y: xy.y, cursor: 'move' });
    }
    return out;
  };

  const pointSegmentDistance = (px, py, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 0.0001) return Math.hypot(px - ax, py - ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  };

  const hitTestShape = (geom, shape, px, py) => {
    if (!shape || !Array.isArray(shape.points) || !shape.points.length) return false;
    const pts = shape.points;
    if (shape.type === 'horizontal') {
      const y = priceToY(geom, pts[0].price);
      return y != null && Math.abs(py - y) <= 6;
    }
    if (shape.type === 'long' || shape.type === 'short') {
      const lay = getPositionLayout(geom, shape);
      if (!lay) return false;
      const xMin = Math.min(lay.x1, lay.x2) - 5;
      const xMax = Math.max(lay.x1, lay.x2) + 5;
      const yMin = Math.min(lay.entryY, lay.slY, lay.tpY) - 6;
      const yMax = Math.max(lay.entryY, lay.slY, lay.tpY) + 6;
      return px >= xMin && px <= xMax && py >= yMin && py <= yMax;
    }
    if (shape.type === 'rect') {
      if (pts.length < 2) return false;
      const a = toXY(geom, pts[0]);
      const b = toXY(geom, pts[1]);
      if (!a || !b) return false;
      const xMin = Math.min(a.x, b.x) - 5;
      const xMax = Math.max(a.x, b.x) + 5;
      const yMin = Math.min(a.y, b.y) - 5;
      const yMax = Math.max(a.y, b.y) + 5;
      return px >= xMin && px <= xMax && py >= yMin && py <= yMax;
    }
    if (shape.type === 'text') {
      const p = toXY(geom, pts[0]);
      if (!p) return false;
      const w = clamp(56 + String(shape.text || '').length * 6.2, 80, 200);
      return px >= p.x - 4 && px <= p.x + w && py >= p.y - 24 && py <= p.y + 28;
    }
    if (shape.type === 'trendline' || shape.type === 'ray' || shape.type === 'channel') {
      if (pts.length < 2) return false;
      const a = toXY(geom, pts[0]);
      const b = toXY(geom, pts[1]);
      if (!a || !b) return false;
      if (shape.type === 'channel') {
        if (pts.length < 3) return false;
        const c = toXY(geom, pts[2]);
        if (!c) return false;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.001) return false;
        const ux = dx / len;
        const uy = dy / len;
        const far = 100000;
        const dBase = pointSegmentDistance(px, py, a.x - ux * far, a.y - uy * far, a.x + ux * far, a.y + uy * far);
        const dPar = pointSegmentDistance(px, py, c.x - ux * far, c.y - uy * far, c.x + ux * far, c.y + uy * far);
        const dSideA = pointSegmentDistance(px, py, a.x, a.y, c.x, c.y);
        const dB = { x: b.x + (c.x - a.x), y: b.y + (c.y - a.y) };
        const dSideB = pointSegmentDistance(px, py, b.x, b.y, dB.x, dB.y);
        return Math.min(dBase, dPar, dSideA, dSideB) <= 7;
      }
      if (shape.type === 'ray') {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 0.001) return Math.hypot(px - a.x, py - a.y) <= 7;
        const t = Math.max(0, ((px - a.x) * dx + (py - a.y) * dy) / lenSq);
        return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy)) <= 7;
      }
      return pointSegmentDistance(px, py, a.x, a.y, b.x, b.y) <= 7;
    }
    return false;
  };

  const hitTestDrawing = (geom, px, py) => {
    for (let i = shownDrawings.length - 1; i >= 0; i -= 1) {
      if (hitTestShape(geom, shownDrawings[i], px, py)) return shownDrawings[i];
    }
    return null;
  };

  const getShapeBounds = (geom, shape) => {
    if (!shape) return null;
    if (shape.type === 'long' || shape.type === 'short') {
      const lay = getPositionLayout(geom, shape);
      if (!lay) return null;
      return {
        x1: Math.min(lay.x1, lay.x2),
        x2: Math.max(lay.x1, lay.x2),
        y1: Math.min(lay.entryY, lay.slY, lay.tpY),
        y2: Math.max(lay.entryY, lay.slY, lay.tpY),
      };
    }
    if (shape.type === 'horizontal') {
      const y = priceToY(geom, shape.points[0]?.price);
      if (y == null) return null;
      return { x1: geom.paneW - 180, x2: geom.paneW - 10, y1: y - 6, y2: y + 6 };
    }
    if (shape.type === 'text') {
      const p = toXY(geom, shape.points[0]);
      if (!p) return null;
      return { x1: p.x, x2: p.x + 180, y1: p.y - 10, y2: p.y + 36 };
    }
    const pts = shape.points.map((p) => toXY(geom, p)).filter(Boolean);
    if (!pts.length) return null;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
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
      const rgb = rgbOf(shape, shape.type === 'rect' ? 'gray' : 'white');
      const baseAlpha = shape.locked ? 0.5 : 0.9;
      const stroke = `rgba(${rgb},${isPreview ? 0.72 : baseAlpha})`;

      if (shape.type === 'text') {
        const p = pts[0];
        const xy = toXY(geom, p);
        if (!xy) return;
        // Notes are tied to a point in time and price. Hide them when that
        // point is scrolled out of view instead of pinning them to the edge.
        if (xy.x < -2 || xy.x > paneW + 2 || xy.y < -2 || xy.y > paneH + 2) return;
        drawTextBox(ctx, shape.text, xy.x + 8, xy.y - 8, paneW, paneH, rgb);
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
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.3;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.moveTo(0, y);
        ctx.lineTo(paneW, y);
        ctx.stroke();
        ctx.restore();
        drawTag(ctx, `S/R ${fmtPrice(pts[0].price, meta)}`, paneW - 6, clamp(y - 23, 4, paneH - 22), {
          align: 'right',
          bg: 'rgba(8,8,8,0.9)',
          border: `rgba(${rgb},0.45)`,
        });
        return;
      }

      if (shape.type === 'long' || shape.type === 'short') {
        if (pts.length < 2) return;
        const lay = getPositionLayout(geom, shape);
        if (!lay) return;
        const p0 = toXY(geom, pts[0]);
        // Position tools live at their entry bar. Hide them when that bar is
        // outside the visible time or price range.
        if (!p0 || p0.x < -2 || p0.x > paneW + 2 || p0.y < -2 || p0.y > paneH + 2) return;
        drawPositionBox(ctx, { paneW, paneH }, {
          left: lay.x1,
          right: lay.x2,
          entryY: lay.entryY,
          slY: lay.slY,
          tpY: lay.tpY,
          isLong: lay.isLong,
          meta,
          entryPrice: lay.levels.entryPrice,
          stopLoss: lay.levels.stopLoss,
          takeProfit: lay.levels.takeProfit,
          slPips: lay.levels.slPips,
          tpPips: lay.levels.tpPips,
          rr: lay.levels.rr,
          title: `${lay.isLong ? 'LONG' : 'SHORT'} · ${fmtPrice(lay.levels.entryPrice, meta)}`,
          preview: isPreview,
          opacity: Number.isFinite(shape.opacity) ? shape.opacity : 1,
          accentRgb: rgbOf(shape, 'white'),
        });
        drawDot(ctx, p0.x, p0.y, 3, true);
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
        ctx.fillStyle = `rgba(${rgb},0.06)`;
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.4;
        ctx.moveTo(base.back.x, base.back.y);
        ctx.lineTo(base.front.x, base.front.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = `rgba(${rgb},${isPreview ? 0.55 : 0.62})`;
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
        const alpha = Number.isFinite(shape.opacity) ? shape.opacity : 0.14;
        ctx.save();
        if (isPreview) ctx.globalAlpha = 0.82;
        ctx.fillStyle = `rgba(${rgb},${alpha})`;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = `rgba(${rgb},${isPreview ? 0.7 : shape.locked ? 0.45 : 0.85})`;
        ctx.lineWidth = 1.2;
        if (isPreview) ctx.setLineDash([5, 4]);
        ctx.strokeRect(x + 0.5, y + 0.5, w, h);
        ctx.restore();
        drawDot(ctx, a.x, a.y, 2.5, true);
        drawDot(ctx, b.x, b.y, 2.5, false);
        if (w > 48 && h > 26) {
          const zoneKey = shape.color && ZONE_COLORS[shape.color] ? shape.color : 'gray';
          drawTag(ctx, ZONE_COLORS[zoneKey].label.toUpperCase(), x + 6, y + 6, {
            bg: 'rgba(8,8,8,0.72)',
            border: `rgba(${rgb},0.4)`,
            color: ZONE_COLORS[zoneKey].hex,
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
        ctx.strokeStyle = stroke;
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
    shownDrawings.forEach((drawing) => {
      renderShape(drawing, false);
    });

    /* Draft preview */
    if (draftPoints.length > 0) {
      const xy = toXY(geom, draftPoints[0]);
      if (xy) drawDot(ctx, xy.x, xy.y, 3, true);
    }
    if (pointer) {
      if ((tool === 'long' || tool === 'short') && draftPoints.length === 1) {
        renderShape({ type: tool, points: [draftPoints[0], pointer], rr }, true);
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

    /* Selected drawing outline and resize handles */
    if (selectedDrawing) {
      const b = getShapeBounds(geom, selectedDrawing);
      if (b && b.x2 > -20 && b.x1 < paneW + 20 && b.y2 > -20 && b.y1 < paneH + 20) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.62)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(b.x1 - 4, b.y1 - 4, Math.max(6, b.x2 - b.x1 + 8), Math.max(6, b.y2 - b.y1 + 8));
        ctx.restore();
        if (!selectedDrawing.locked) {
          getHandles(geom, selectedDrawing).forEach((handle) => {
            ctx.save();
            ctx.fillStyle = '#0A0A0A';
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.4;
            roundRect(ctx, handle.x - 4, handle.y - 4, 8, 8, 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          });
        }
      }
    }

    /* Bar replay select-bar cut line */
    if (selectBarMode) {
      const list = lastAllCandlesRef.current || [];
      const pointerAnchor = pointer || null;
      const cutAnchor = pointerAnchor || (cursor != null ? { time: barTimeByIndex(cursor) } : null);
      const cutX = cutAnchor && cutAnchor.time != null ? timeToX(geom, cutAnchor.time) : null;
      if (cutX != null && Number.isFinite(cutX) && cutX >= 0 && cutX <= paneW) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.shadowColor = 'rgba(255,255,255,0.45)';
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(cutX, 0);
        ctx.lineTo(cutX, paneH);
        ctx.stroke();
        ctx.restore();
        if (pointerAnchor) {
          dashedLine(ctx, 0, clamp(toXY(geom, pointerAnchor)?.y ?? 0, 0, paneH), paneW, clamp(toXY(geom, pointerAnchor)?.y ?? 0, 0, paneH), 'rgba(255,255,255,0.16)', [3, 4]);
        }
        const cutIdx = pointerAnchor ? barIndexAtX(geom, cutX) : clamp(Number(cursor) || 0, 0, Math.max(0, list.length - 1));
        drawTag(ctx, `CUT · BAR ${Math.min(cutIdx + 1, list.length || cutIdx + 1)} / ${list.length || '—'}`, clamp(cutX - 54, 6, Math.max(6, paneW - 126)), 34, {
          bg: '#FFFFFF',
          border: '#FFFFFF',
          color: '#000000',
          font: `700 9px ${MONO}`,
          height: 18,
        });
      }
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

    /* Price-axis tags for position tools and the active trade */
    const axisW = Math.max(0, cssW - paneW);
    if (axisW > 30) {
      const axisTags = [];
      const addAxisTags = (levels) => {
        if (!levels) return;
        const slYTag = priceToY(geom, levels.stopLoss);
        const entryYTag = priceToY(geom, levels.entryPrice);
        const tpYTag = priceToY(geom, levels.takeProfit);
        if (slYTag == null || entryYTag == null || tpYTag == null) return;
        axisTags.push({ y: slYTag, text: `SL ${fmtPrice(levels.stopLoss, meta)}`, bg: '#D95055', fg: '#FFFFFF', border: null });
        axisTags.push({ y: entryYTag, text: fmtPrice(levels.entryPrice, meta), bg: '#050505', fg: '#FFFFFF', border: 'rgba(255,255,255,0.85)' });
        axisTags.push({ y: tpYTag, text: `TP ${fmtPrice(levels.takeProfit, meta)}`, bg: '#2AB679', fg: '#FFFFFF', border: null });
      };
      shownDrawings.forEach((drawing) => {
        if (drawing.type !== 'long' && drawing.type !== 'short') return;
        const lay = getPositionLayout(geom, drawing);
        if (!lay) return;
        const p0 = toXY(geom, drawing.points[0]);
        if (!p0 || p0.x < -2 || p0.x > paneW + 2) return;
        addAxisTags(lay.levels);
      });
      if (paperTrade) {
        addAxisTags({
          entryPrice: paperTrade.entryPrice,
          stopLoss: paperTrade.stopLoss,
          takeProfit: paperTrade.takeProfit,
        });
      }
      if (axisTags.length) {
        axisTags.sort((a, b) => a.y - b.y);
        let lastY = -Infinity;
        axisTags.forEach((tag) => {
          tag.y = Math.max(clamp(tag.y, 10, paneH - 10), lastY + 17);
          lastY = tag.y;
        });
        const overflow = lastY - (paneH - 10);
        if (overflow > 0) axisTags.forEach((tag) => { tag.y -= overflow; });
        axisTags.forEach((tag) => {
          ctx.save();
          ctx.beginPath();
          ctx.rect(paneW + 1, clamp(tag.y, 9, paneH - 9) - 8, axisW - 2, 16);
          ctx.clip();
          roundRect(ctx, paneW + 2, tag.y - 8, axisW - 4, 16, 3);
          ctx.fillStyle = tag.bg;
          ctx.fill();
          if (tag.border) {
            ctx.strokeStyle = tag.border;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
          ctx.fillStyle = tag.fg;
          ctx.font = `700 9px ${MONO}`;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(tag.text, paneW + 6, tag.y + 0.5);
          ctx.restore();
        });
      }
    }

    /* Floating quick-action bar position */
    const quickBar = quickBarRef.current;
    if (quickBar) {
      if (selectedDrawing) {
        const b = getShapeBounds(geom, selectedDrawing);
        if (b) {
          const barWidth = 292;
          const left = clamp((b.x1 + b.x2) / 2 - barWidth / 2, 8, Math.max(8, paneW - barWidth - 8));
          const top = clamp(Math.min(b.y1, b.y2) - 46, 8, Math.max(8, paneH - 44));
          quickBar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
          quickBar.style.visibility = 'visible';
        } else {
          quickBar.style.visibility = 'hidden';
        }
      } else {
        quickBar.style.visibility = 'hidden';
      }
    }
  };

  drawOverlayRef.current = drawOverlay;

  /* redraw when inputs change */
  useEffect(() => {
    scheduleOverlayRedraw();
  }, [
    drawings,
    dragPreview,
    selectedId,
    selectBarMode,
    cursor,
    rr,
    paperTrade,
    symbolMeta,
    currentPrice,
    indicators,
    resetKey,
    scheduleOverlayRedraw,
  ]);

  /* clear draft state on tool/context changes */
  useEffect(() => {
    setDraftPoints([]);
    setTextDraft(null);
    pointerRef.current = null;
    dragRef.current = null;
    setDragPreview(null);
    skipTextCommitRef.current = false;
    if (stageRef.current) stageRef.current.style.cursor = '';
    const timer = window.setTimeout(scheduleOverlayRedraw, 0);
    return () => window.clearTimeout(timer);
  }, [tool, symbol, timeframe, scheduleOverlayRedraw]);

  /* Escape cancels the active tool, draft or selection */
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
      if (tool !== 'cursor' || draftPoints.length > 0 || textDraft || selectedId) {
        skipTextCommitRef.current = true;
        setDraftPoints([]);
        setTextDraft(null);
        pointerRef.current = null;
        if (tool !== 'cursor') onToolChange('cursor');
        if (selectedId) onSelectDrawing?.(null);
        scheduleOverlayRedraw();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool, draftPoints.length, textDraft, selectedId, onToolChange, onSelectDrawing, scheduleOverlayRedraw]);

  /* --------------------------- interactions -------------------------- */

  const cloneShape = (shape) => ({
    ...shape,
    points: (shape.points || []).map((p) => ({ time: p.time, price: p.price })),
  });

  const completeDrawing = (drawing) => {
    const clean = {
      id: createId('d'),
      type: drawing.type,
      points: drawing.points.map((p) => ({ time: Math.round(p.time), price: Number(p.price) })),
    };
    if (typeof timeframe === 'string' && timeframe) clean.timeframe = timeframe;
    if (drawing.type === 'text') clean.text = drawing.text;
    if (drawing.type === 'long' || drawing.type === 'short') {
      const entry = clean.points[0];
      const stop = clean.points[1];
      const idx = nearestBarIndexForTime(entry.time);
      const endIdx = idx >= 0 ? idx + 40 : -1;
      const endTime = endIdx >= 0 ? barTimeByIndex(endIdx) : null;
      clean.rr = Number.isFinite(Number(rr)) && Number(rr) > 0 ? Number(rr) : 2;
      clean.points = [entry, stop, { time: endTime ?? Math.round(entry.time + 3600), price: entry.price }];
    }
    if (drawing.type === 'rect') {
      clean.color = 'gray';
      clean.opacity = 0.14;
    }
    onAddDrawing(clean);
    if (clean.type === 'long' || clean.type === 'short') {
      const setup = positionSetupFromDrawing(clean, lastMetaRef.current);
      if (setup) onPositionDrawn?.(setup);
    }
    setDraftPoints([]);
    pointerRef.current = null;
    setTextDraft(null);
    onSelectDrawing?.(clean.id);
    onToolChange('cursor');
  };

  const handleOverlayClick = (event) => {
    if (selectBarMode) {
      event.preventDefault();
      event.stopPropagation();
      const geom = getGeom();
      if (!geom) return;
      const localX = event.clientX - geom.rect.left;
      if (localX < 0 || localX > geom.paneW) return;
      const idx = barIndexAtX(geom, localX);
      pointerRef.current = null;
      onSelectCursor?.(idx);
      return;
    }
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
        y: clamp(localY - 15, 4, Math.max(12, geom.paneH - 40)),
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
    if (tool === 'cursor' && !selectBarMode) return;
    const geom = getGeom();
    if (!geom) return;
    if (selectBarMode) {
      const localX = event.clientX - geom.rect.left;
      const localY = event.clientY - geom.rect.top;
      if (localX < 0 || localX > geom.paneW || localY < 0 || localY > geom.paneH) {
        pointerRef.current = null;
        scheduleOverlayRedraw();
        return;
      }
      const idx = barIndexAtX(geom, localX);
      const t = barTimeByIndex(idx);
      let p = 0;
      try {
        p = Number(geom.main.coordinateToPrice(localY));
      } catch {
        p = 0;
      }
      pointerRef.current = t != null ? { time: t, price: Number.isFinite(p) ? p : 0 } : null;
      scheduleOverlayRedraw();
      return;
    }
    const anchor = eventToAnchor(geom, event);
    pointerRef.current = anchor;
    scheduleOverlayRedraw();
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

  /* ---------------------- select / drag / resize --------------------- */

  const applyDrag = (geom, drag, event) => {
    const meta = lastMetaRef.current;
    const tick = meta.tickSize || 0.00001;
    const list = lastAllCandlesRef.current || [];
    const curX = event.clientX - geom.rect.left;
    const curY = event.clientY - geom.rect.top;
    const next = cloneShape(drag.origin);

    const timeShifted = (time, shift) => {
      if (!list.length) return time;
      const idx = nearestBarIndexForTime(time);
      if (idx < 0) return time;
      if (!shift) return mapTimeToActiveBar(time);
      return list[clamp(idx + shift, 0, list.length - 1)].time;
    };

    if (drag.mode === 'move') {
      let startPrice = null;
      let curPrice = null;
      try {
        startPrice = Number(geom.main.coordinateToPrice(drag.startY));
        curPrice = Number(geom.main.coordinateToPrice(curY));
      } catch {
        return null;
      }
      if (!Number.isFinite(startPrice) || !Number.isFinite(curPrice)) return null;
      let dPrice = curPrice - startPrice;
      const minPrice = Math.min(...next.points.map((p) => p.price));
      if (minPrice + dPrice <= tick) dPrice = tick - minPrice;
      const shift = barIndexAtX(geom, curX) - barIndexAtX(geom, drag.startX);
      next.points = next.points.map((p) => ({
        time: timeShifted(p.time, shift),
        price: roundPrice(Math.max(tick, p.price + dPrice), meta),
      }));
      if (next.type === 'long' || next.type === 'short') {
        if (next.points[2]) next.points[2].price = next.points[0].price;
      }
      return next;
    }

    const anchor = xyToAnchor(geom, curX, curY, lastMagnetRef.current);
    if (!anchor) return null;
    const handleId = drag.handleId;

    if (next.type === 'long' || next.type === 'short') {
      const origin = drag.origin;
      const levels = positionLevels(origin, meta);
      if (!levels) return null;
      const entry = levels.entryPrice;
      const stop = levels.stopLoss;
      const isLong = levels.isLong;
      const gap = Math.max(tick * 2, meta.pipSize * 0.05);
      if (handleId === 'sl') {
        let p = anchor.price;
        if (isLong && p > entry - gap) p = entry - gap;
        if (!isLong && p < entry + gap) p = entry + gap;
        next.points[1] = { ...next.points[1], price: roundPrice(p, meta) };
      } else if (handleId === 'entry') {
        const d = anchor.price - entry;
        const nEntry = entry + d;
        const nStop = stop + d;
        if (nStop <= tick || nEntry <= tick) return null;
        next.points[0] = { ...next.points[0], price: roundPrice(nEntry, meta) };
        next.points[1] = { ...next.points[1], price: roundPrice(nStop, meta) };
        if (next.points[2]) next.points[2].price = roundPrice(nEntry, meta);
      } else if (handleId === 'tp') {
        let p = anchor.price;
        if (isLong && p < entry + gap) p = entry + gap;
        if (!isLong && p > entry - gap) p = entry - gap;
        const risk = Math.abs(entry - stop);
        if (!(risk > 0)) return null;
        next.rr = Math.round(clamp(Math.abs(p - entry) / risk, 0.1, 100) * 100) / 100;
      } else if (handleId === 'left' || handleId === 'right') {
        const idxAtCursor = barIndexAtX(geom, curX);
        if (handleId === 'left') {
          const endTime = origin.points[2]?.time;
          const endIdx = endTime != null ? nearestBarIndexForTime(endTime) : -1;
          const maxIdx = endIdx >= 0 ? endIdx - 2 : idxAtCursor;
          const idx = Math.min(idxAtCursor, maxIdx);
          const t = barTimeByIndex(idx);
          if (t != null) {
            next.points[0] = { ...next.points[0], time: t };
            next.points[1] = { ...next.points[1], time: t };
          }
        } else {
          const entryIdx = nearestBarIndexForTime(origin.points[0].time);
          const minIdx = entryIdx >= 0 ? entryIdx + 2 : idxAtCursor;
          const idx = Math.max(idxAtCursor, minIdx);
          const t = barTimeByIndex(idx);
          if (t != null) {
            next.points[2] = { time: t, price: entry };
          }
        }
      }
      return next;
    }

    if (next.type === 'rect') {
      const o = drag.origin.points;
      if (o.length < 2) return null;
      const tMin = Math.min(o[0].time, o[1].time);
      const tMax = Math.max(o[0].time, o[1].time);
      const pMin = Math.min(o[0].price, o[1].price);
      const pMax = Math.max(o[0].price, o[1].price);
      const leftIdx = o[0].time <= o[1].time ? 0 : 1;
      const rightIdx = 1 - leftIdx;
      const topIdx = o[0].price >= o[1].price ? 0 : 1;
      const bottomIdx = 1 - topIdx;
      if (handleId.includes('w')) {
        const rightIdxBar = nearestBarIndexForTime(tMax);
        const curIdx = barIndexAtX(geom, curX);
        const idx = rightIdxBar >= 0 ? Math.min(curIdx, rightIdxBar - 1) : curIdx;
        const t = barTimeByIndex(Math.max(0, idx));
        if (t != null) next.points[leftIdx] = { ...next.points[leftIdx], time: t };
      }
      if (handleId.includes('e')) {
        const leftIdxBar = nearestBarIndexForTime(tMin);
        const curIdx = barIndexAtX(geom, curX);
        const idx = leftIdxBar >= 0 ? Math.max(curIdx, leftIdxBar + 1) : curIdx;
        const t = barTimeByIndex(idx);
        if (t != null) next.points[rightIdx] = { ...next.points[rightIdx], time: t };
      }
      if (handleId.includes('n')) {
        const p = Math.max(anchor.price, pMin + tick);
        next.points[topIdx] = { ...next.points[topIdx], price: roundPrice(p, meta) };
      }
      if (handleId.includes('s')) {
        const p = Math.max(tick, Math.min(anchor.price, pMax - tick));
        next.points[bottomIdx] = { ...next.points[bottomIdx], price: roundPrice(p, meta) };
      }
      return next;
    }

    if (next.type === 'horizontal') {
      next.points[0] = { ...next.points[0], price: anchor.price };
      return next;
    }

    const pointMatch = /^p(\d+)$/.exec(handleId || '');
    if (pointMatch) {
      const idx = Number(pointMatch[1]);
      if (next.points[idx]) next.points[idx] = { time: anchor.time, price: anchor.price };
      return next;
    }
    return null;
  };

  const onStagePointerDown = (event) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target && target.closest && target.closest('.drawing-quickbar, .chart-controls')) return;
    if (selectBarMode || tool !== 'cursor' || textDraft) return;
    const geom = getGeom();
    if (!geom) return;
    const localX = event.clientX - geom.rect.left;
    const localY = event.clientY - geom.rect.top;
    if (localX < 0 || localY < 0 || localX > geom.paneW || localY > geom.paneH) return;

    const sel = selectedDrawing;
    if (sel && !sel.locked) {
      const handle = getHandles(geom, sel).find((h) => Math.hypot(localX - h.x, localY - h.y) <= 9);
      if (handle) {
        event.preventDefault();
        event.stopPropagation();
        dragRef.current = {
          mode: 'handle',
          handleId: handle.id,
          startX: localX,
          startY: localY,
          origin: cloneShape(sel),
          moved: false,
        };
        if (stageRef.current) stageRef.current.style.cursor = handle.cursor;
        return;
      }
    }

    const hit = hitTestDrawing(geom, localX, localY);
    if (hit) {
      event.preventDefault();
      event.stopPropagation();
      if (hit.id !== selectedId) onSelectDrawing?.(hit.id);
      if (!hit.locked) {
        dragRef.current = {
          mode: 'move',
          handleId: null,
          startX: localX,
          startY: localY,
          origin: cloneShape(hit),
          moved: false,
        };
        if (stageRef.current) stageRef.current.style.cursor = 'grabbing';
      }
      return;
    }

    if (selectedId) onSelectDrawing?.(null);
  };

  const onStagePointerMove = (event) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      const geom = getGeom();
      if (!geom) return;
      const curX = event.clientX - geom.rect.left;
      const curY = event.clientY - geom.rect.top;
      if (!drag.moved && Math.hypot(curX - drag.startX, curY - drag.startY) < 2) return;
      const updated = applyDrag(geom, drag, event);
      if (updated) {
        drag.moved = true;
        drag.latest = updated;
        dragPreviewRef.current = updated;
        setDragPreview(updated);
      }
      event.preventDefault();
      return;
    }
    if (tool !== 'cursor' || selectBarMode || textDraft) return;
    const stage = stageRef.current;
    if (!stage) return;
    if (event.target && event.target.closest && event.target.closest('.drawing-quickbar, .chart-controls')) return;
    const geom = getGeom();
    if (!geom) return;
    const localX = event.clientX - geom.rect.left;
    const localY = event.clientY - geom.rect.top;
    if (localX < 0 || localY < 0 || localX > geom.paneW || localY > geom.paneH) {
      if (stage.style.cursor) stage.style.cursor = '';
      return;
    }
    let nextCursor = '';
    if (selectedDrawing && !selectedDrawing.locked) {
      const handle = getHandles(geom, selectedDrawing).find((h) => Math.hypot(localX - h.x, localY - h.y) <= 9);
      if (handle) nextCursor = handle.cursor === 'move' ? 'grab' : handle.cursor;
    }
    if (!nextCursor) {
      const hit = hitTestDrawing(geom, localX, localY);
      if (hit) nextCursor = hit.locked ? 'pointer' : 'grab';
    }
    if (stage.style.cursor !== nextCursor) stage.style.cursor = nextCursor;
  };

  const onStagePointerUp = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const latest = drag.latest || dragPreviewRef.current;
    if (drag.moved && latest) onUpdateDrawing?.(latest);
    dragPreviewRef.current = null;
    setDragPreview(null);
    if (stageRef.current) stageRef.current.style.cursor = '';
  };

  interactionsRef.current = {
    onDown: onStagePointerDown,
    onMove: onStagePointerMove,
    onUp: onStagePointerUp,
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const down = (event) => interactionsRef.current.onDown?.(event);
    const move = (event) => interactionsRef.current.onMove?.(event);
    const up = () => interactionsRef.current.onUp?.();
    stage.addEventListener('pointerdown', down, true);
    stage.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      stage.removeEventListener('pointerdown', down, true);
      stage.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);

  /* --------------------------- chart export -------------------------- */

  const handleExportChart = async () => {
    if (exportBusyRef.current) return;
    exportBusyRef.current = true;
    try {
      const chart = chartRef.current;
      const overlay = overlayCanvasRef.current;
      const stage = stageRef.current;
      if (!chart || !overlay || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const out = document.createElement('canvas');
      out.width = Math.round(rect.width * dpr);
      out.height = Math.round(rect.height * dpr);
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, out.width, out.height);

      let shot = null;
      try {
        shot = typeof chart.takeScreenshot === 'function' ? chart.takeScreenshot() : null;
      } catch {
        shot = null;
      }
      if (shot) {
        ctx.drawImage(shot, 0, 0, out.width, out.height);
      } else {
        const host = chartHostRef.current;
        const canvases = host ? Array.from(host.querySelectorAll('canvas')) : [];
        canvases.forEach((canvas) => {
          const cr = canvas.getBoundingClientRect();
          if (cr.width < 1 || cr.height < 1) return;
          try {
            ctx.drawImage(canvas, (cr.left - rect.left) * dpr, (cr.top - rect.top) * dpr, cr.width * dpr, cr.height * dpr);
          } catch {
            /* skip a canvas that cannot be copied */
          }
        });
      }
      ctx.drawImage(overlay, 0, 0, out.width, out.height);
      ctx.font = `600 ${Math.round(11 * dpr)}px ${SANS}`;
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      ctx.fillText(`MAD Backtesting · ${symbol} · ${timeframe}`, 12 * dpr, out.height - 8 * dpr);

      const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `MAD-Backtesting_${symbol.replace(/[^A-Za-z0-9]+/g, '-')}_${timeframe}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } finally {
      exportBusyRef.current = false;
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
        className={`chart-overlay${drawingActive ? ' is-drawing' : ''}${tool === 'text' ? ' is-text' : ''}${selectBarMode ? ' is-selectbar' : ''}`}
        onClick={handleOverlayClick}
        onPointerMove={handleOverlayMove}
        onPointerLeave={handleOverlayLeave}
        aria-hidden="true"
      />

      <div className="chart-controls" role="group" aria-label="Chart actions">
        <button
          type="button"
          className={`chart-tool-btn${magnet ? ' is-active' : ''}`}
          aria-label={magnet ? 'Turn magnet mode off' : 'Turn magnet mode on'}
          aria-pressed={Boolean(magnet)}
          title={magnet ? 'Magnet mode is on' : 'Magnet mode: snap to candle OHLC'}
          onClick={() => onToggleMagnet?.()}
        >
          <Magnet size={14} />
        </button>
        <button
          type="button"
          className="chart-tool-btn"
          aria-label="Export chart as PNG"
          title="Export chart as PNG"
          onClick={handleExportChart}
        >
          <Camera size={14} />
        </button>
        <button
          type="button"
          className={`chart-tool-btn${isFullscreen ? ' is-active' : ''}`}
          aria-label={isFullscreen ? 'Exit fullscreen chart' : 'Fullscreen chart'}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen chart'}
          onClick={() => onToggleFullscreen?.()}
        >
          {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>

      {selectedDrawing ? (
        <div className="drawing-quickbar" ref={quickBarRef} role="toolbar" aria-label="Selected drawing actions">
          <button
            type="button"
            className="quickbar-btn"
            aria-label="Clone drawing"
            title="Clone"
            onClick={() => onCloneDrawing?.(selectedDrawing.id)}
          >
            <Copy size={13} />
          </button>
          <button
            type="button"
            className={`quickbar-btn${selectedDrawing.locked ? ' is-active' : ''}`}
            aria-label={selectedDrawing.locked ? 'Unlock drawing' : 'Lock drawing'}
            title={selectedDrawing.locked ? 'Unlock' : 'Lock'}
            onClick={() => onToggleLock?.(selectedDrawing.id)}
          >
            {selectedDrawing.locked ? <Unlock size={13} /> : <Lock size={13} />}
          </button>
          <span className="quickbar-sep" aria-hidden="true" />
          <div className="quickbar-colors" role="group" aria-label="Drawing color">
            {Object.entries(ZONE_COLORS).map(([key, item]) => (
              <button
                key={key}
                type="button"
                className={`quickbar-swatch${(selectedDrawing.color || (selectedDrawing.type === 'rect' ? 'gray' : 'white')) === key ? ' is-active' : ''}`}
                style={{ background: item.hex }}
                aria-label={`${item.label} color`}
                title={item.label}
                onClick={() => onUpdateDrawing?.({ ...selectedDrawing, color: key })}
              />
            ))}
          </div>
          <input
            type="range"
            className="quickbar-opacity"
            min="0.05"
            max="1"
            step="0.05"
            value={Number.isFinite(selectedDrawing.opacity) ? selectedDrawing.opacity : selectedDrawing.type === 'rect' ? 0.14 : 1}
            aria-label="Drawing opacity"
            title="Opacity"
            onChange={(event) => onUpdateDrawing?.({ ...selectedDrawing, opacity: Number(event.target.value) })}
          />
          <span className="quickbar-sep" aria-hidden="true" />
          <button
            type="button"
            className="quickbar-btn quickbar-danger"
            aria-label="Delete drawing"
            title="Delete"
            onClick={() => onDeleteDrawing?.(selectedDrawing.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      ) : null}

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
