import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CandlestickChart,
  Check,
  ChevronDown,
  Focus,
  Layers,
  Loader2,
  MousePointer2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import CandleChart from './CandleChart.jsx';
import ExecutionPanel from './ExecutionPanel.jsx';
import {
  clearCandleCache,
  DEFAULT_OUTPUT_SIZE,
  getHistoricalCandles,
  getSymbolMeta,
  getTimeframeMeta,
  OUTPUT_SIZES,
  SYMBOLS,
  TIMEFRAMES,
} from '../../services/dataService.js';
import {
  buildPosition,
  defaultBrackets,
  evaluatePositionOnCandle,
  getOpenPnl,
  getSessionBalance,
  recalcPosition,
} from '../../utils/calc.js';
import {
  fmtCandleTime,
  fmtNumber,
  fmtPct,
  fmtPrice,
  fmtSignedUsd,
  roundPrice,
  toDateInputFromCandle,
} from '../../utils/format.js';

const SPEEDS = [
  { value: '0.5', label: '0.5x', ms: 2000 },
  { value: '1', label: '1x', ms: 950 },
  { value: '2', label: '2x', ms: 480 },
  { value: '5', label: '5x', ms: 190 },
];

const SPEED_MS = Object.fromEntries(SPEEDS.map((item) => [item.value, item.ms]));
const EMPTY_OPEN_PNL = { pnl: 0, pips: 0, rMultiple: 0 };

function candleIso(candle) {
  // Candle timestamps are UTC Unix seconds; session cursor times are ISO strings.
  return new Date(candle.time * 1000).toISOString();
}

