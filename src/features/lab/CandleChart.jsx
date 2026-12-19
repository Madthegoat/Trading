import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import { clampDraggedLevel } from '../../utils/calc.js';
import { fmtPrice } from '../../utils/format.js';

const MONO = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';
const DEFAULT_VISIBLE_BARS = 110;
const LEVEL_HIT_PX = 8;

/**
 * Position levels drawn as TradingView Lightweight Charts price lines.
 * They are draggable through the pointer handlers in the chart container.
 */
const LEVELS = [
  {
    key: 'entry',
    prop: 'entryPrice',
    title: 'ENTRY',
    color: '#FFFFFF',
    lineWidth: 2,
    lineStyle: LineStyle.Solid,
    axisLabelColor: '#FFFFFF',
    axisLabelTextColor: '#000000',
  },
  {
    key: 'takeProfit',
    prop: 'takeProfit',
    title: 'TP',
    color: '#C9C9C9',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelColor: '#171717',
    axisLabelTextColor: '#DEDEDE',
  },
  {
    key: 'stopLoss',
    prop: 'stopLoss',
    title: 'SL',
    color: '#8B8B8B',
    lineWidth: 1,
    lineStyle: LineStyle.Dashed,
    axisLabelColor: '#0D0D0D',
    axisLabelTextColor: '#BDBDBD',
  },
];

function toChartCandles(candles) {
  const result = [];
  (candles || []).forEach((candle) => {
    if (!candle) return;
    const time = Number(candle.time);
    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);
    if (![time, open, high, low, close].every(Number.isFinite)) return;
    result.push({
      time: Math.floor(time),
      open,
      high,
      low,
      close,
    });
  });
  return result;
}