export default function BacktestLab({
  activeSession,
  sessionTrades,
  settings,
  onPatchSession,
  onClosePosition,
  onNewSession,
  onToast,
}) {
  const { id: sessionId, symbol, timeframe, cursorTime } = activeSession;
  const contextKey = `${sessionId}|${symbol}|${timeframe}`;
  const meta = getSymbolMeta(symbol);
  const tfMeta = getTimeframeMeta(timeframe);
  const position = activeSession.position || null;
  const apiKey = settings?.twelveDataApiKey || '';

  const [candles, setCandles] = useState([]);
  const [outputSize, setOutputSize] = useState(DEFAULT_OUTPUT_SIZE);
  const [dataKey, setDataKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [loadNonce, setLoadNonce] = useState(0);
  const [cursorIndex, setCursorIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState('1');
  const [tool, setTool] = useState('cursor');
  const [chartResetTick, setChartResetTick] = useState(0);

  const ready = !loading && dataKey === contextKey && candles.length > 0 && cursorIndex >= 0;
  const currentCandle = ready ? candles[cursorIndex] : null;
  const totalCandles = ready ? candles.length : 0;

  const patchRef = useRef(onPatchSession);
  const closeRef = useRef(onClosePosition);
  const toastRef = useRef(onToast);
  const stepRef = useRef(null);
  const noticeRef = useRef('');
  patchRef.current = onPatchSession;
  closeRef.current = onClosePosition;
  toastRef.current = onToast;

  // Load candles for the active market/timeframe and restore the replay cursor.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setDataKey('');
    setPlaying(false);
    setTool('cursor');
    setCandles([]);
    setCursorIndex(-1);

    (async () => {
      try {
        const data = await getHistoricalCandles(symbol, timeframe, outputSize);
        if (cancelled) return;
        if (!Array.isArray(data) || data.length === 0) {
          throw new Error('No candles came back for this market.');
        }

        const stepMs = tfMeta.minutes * 60000;
        const firstMs = data[0].time * 1000;
        const lastMs = data[data.length - 1].time * 1000;
        let index = -1;
        let needsPatch = false;
        if (cursorTime) {
          const targetMs = new Date(cursorTime).getTime();
          if (Number.isFinite(targetMs) && targetMs >= firstMs - stepMs && targetMs <= lastMs + stepMs) {
            let best = Infinity;
            for (let i = 0; i < data.length; i += 1) {
              const distance = Math.abs(data[i].time * 1000 - targetMs);
              if (distance < best) {
                best = distance;
                index = i;
              }
            }
            if (best > 1500) needsPatch = true;
          } else {
            needsPatch = true;
          }
        } else {
          needsPatch = true;
        }

        if (index < 0) index = Math.max(0, Math.floor((data.length - 1) * 0.62));

        setCandles(data);
        setCursorIndex(index);
        setDataKey(`${sessionId}|${symbol}|${timeframe}`);
        setLoading(false);

        if (needsPatch) {
          patchRef.current({ cursorTime: candleIso(data[index]) });
        }
        if (noticeRef.current) {
          toastRef.current(noticeRef.current, 'success');
          noticeRef.current = '';
        }
      } catch (error) {
        if (cancelled) return;
        noticeRef.current = '';
        const message = error?.message || 'Could not load market data.';
        setLoadError(message);
        setLoading(false);
        // Clean monochrome toast instead of an unhandled error.
        toastRef.current(message, 'warn');
      }
    })();

    return () => {
      cancelled = true;
    };
    // cursorTime is intentionally read only when the context changes so that
    // cursor updates from replay do not reload the dataset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey, loadNonce, outputSize, apiKey]);

  const balance = getSessionBalance(activeSession, sessionTrades);
  const openPnl = useMemo(() => {
    if (!position || !currentCandle) return EMPTY_OPEN_PNL;
    return getOpenPnl(position, currentCandle.close, meta);
  }, [position, currentCandle, meta]);

  const prevClose = useMemo(() => {
    if (!currentCandle) return null;
    return cursorIndex > 0 ? candles[cursorIndex - 1].close : currentCandle.open;
  }, [candles, cursorIndex, currentCandle]);
  const candleChangePct =
    currentCandle && prevClose ? ((currentCandle.close - prevClose) / prevClose) * 100 : 0;

  // Replay only slices the cached dataset locally — no extra API calls.
  const chartCandles = useMemo(
    () => (cursorIndex >= 0 ? candles.slice(0, cursorIndex + 1) : []),
    [candles, cursorIndex],
  );

  const jumpDate = currentCandle ? toDateInputFromCandle(currentCandle.time, timeframe) : '';
  const minDate = ready ? toDateInputFromCandle(candles[0].time, timeframe) : '';
  const maxDate = ready
    ? toDateInputFromCandle(candles[candles.length - 1].time, timeframe)
    : '';

  const preferred = new Set(settings?.preferredPairs || []);
  const preferredSymbols = SYMBOLS.filter((item) => preferred.has(item.symbol));
  const otherSymbols = SYMBOLS.filter((item) => !preferred.has(item.symbol));

  const patchTime = (timestamp, index) => {
    if (typeof index === 'number') setCursorIndex(index);
    patchRef.current({ cursorTime: new Date(timestamp).toISOString() });
  };

  const handleRiskChange = (value) => {
    if (position) return;
    const clamped = Math.min(5, Math.max(0.1, Math.round(Number(value) * 10) / 10));
    if (Number.isFinite(clamped)) patchRef.current({ riskPct: clamped });
  };

  const handleNotesChange = (value) => patchRef.current({ notes: value });

  const handleTagChange = (value) => patchRef.current({ tag: value }, { syncTag: true });
  const handleTagBlur = () => {
    const clean = (activeSession.tag || '').trim();
    if (!clean) patchRef.current({ tag: 'Untitled session' }, { syncTag: true });
    else if (clean !== activeSession.tag) patchRef.current({ tag: clean }, { syncTag: true });
  };

  const guardOpenPosition = (message) => {
    if (!position) return false;
    toastRef.current(message, 'info');
    return true;
  };

  const handleSymbolChange = (event) => {
    const next = event.target.value;
    if (next === symbol) return;
    if (guardOpenPosition('Close the open trade before changing the market.')) return;
    setPlaying(false);
    setTool('cursor');
    patchRef.current({ symbol: next, cursorTime: null });
  };

  const handleTimeframeChange = (next) => {
    if (next === timeframe) return;
    if (guardOpenPosition('Close the open trade before changing the timeframe.')) return;
    setPlaying(false);
    setTool('cursor');
    patchRef.current({ timeframe: next, cursorTime: null });
  };

  const handleJump = (event) => {
    const value = event.target.value;
    if (!value || !ready) return;
    if (guardOpenPosition('Close the open trade before jumping to another date.')) return;
    setPlaying(false);

    const [year, month, day] = value.split('-').map(Number);
    let index;
    if (timeframe === '1D') {
      // Daily candles use UTC midnight so the trading date is unambiguous.
      const targetStart = Date.UTC(year, month - 1, day) / 1000;
      const targetEnd = targetStart + 86399;
      index = candles.findIndex((bar) => bar.time >= targetStart && bar.time <= targetEnd);
      if (index < 0) index = candles.findIndex((bar) => bar.time >= targetStart);
    } else {
      const targetStart = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
      const targetEnd = new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
      index = candles.findIndex(
        (bar) => bar.time * 1000 >= targetStart && bar.time * 1000 <= targetEnd,
      );
      if (index < 0) index = candles.findIndex((bar) => bar.time * 1000 >= targetStart);
    }
    if (index < 0) index = candles.length - 1;

    if (index !== cursorIndex) patchTime(candles[index].time * 1000, index);
  };

  const openAt = (direction, rawEntry) => {
    if (!ready || !currentCandle) return;
    if (position) {
      toastRef.current('Close the open trade before opening another one.', 'info');
      return;
    }
    const entry = roundPrice(rawEntry, meta);
    const brackets = defaultBrackets({ direction, entry, candles, cursorIndex, meta });
    const built = buildPosition({
      direction,
      entryPrice: entry,
      stopLoss: brackets.stopLoss,
      takeProfit: brackets.takeProfit,
      riskPct: activeSession.riskPct,
      balance,
      meta,
      entryTime: candleIso(currentCandle),
    });
    if (!built) {
      toastRef.current('Could not build a valid setup at that price. Try another level.', 'warn');
      return;
    }
    patchRef.current({ position: built });
    setTool('cursor');
    toastRef.current(
      `${direction === 'long' ? 'Long' : 'Short'} opened · ${fmtNumber(built.lots, meta.lotDecimals)} lots at ${fmtPrice(built.entryPrice, meta)}`,
      'success',
    );
  };

  const handleChartClick = (price, nextTool) => {
    if (nextTool === 'long' || nextTool === 'short') openAt(nextTool, price);
  };

  const handlePositionChange = (nextPosition) => {
    const updated = recalcPosition(nextPosition, {
      balance,
      riskPct: activeSession.riskPct,
      meta,
    });
    if (updated) patchRef.current({ position: updated });
  };

  const closeAtMarket = () => {
    if (!position || !currentCandle) return null;
    const trade = closeRef.current(currentCandle.close, candleIso(currentCandle), 'manual');
    if (trade) {
      toastRef.current(`Trade closed · ${fmtSignedUsd(trade.pnl)}`, trade.pnl >= 0 ? 'success' : 'info');
    }
    return trade;
  };

  const stepForward = () => {
    if (!ready || cursorIndex >= candles.length - 1) {
      setPlaying(false);
      return;
    }
    const nextIndex = cursorIndex + 1;
    const nextCandle = candles[nextIndex];
    const nextIso = candleIso(nextCandle);
    const hit = position ? evaluatePositionOnCandle(position, nextCandle) : null;

    setCursorIndex(nextIndex);
    patchRef.current({ cursorTime: nextIso });

    if (hit) {
      const trade = closeRef.current(hit.exitPrice, nextIso, hit.reason);
      if (trade) {
        setPlaying(false);
        const label = hit.reason === 'take_profit' ? 'Take profit hit' : 'Stop loss hit';
        toastRef.current(`${label} · ${fmtSignedUsd(trade.pnl)}`, trade.pnl >= 0 ? 'success' : 'info');
      }
    }
  };
  stepRef.current = stepForward;

  // Playback timer: one replay step per tick at the chosen speed.
  useEffect(() => {
    if (!playing || !ready) return undefined;
    if (cursorIndex >= candles.length - 1) {
      setPlaying(false);
      toastRef.current('Reached the end of the replay data.', 'info');
      return undefined;
    }
    const id = window.setTimeout(() => {
      stepRef.current?.();
    }, SPEED_MS[speed] ?? 950);
    return () => window.clearTimeout(id);
  }, [playing, speed, ready, cursorIndex, candles.length]);

  const togglePlay = () => {
    if (!ready) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (cursorIndex >= candles.length - 1) {
      toastRef.current('You are at the latest candle. Step back or jump to a date to replay again.', 'info');
      return;
    }
    setPlaying(true);
  };

  const manualStepForward = () => {
    if (!ready) return;
    setPlaying(false);
    stepForward();
  };

  const stepBackward = () => {
    if (!ready) return;
    setPlaying(false);
    if (guardOpenPosition('Close the open trade before stepping backward.')) return;
    if (cursorIndex > 0) patchTime(candles[cursorIndex - 1].time * 1000, cursorIndex - 1);
  };

  const handleRefreshData = () => {
    if (loading) return;
    if (guardOpenPosition('Close the open trade before refreshing candles.')) return;
    setPlaying(false);
    setTool('cursor');
    clearCandleCache(symbol);
    noticeRef.current = `Fresh ${symbol} candles loaded from Twelve Data.`;
    setLoadNonce((value) => value + 1);
    toastRef.current(`Cache cleared for ${symbol}. Requesting fresh candles…`, 'info');
  };

  const nextOutputSize = OUTPUT_SIZES.find((size) => size > outputSize) || null;

  const handleLoadMore = () => {
    if (loading) return;
    if (!nextOutputSize) {
      toastRef.current('Already showing the maximum 5,000 candles for this dataset.', 'info');
      return;
    }
    if (guardOpenPosition('Close the open trade before loading more candles.')) return;
    setPlaying(false);
    noticeRef.current = `Loaded ${fmtNumber(nextOutputSize, 0)} ${symbol} candles for a longer replay.`;
    setOutputSize(nextOutputSize);
  };

  const handleNewSessionClick = () => {
    if (guardOpenPosition('Close the open trade before starting a new session.')) return;
    setPlaying(false);
    onNewSession();
  };

  const progress = ready && totalCandles > 1 ? ((cursorIndex + 1) / totalCandles) * 100 : 0;
  const toolHint =
    tool === 'long'
      ? 'Click the chart to open a long · default stop 1.2× ATR · target 2R'
      : tool === 'short'
        ? 'Click the chart to open a short · default stop 1.2× ATR · target 2R'
        : position
          ? 'Drag the ENTRY, TP or SL lines on the chart to adjust the trade'
          : 'Drag to pan · scroll to zoom · pick Long or Short to place a trade';

  return (
    <section className="lab" aria-label="Backtest Lab">
      <div className="lab-topbar card">
        <div className="control-group control-market has-refresh">
          <label htmlFor="pair-select" className="control-label">
            Market
          </label>
          <div className="pair-control-row">
            <div className="select-shell">
              <CandlestickChart size={15} className="select-leading" />
              <select id="pair-select" value={symbol} onChange={handleSymbolChange} disabled={loading}>
                {preferredSymbols.length > 0 && (
                  <optgroup label="Preferred">
                    {preferredSymbols.map((item) => (
                      <option key={item.symbol} value={item.symbol}>
                        {item.symbol}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={preferredSymbols.length > 0 ? 'All markets' : 'Markets'}>
                  {otherSymbols.map((item) => (
                    <option key={item.symbol} value={item.symbol}>
                      {item.symbol}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown size={14} className="select-chevron" />
            </div>
            <button
              type="button"
              className="icon-btn refresh-data-btn"
              onClick={handleRefreshData}
              disabled={loading}
              aria-label="Refresh Data"
              title="Refresh Data — clear cached candles for this pair and fetch fresh candles"
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>

        <div className="control-group control-timeframe">
          <span className="control-label">Timeframe</span>
          <div className="segmented" role="group" aria-label="Chart timeframe">
            {TIMEFRAMES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`segment ${timeframe === item.id ? 'is-active' : ''}`}
                onClick={() => handleTimeframeChange(item.id)}
                aria-pressed={timeframe === item.id}
                disabled={loading && timeframe !== item.id}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="control-group control-replay">
          <span className="control-label">Replay</span>
          <div className="replay-controls">
            <button
              type="button"
              className="icon-btn"
              onClick={stepBackward}
              disabled={!ready || cursorIndex <= 0}
              aria-label="Step backward one candle"
              title="Step backward one candle"
            >
              <SkipBack size={16} />
            </button>
            <button
              type="button"
              className={`play-btn ${playing ? 'is-playing' : ''}`}
              onClick={togglePlay}
              disabled={!ready}
              aria-label={playing ? 'Pause replay' : 'Play replay'}
              title={playing ? 'Pause' : 'Play'}
            >
              {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={manualStepForward}
              disabled={!ready || cursorIndex >= totalCandles - 1}
              aria-label="Step forward one candle"
              title="Step forward one candle"
            >
              <SkipForward size={16} />
            </button>
          </div>
        </div>

        <div className="control-group control-speed">
          <label htmlFor="speed-select" className="control-label">
            Speed
          </label>
          <div className="select-shell select-compact">
            <select id="speed-select" value={speed} onChange={(event) => setSpeed(event.target.value)}>
              {SPEEDS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="select-chevron" />
          </div>
        </div>

        <div className="control-group control-jump">
          <label htmlFor="jump-date" className="control-label">
            Jump to date
          </label>
          <div className="date-shell">
            <CalendarDays size={15} className="select-leading" />
            <input
              id="jump-date"
              type="date"
              value={jumpDate}
              min={minDate}
              max={maxDate}
              onChange={handleJump}
              disabled={!ready}
            />
          </div>
        </div>
      </div>

      <div className="lab-sessionbar">
        <div className="session-id">
          <span className="status-dot" />
          <span className="session-status-label">Active session</span>
          <span className="session-divider">/</span>
          <span className="session-tag-wrap">
            <input
              className="session-tag-input"
              value={activeSession.tag || ''}
              onChange={(event) => handleTagChange(event.target.value)}
              onBlur={handleTagBlur}
              maxLength={48}
              aria-label="Session tag"
              spellCheck={false}
            />
            <Pencil size={12} className="session-tag-pencil" aria-hidden="true" />
          </span>
        </div>
        <div className="session-actions">
          <span className="autosave-note">
            <Check size={12} /> Cloud synced
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleNewSessionClick}>
            <Plus size={14} /> New session
          </button>
        </div>
      </div>

      <div className="lab-workspace">
        <div className="chart-card card">
          <div className="chart-toolbar">
            <div className="tool-group" role="group" aria-label="Chart tools">
              <button
                type="button"
                className={`tool-btn ${tool === 'cursor' ? 'is-active' : ''}`}
                onClick={() => setTool('cursor')}
                aria-pressed={tool === 'cursor'}
                title="Inspect and pan the chart"
              >
                <MousePointer2 size={15} /> <span>Cursor</span>
              </button>
              <button
                type="button"
                className={`tool-btn tool-long ${tool === 'long' ? 'is-active' : ''}`}
                onClick={() => setTool('long')}
                aria-pressed={tool === 'long'}
                disabled={Boolean(position) || !ready}
                title="Click the chart to open a long position"
              >
                <TrendingUp size={15} /> <span>Long</span>
              </button>
              <button
                type="button"
                className={`tool-btn tool-short ${tool === 'short' ? 'is-active' : ''}`}
                onClick={() => setTool('short')}
                aria-pressed={tool === 'short'}
                disabled={Boolean(position) || !ready}
                title="Click the chart to open a short position"
              >
                <TrendingDown size={15} /> <span>Short</span>
              </button>
            </div>

            <span className="tool-hint">{toolHint}</span>

            <button
              type="button"
              className="icon-btn chart-recenter"
              onClick={() => setChartResetTick((value) => value + 1)}
              disabled={!ready}
              aria-label="Recenter chart"
              title="Recenter chart"
            >
              <Focus size={16} />
            </button>
          </div>

          <div className="chart-legend-bar">
            <div className="legend-symbol">
              <strong>{symbol}</strong>
              <span className="legend-name">{meta.name}</span>
              <span className="legend-tf">{tfMeta.label}</span>
            </div>
            {currentCandle && (
              <div className="legend-ohlc mono" aria-label="Current candle values">
                <span>
                  <em>O</em> {fmtPrice(currentCandle.open, meta)}
                </span>
                <span>
                  <em>H</em> {fmtPrice(currentCandle.high, meta)}
                </span>
                <span>
                  <em>L</em> {fmtPrice(currentCandle.low, meta)}
                </span>
                <span>
                  <em>C</em> {fmtPrice(currentCandle.close, meta)}
                </span>
                <span className={`legend-change ${candleChangePct >= 0 ? 'is-positive' : 'is-negative'}`}>
                  {fmtPct(candleChangePct)}
                </span>
              </div>
            )}
            <div className="legend-spacer" />
            {currentCandle && (
              <div className="legend-time">
                <CalendarDays size={13} />
                <span className="mono">{fmtCandleTime(currentCandle.time, timeframe)}</span>
              </div>
            )}
          </div>

          <div className="chart-stage">
            {loading && !loadError && (
              <div className="chart-state" role="status">
                <Loader2 size={24} className="spin" />
                <strong>Loading {symbol} · {tfMeta.label} replay</strong>
                <span>
                  Checking the local cache, then requesting {fmtNumber(outputSize, 0)} candles from Twelve Data…
                </span>
              </div>
            )}
            {!loading && loadError && (
              <div className="chart-state chart-state-error" role="alert">
                <strong>Chart data did not load</strong>
                <span>{loadError}</span>
                <div className="chart-state-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      noticeRef.current = '';
                      setLoadNonce((value) => value + 1);
                    }}
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleRefreshData}
                  >
                    Refresh Data
                  </button>
                </div>
              </div>
            )}
            {ready && (
              <CandleChart
                candles={chartCandles}
                position={position}
                symbolMeta={meta}
                timeframe={timeframe}
                tool={tool}
                resetKey={`${contextKey}|${chartResetTick}`}
                onChartClick={handleChartClick}
                onPositionChange={handlePositionChange}
              />
            )}
            {ready && totalCandles > 0 && (
              <div className="replay-watermark" aria-hidden="true">
                <span className="status-dot" /> {playing ? 'REPLAYING' : 'REPLAY'} · {timeframe}
              </div>
            )}
          </div>

          <div className="chart-footer">
            <div className="replay-progress">
              <div className="replay-bar" aria-hidden="true">
                <span style={{ width: `${progress}%` }} />
              </div>
              <span className="mono replay-count">
                {ready ? `${fmtNumber(cursorIndex + 1, 0)} / ${fmtNumber(totalCandles, 0)}` : '— / —'} candles
              </span>
            </div>
            <div className="chart-footer-right">
              <button
                type="button"
                className="btn btn-ghost btn-xs load-more-btn"
                onClick={handleLoadMore}
                disabled={loading || !ready || !nextOutputSize}
                title={
                  nextOutputSize
                    ? `Load ${fmtNumber(nextOutputSize, 0)} candles for a deeper replay history`
                    : 'Maximum history size loaded'
                }
              >
                <Layers size={13} />
                {nextOutputSize ? `Load ${fmtNumber(nextOutputSize, 0)} candles` : '5,000 loaded'}
              </button>
              <a
                className="chart-credit"
                href="https://www.tradingview.com/"
                target="_blank"
                rel="noreferrer"
              >
                Lightweight Charts™ by TradingView
              </a>
              <div className="chart-help">
                <span>Scroll to zoom</span>
                <span>Drag to pan</span>
                <span>Drag levels to adjust</span>
              </div>
            </div>
          </div>
        </div>

        <ExecutionPanel
          session={activeSession}
          meta={meta}
          position={position}
          balance={balance}
          openPnl={openPnl}
          currentPrice={currentCandle ? currentCandle.close : null}
          hasLiveKey={Boolean(apiKey.trim())}
          onRiskChange={handleRiskChange}
          onBuy={() => openAt('long', currentCandle?.close)}
          onSell={() => openAt('short', currentCandle?.close)}
          onClose={closeAtMarket}
          onNotesChange={handleNotesChange}
        />
      </div>
    </section>
  );
}