export default function CandleChart({
  candles,
  position,
  symbolMeta,
  timeframe,
  tool,
  resetKey,
  onChartClick,
  onPositionChange,
}) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef(null);
  const priceLineRef = useRef(null);
  const levelLinesRef = useRef({});
  const dragRef = useRef(null);
  const lastResetKeyRef = useRef(null);
  const positionRef = useRef(position);
  const toolRef = useRef(tool);
  const symbolRef = useRef(symbolMeta);
  const onChartClickRef = useRef(onChartClick);
  const onPositionChangeRef = useRef(onPositionChange);

  positionRef.current = position;
  toolRef.current = tool;
  symbolRef.current = symbolMeta;
  onChartClickRef.current = onChartClick;
  onPositionChangeRef.current = onPositionChange;

  // Create the chart once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    const initialMeta = symbolRef.current;
    const initialTimeframe = timeframe;
    const width = Math.max(160, el.clientWidth || 640);
    const height = Math.max(180, el.clientHeight || 420);

    const chart = createChart(el, {
      width,
      height,
      autoSize: false,
      layout: {
        background: { type: ColorType.Solid, color: '#000000' },
        textColor: '#8A8A8A',
        fontSize: 10,
        fontFamily: MONO,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: '#1A1A1A', style: LineStyle.Solid },
        horzLines: { color: '#1A1A1A', style: LineStyle.Solid },
      },
      leftPriceScale: { visible: false },
      rightPriceScale: {
        borderColor: '#1A1A1A',
        minimumWidth: 84,
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: '#1A1A1A',
        timeVisible: initialTimeframe !== '1D',
        secondsVisible: false,
        rightOffset: 5,
        barSpacing: 8,
        minBarSpacing: 1.2,
        rightBarStaysOnScroll: true,
        shiftVisibleRangeOnNewBar: true,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: 'rgba(255, 255, 255, 0.22)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#161616',
        },
        horzLine: {
          color: 'rgba(255, 255, 255, 0.22)',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#161616',
        },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: true,
        axisDoubleClickReset: true,
      },
      kineticScroll: { touch: true, mouse: false },
      localization: {
        locale: 'en-US',
        priceFormatter: (price) => fmtPrice(price, symbolRef.current),
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#FFFFFF',
      downColor: '#444444',
      borderUpColor: '#FFFFFF',
      borderDownColor: '#444444',
      wickUpColor: '#FFFFFF',
      wickDownColor: '#444444',
      priceLineVisible: false,
      lastValueVisible: false,
      priceFormat: {
        type: 'price',
        precision: initialMeta.digits,
        minMove: initialMeta.tickSize,
      },
    });

    chartRef.current = chart;
    seriesRef.current = series;
    priceLineRef.current = null;
    levelLinesRef.current = {};
    lastResetKeyRef.current = null;

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const rect = entry.contentRect;
      if (rect.width >= 60 && rect.height >= 60) {
        chart.resize(Math.round(rect.width), Math.round(rect.height));
      }
    });
    resizeObserver.observe(el);

    // Clicking the chart with the Long / Short tool places a trade at that price.
    const handleChartClick = (param) => {
      const activeTool = toolRef.current;
      if (!param?.point || (activeTool !== 'long' && activeTool !== 'short')) return;
      if (positionRef.current) return;
      if (param.paneIndex != null && param.paneIndex !== 0) return;
      const price = series.coordinateToPrice(param.point.y);
      if (price == null || !Number.isFinite(Number(price))) return;
      onChartClickRef.current?.(Number(price), activeTool);
    };
    chart.subscribeClick(handleChartClick);

    /* ------------------------- price-line dragging ------------------------ */
    const getPoint = (event) => {
      const rect = el.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        width: rect.width,
        height: rect.height,
      };
    };

    const levelCoordinate = (key) => {
      const pos = positionRef.current;
      const activeSeries = seriesRef.current;
      if (!pos || !activeSeries) return null;
      const def = LEVELS.find((item) => item.key === key);
      if (!def) return null;
      const price = Number(pos[def.prop]);
      if (!Number.isFinite(price)) return null;
      const coordinate = activeSeries.priceToCoordinate(price);
      return coordinate == null ? null : coordinate;
    };

    const hitTestLevel = (x, y, width, height) => {
      const pos = positionRef.current;
      const activeChart = chartRef.current;
      if (!pos || !activeChart) return null;
      let axisWidth = 84;
      try {
        axisWidth = activeChart.priceScale('right').width() || 84;
      } catch {
        axisWidth = 84;
      }
      if (x > width - axisWidth - 2 || y < 0 || y > height - 28) return null;
      let best = null;
      let bestDistance = LEVEL_HIT_PX;
      LEVELS.forEach(({ key }) => {
        const lineY = levelCoordinate(key);
        if (lineY == null) return;
        const distance = Math.abs(y - lineY);
        if (distance <= bestDistance) {
          bestDistance = distance;
          best = key;
        }
      });
      return best;
    };

    const setHoverLevel = (level) => {
      if (dragRef.current) return;
      el.classList.toggle('is-level-hover', Boolean(level));
    };

    const applyDragAt = (y, height, key) => {
      const pos = positionRef.current;
      const activeSeries = seriesRef.current;
      if (!pos || !activeSeries) return;
      const paneHeight = Math.max(1, height - 28);
      const clampedY = Math.min(Math.max(y, 0), paneHeight);
      const rawPrice = activeSeries.coordinateToPrice(clampedY);
      if (rawPrice == null || !Number.isFinite(Number(rawPrice))) return;
      const next = clampDraggedLevel(pos, key, Number(rawPrice), symbolRef.current);
      if (
        next.entryPrice !== pos.entryPrice ||
        next.stopLoss !== pos.stopLoss ||
        next.takeProfit !== pos.takeProfit
      ) {
        onPositionChangeRef.current?.(next);
      }
    };

    const handlePointerDown = (event) => {
      if (event.button !== 0 || dragRef.current) return;
      const point = getPoint(event);
      const level = hitTestLevel(point.x, point.y, point.width, point.height);
      if (!level) return;

      // Keep the chart from panning while a price line is being dragged.
      event.stopPropagation();
      event.preventDefault();
      dragRef.current = { key: level, pointerId: event.pointerId };
      el.classList.remove('is-level-hover');
      el.classList.add('is-dragging');
      applyDragAt(point.y, point.height, level);
    };

    const handlePointerMove = (event) => {
      const point = getPoint(event);
      if (dragRef.current) {
        applyDragAt(point.y, point.height, dragRef.current.key);
        return;
      }
      setHoverLevel(hitTestLevel(point.x, point.y, point.width, point.height));
    };

    const handlePointerUp = (event) => {
      if (!dragRef.current) return;
      dragRef.current = null;
      el.classList.remove('is-dragging');
      const point = getPoint(event);
      setHoverLevel(hitTestLevel(point.x, point.y, point.width, point.height));
    };

    const handlePointerLeave = () => {
      if (!dragRef.current) setHoverLevel(null);
    };

    // Capture phase so a line drag wins before the chart starts panning.
    el.addEventListener('pointerdown', handlePointerDown, true);
    el.addEventListener('pointermove', handlePointerMove, true);
    el.addEventListener('pointerleave', handlePointerLeave, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    window.addEventListener('pointercancel', handlePointerUp, true);

    return () => {
      resizeObserver.disconnect();
      chart.unsubscribeClick(handleChartClick);
      el.removeEventListener('pointerdown', handlePointerDown, true);
      el.removeEventListener('pointermove', handlePointerMove, true);
      el.removeEventListener('pointerleave', handlePointerLeave, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      window.removeEventListener('pointercancel', handlePointerUp, true);
      el.classList.remove('is-level-hover', 'is-dragging');
      dragRef.current = null;
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      priceLineRef.current = null;
      levelLinesRef.current = {};
      lastResetKeyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep price precision and time-axis style in sync with market / timeframe.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    series.applyOptions({
      priceFormat: {
        type: 'price',
        precision: symbolMeta.digits,
        minMove: symbolMeta.tickSize,
      },
    });
    chart.applyOptions({
      timeScale: {
        timeVisible: timeframe !== '1D',
        secondsVisible: false,
      },
      localization: {
        priceFormatter: (price) => fmtPrice(price, symbolRef.current),
      },
    });
  }, [symbolMeta, timeframe]);

  // Replay data is already sliced by the parent; this only paints locally.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;

    const data = toChartCandles(candles);
    series.setData(data);

    const isReset = lastResetKeyRef.current !== resetKey;
    lastResetKeyRef.current = resetKey;

    if (data.length === 0) return;

    const lastIndex = data.length - 1;
    const timeScale = chart.timeScale();

    if (isReset) {
      timeScale.setVisibleLogicalRange({
        from: Math.max(0, lastIndex + 6 - DEFAULT_VISIBLE_BARS),
        to: lastIndex + 6,
      });
      try {
        chart.priceScale('right').applyOptions({ autoScale: true });
      } catch {
        // The scale resets on its own if the option is unavailable.
      }
    } else {
      const range = timeScale.getVisibleLogicalRange();
      const span = range ? Math.max(20, range.to - range.from) : DEFAULT_VISIBLE_BARS + 6;
      timeScale.setVisibleLogicalRange({ from: lastIndex + 6 - span, to: lastIndex + 6 });
    }

    // Monochrome last-price line with a white axis tag.
    const lastClose = data[lastIndex].close;
    if (!priceLineRef.current) {
      priceLineRef.current = series.createPriceLine({
        price: lastClose,
        color: 'rgba(255, 255, 255, 0.28)',
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: true,
        axisLabelColor: '#FFFFFF',
        axisLabelTextColor: '#000000',
        title: '',
      });
    } else {
      priceLineRef.current.applyOptions({ price: lastClose });
    }
  }, [candles, resetKey]);

  // Entry / TP / SL price lines.
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    if (!position) {
      LEVELS.forEach(({ key }) => {
        const line = levelLinesRef.current[key];
        if (line) {
          series.removePriceLine(line);
          delete levelLinesRef.current[key];
        }
      });
      return;
    }

    LEVELS.forEach((def) => {
      const price = Number(position[def.prop]);
      if (!Number.isFinite(price)) return;
      const options = {
        price,
        color: def.color,
        lineWidth: def.lineWidth,
        lineStyle: def.lineStyle,
        axisLabelVisible: true,
        title: def.title,
        axisLabelColor: def.axisLabelColor,
        axisLabelTextColor: def.axisLabelTextColor,
      };
      const existing = levelLinesRef.current[def.key];
      if (existing) {
        existing.applyOptions(options);
      } else {
        levelLinesRef.current[def.key] = series.createPriceLine(options);
      }
    });
  }, [position, symbolMeta]);

  // Crosshair cursor while the Long / Short placement tool is active.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.classList.toggle('is-place-tool', tool === 'long' || tool === 'short');
  }, [tool]);

  return (
    <div
      ref={containerRef}
      className="candle-chart"
      role="application"
      aria-label={`${symbolMeta.symbol} ${timeframe} candlestick replay chart. Drag the entry, stop loss or take profit lines to adjust a trade.`}
    />
  );
}
