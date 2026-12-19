import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FastForward,
  Info,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  Search,
  Settings,
} from 'lucide-react';
import { computePnl, evaluatePositionOnCandle, getOpenPnl } from './utils/calc.js';
import { fmtPct, fmtPrice, fmtSignedUsd, fmtTime } from './utils/format.js';
import {
  CANDLE_CACHE_TTL_MS,
  DEFAULT_SYMBOL,
  DEFAULT_SPEED,
  DEFAULT_TIMEFRAME,
  LIVE_CANDLES_REFRESH_MS,
  LIVE_CANDLE_TTL_MS,
  LIVE_QUOTE_POLL_MS,
  LIVE_WATCHLIST_POLL_MS,
  QUOTE_MEM_MAX_AGE_MS,
  SPEED_OPTIONS,
  TIMEFRAMES,
  WATCHLIST_CHUNK_SIZE,
  WATCHLIST_REFRESH_BATCH,
} from './trading/config.js';
import {
  CATALOG_MAP,
  buildTradeSetup,
  createId,
  evaluateExitAtPrice,
  getSymbolMeta,
  normalizeSymbolInput,
  pipsText,
} from './trading/market.js';
import { clearCandleCache, fetchQuotes, getCandles, hasApiKey } from './trading/marketData.js';
import {
  loadDrawings,
  loadTrades,
  loadWorkspace,
  saveDrawings,
  saveTrades,
  saveWorkspace,
} from './trading/storage.js';
import DrawingToolbar from './trading/DrawingToolbar.jsx';
import TradingChart from './trading/TradingChart.jsx';
import RightSidebar from './trading/RightSidebar.jsx';
import SymbolPicker from './trading/SymbolPicker.jsx';
import SettingsModal from './trading/SettingsModal.jsx';

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function ctxKeyFor(symbol, timeframe) {
  return `${symbol}|${timeframe}`;
}

function BrandMark() {
  return (
    <span className="mt-brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
        <rect x="2.5" y="12" width="2.8" height="8" rx="1" />
        <rect x="7.5" y="8" width="2.8" height="12" rx="1" />
        <rect x="12.5" y="4" width="2.8" height="16" rx="1" />
        <rect x="17.5" y="9.5" width="2.8" height="10.5" rx="1" />
      </svg>
    </span>
  );
}

export default function App() {
  /* ----------------------------- workspace ---------------------------- */

  const initialWorkspaceRef = useRef(null);
  if (!initialWorkspaceRef.current) initialWorkspaceRef.current = loadWorkspace();
  const ws = initialWorkspaceRef.current;

  const [mode, setMode] = useState('backtest');
  const [symbol, setSymbol] = useState(DEFAULT_SYMBOL);
  const [timeframe, setTimeframe] = useState(DEFAULT_TIMEFRAME);
  const [watchlist, setWatchlist] = useState(ws.watchlist);
  const [customSymbols, setCustomSymbols] = useState(ws.customSymbols);
  const [indicators, setIndicators] = useState(ws.indicators);
  const [speed, setSpeed] = useState(SPEED_OPTIONS.some((option) => option.id === ws.speed) ? ws.speed : DEFAULT_SPEED);
  const [rightCollapsed, setRightCollapsed] = useState(() => {
    if (ws.isFirstRun && typeof window !== 'undefined' && window.innerWidth <= 1180) return true;
    return ws.rightPanelCollapsed;
  });

  const [balance, setBalance] = useState(ws.balance);
  const [riskPct, setRiskPct] = useState(ws.riskPct);
  const [direction, setDirection] = useState(ws.direction);
  const [slPips, setSlPips] = useState(Number.isFinite(ws.slPips) ? ws.slPips : getSymbolMeta(DEFAULT_SYMBOL).defaultSlPips);
  const [tpPips, setTpPips] = useState(Number.isFinite(ws.tpPips) ? ws.tpPips : getSymbolMeta(DEFAULT_SYMBOL).defaultTpPips);

  /* ------------------------------- chart ------------------------------ */

  const [candles, setCandles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [apiKeyVersion, setApiKeyVersion] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState('cursor');

  const ctxKey = ctxKeyFor(symbol, timeframe);
  const drawingsCtxRef = useRef(ctxKey);
  const [drawings, setDrawings] = useState(() => loadDrawings(DEFAULT_SYMBOL, DEFAULT_TIMEFRAME));
  const [drawingHistory, setDrawingHistory] = useState([]);

  /* --------------------------- quotes + trades ------------------------ */

  const [quotes, setQuotes] = useState({});
  const [quotesError, setQuotesError] = useState('');
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [quotesUpdatedAt, setQuotesUpdatedAt] = useState(0);
  const [liveError, setLiveError] = useState('');

  const [paperTrade, setPaperTrade] = useState(null);
  const [tradeLog, setTradeLog] = useState(() => loadTrades());

  const [symbolPickerOpen, setSymbolPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);

  /* ------------------------------- refs ------------------------------- */

  const toastTimerRef = useRef(null);
  const modeRef = useRef(mode);
  const symbolRef = useRef(symbol);
  const watchlistRef = useRef(watchlist);
  const currentPriceRef = useRef(null);
  modeRef.current = mode;
  symbolRef.current = symbol;
  watchlistRef.current = watchlist;

  /* ------------------------------ derived ----------------------------- */

  const symbolMeta = useMemo(() => getSymbolMeta(symbol), [symbol]);
  const watchlistKey = watchlist.join('|');
  const hasKey = hasApiKey();

  const visibleCandles = useMemo(() => {
    if (mode !== 'backtest') return candles;
    if (!candles.length) return [];
    const end = clamp(cursor, 0, candles.length - 1);
    return candles.slice(0, end + 1);
  }, [mode, candles, cursor]);

  const liveQuote = quotes[symbol];
  const livePrice = mode === 'live' && Number.isFinite(liveQuote?.price) ? liveQuote.price : null;
  const lastVisible = visibleCandles.length ? visibleCandles[visibleCandles.length - 1] : null;
  const currentPrice =
    mode === 'live'
      ? livePrice ?? (candles.length ? candles[candles.length - 1].close : null)
      : lastVisible
        ? lastVisible.close
        : null;
  currentPriceRef.current = currentPrice;

  const setup = useMemo(
    () =>
      buildTradeSetup({
        direction,
        entry: currentPrice,
        slPips,
        tpPips,
        riskPct,
        balance,
        meta: symbolMeta,
      }),
    [direction, currentPrice, slPips, tpPips, riskPct, balance, symbolMeta],
  );

  const openPnl = useMemo(() => {
    if (!paperTrade || !Number.isFinite(currentPrice)) return null;
    return getOpenPnl(paperTrade, currentPrice, symbolMeta);
  }, [paperTrade, currentPrice, symbolMeta]);

  const topChange = useMemo(() => {
    if (mode === 'live' && liveQuote && Number.isFinite(liveQuote.percentChange)) {
      return { pct: liveQuote.percentChange, abs: Number.isFinite(liveQuote.change) ? liveQuote.change : 0 };
    }
    const arr = visibleCandles.length ? visibleCandles : candles;
    if (arr.length < 2) return { pct: 0, abs: 0 };
    const last = arr[arr.length - 1];
    const prev = arr[arr.length - 2];
    return { pct: prev.close > 0 ? ((last.close - prev.close) / prev.close) * 100 : 0, abs: last.close - prev.close };
  }, [mode, liveQuote, visibleCandles, candles]);

  const resetKey = `${symbol}|${timeframe}|${reloadNonce}|${apiKeyVersion}`;
  const replayPercent =
    candles.length > 1 ? (clamp(cursor, 0, candles.length - 1) / (candles.length - 1)) * 100 : 0;

  /* ------------------------------ toasts ------------------------------ */

  const showToast = useCallback((text, kind = 'info') => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, kind });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4300);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  /* --------------------------- persistence ---------------------------- */

  useEffect(() => {
    saveWorkspace({
      watchlist,
      customSymbols,
      balance,
      riskPct,
      direction,
      slPips,
      tpPips,
      speed,
      rightPanelCollapsed: rightCollapsed,
      indicators,
    });
  }, [watchlist, customSymbols, balance, riskPct, direction, slPips, tpPips, speed, rightCollapsed, indicators]);

  useEffect(() => {
    saveTrades(tradeLog);
  }, [tradeLog]);

  // Drawings are loaded explicitly on each symbol/timeframe switch.
  useEffect(() => {
    if (drawingsCtxRef.current !== ctxKey) return;
    saveDrawings(symbol, timeframe, drawings);
  }, [ctxKey, symbol, timeframe, drawings]);

  const loadDrawingsFor = (nextSymbol, nextTimeframe) => {
    drawingsCtxRef.current = ctxKeyFor(nextSymbol, nextTimeframe);
    setDrawings(loadDrawings(nextSymbol, nextTimeframe));
    setDrawingHistory([]);
  };

  /* -------------------------- candle loading -------------------------- */

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setPlaying(false);
    setTool('cursor');

    const run = async () => {
      try {
        const ttlMs = modeRef.current === 'live' ? LIVE_CANDLE_TTL_MS : CANDLE_CACHE_TTL_MS;
        const data = await getCandles(symbol, timeframe, { ttlMs });
        if (cancelled) return;
        const len = data.length;
        let start = 0;
        if (len > 1) start = Math.min(Math.max(1, Math.floor((len - 1) * 0.62)), Math.max(0, len - 8));
        setCandles(data);
        setCursor(start);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setCandles([]);
        setLoadError(err?.message || 'Could not load candles. Try again.');
        setLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe, reloadNonce, apiKeyVersion]);

  /* --------------------- watchlist quote loading ---------------------- */

  useEffect(() => {
    if (!watchlistRef.current.length) {
      setQuotesLoading(false);
      return undefined;
    }
    let cancelled = false;

    const run = async () => {
      setQuotesLoading(true);
      setQuotesError('');
      const list = watchlistRef.current;
      let hadError = false;
      for (let i = 0; i < list.length; i += WATCHLIST_CHUNK_SIZE) {
        if (cancelled) return;
        const chunk = list.slice(i, i + WATCHLIST_CHUNK_SIZE);
        try {
          const res = await fetchQuotes(chunk, { force: false, maxAgeMs: QUOTE_MEM_MAX_AGE_MS, maxWaitMs: 65000 });
          if (cancelled) return;
          if (Object.keys(res).length) {
            setQuotes((prev) => ({ ...prev, ...res }));
            setQuotesUpdatedAt(Date.now());
          }
        } catch (err) {
          if (cancelled) return;
          if (err?.code === 'RATE_DEFERRED') continue;
          hadError = true;
          setQuotesError(err?.message || 'Could not load watchlist quotes.');
          if (err?.code === 'NO_API_KEY' || err?.code === 'INVALID_KEY') break;
        }
      }
      if (!cancelled) {
        if (!hadError) setQuotesError('');
        setQuotesLoading(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [watchlistKey, apiKeyVersion, refreshNonce]);

  /* ----------------------- live active quote poll --------------------- */

  useEffect(() => {
    if (mode !== 'live') return undefined;
    let cancelled = false;
    let first = true;
    let timer = null;

    const poll = async () => {
      const initial = first;
      first = false;
      try {
        const res = await fetchQuotes([symbol], {
          force: true,
          maxAgeMs: 0,
          maxWaitMs: initial ? 65000 : 0,
        });
        if (cancelled) return;
        const quote = res[symbol];
        if (quote) {
          setQuotes((prev) => ({ ...prev, [symbol]: quote }));
          setQuotesUpdatedAt(Date.now());
          setLiveError('');
        }
      } catch (err) {
        if (cancelled) return;
        if (err?.code === 'RATE_DEFERRED') return;
        setLiveError(err?.message || 'Live price update failed.');
      }
    };

    poll();
    timer = window.setInterval(poll, LIVE_QUOTE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [mode, symbol, apiKeyVersion, refreshNonce]);

  /* --------------------- live watchlist rotation poll ----------------- */

  useEffect(() => {
    if (mode !== 'live') return undefined;
    let cancelled = false;
    let rotate = 0;
    let timer = null;

    const tick = async () => {
      const others = watchlistRef.current.filter((s) => s !== symbolRef.current);
      if (!others.length) return;
      const batch = [];
      for (let i = 0; i < WATCHLIST_REFRESH_BATCH && i < others.length; i += 1) {
        batch.push(others[(rotate + i) % others.length]);
      }
      const unique = [...new Set(batch)];
      try {
        const res = await fetchQuotes(unique, { force: true, maxAgeMs: 0, maxWaitMs: 0 });
        if (cancelled) return;
        rotate = (rotate + WATCHLIST_REFRESH_BATCH) % others.length;
        if (Object.keys(res).length) {
          setQuotes((prev) => ({ ...prev, ...res }));
          setQuotesUpdatedAt(Date.now());
        }
      } catch (err) {
        if (cancelled) return;
        if (err?.code === 'RATE_DEFERRED' || err?.code === 'NETWORK' || err?.code === 'TIMEOUT') return;
        if (err?.code === 'INVALID_KEY' || err?.code === 'NO_API_KEY') setQuotesError(err.message);
      }
    };

    timer = window.setInterval(tick, LIVE_WATCHLIST_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [mode, symbol, watchlistKey, apiKeyVersion]);

  /* ------------------------ live candles refresh ---------------------- */

  useEffect(() => {
    if (mode !== 'live') return undefined;
    let cancelled = false;

    const refresh = async () => {
      try {
        const data = await getCandles(symbol, timeframe, { force: true, ttlMs: 0, maxWaitMs: 0 });
        if (cancelled || !data?.length) return;
        setCandles(data);
      } catch {
        /* silent background refresh; live quotes carry the price */
      }
    };

    const timer = window.setInterval(refresh, LIVE_CANDLES_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [mode, symbol, timeframe, apiKeyVersion, reloadNonce]);

  /* --------------------------- trade closing -------------------------- */

  const finalizeTrade = useCallback(
    (trade, exitPrice, reason, exitTime, notify = true) => {
      if (!trade) return null;
      const tradeMeta = getSymbolMeta(trade.symbol);
      const { pnl, pipsMoved } = computePnl({
        direction: trade.direction,
        entryPrice: trade.entryPrice,
        exitPrice,
        lots: trade.lots,
        meta: tradeMeta,
      });
      const rounded = Math.round(pnl * 100) / 100;
      const pips = Math.round(pipsMoved * 100) / 100;
      const record = {
        id: createId('tr'),
        kind: 'trade',
        symbol: trade.symbol,
        timeframe: trade.timeframe,
        mode: trade.mode,
        direction: trade.direction,
        entryPrice: trade.entryPrice,
        exitPrice,
        stopLoss: trade.stopLoss,
        takeProfit: trade.takeProfit,
        slPips: trade.slPips,
        tpPips: trade.tpPips,
        rr: trade.rr,
        lots: trade.lots,
        units: trade.units,
        riskPct: trade.riskPct,
        riskAmount: trade.riskAmount,
        pips,
        pnl: rounded,
        reason,
        openedAt: trade.openedAt,
        closedAt: new Date().toISOString(),
        exitTime: exitTime ?? Math.floor(Date.now() / 1000),
      };
      setTradeLog((prev) => [record, ...prev].slice(0, 100));
      setBalance((prev) => Math.max(0, Math.round((prev + rounded) * 100) / 100));
      setPaperTrade(null);
      if (notify) {
        showToast(
          `${reason} · ${trade.symbol} ${trade.direction === 'long' ? 'Long' : 'Short'} · ${fmtSignedUsd(rounded)}`,
          rounded < 0 ? 'info' : 'success',
        );
      }
      return record;
    },
    [showToast],
  );

  const closeTradeAtMarket = (reason = 'Closed at market', notify = true) => {
    if (!paperTrade) return false;
    const exitPrice = currentPriceRef.current;
    if (exitPrice == null || !Number.isFinite(exitPrice)) {
      setPaperTrade(null);
      return true;
    }
    finalizeTrade(paperTrade, exitPrice, reason, Math.floor(Date.now() / 1000), notify);
    return true;
  };

  // Live mode: close automatically when a tick touches SL or TP.
  useEffect(() => {
    if (mode !== 'live' || !paperTrade || !Number.isFinite(livePrice)) return;
    const hit = evaluateExitAtPrice(paperTrade, livePrice);
    if (hit) {
      finalizeTrade(
        paperTrade,
        hit.exitPrice,
        hit.reason === 'take_profit' ? 'Take profit' : 'Stop loss',
        Math.floor(Date.now() / 1000),
      );
    }
  }, [mode, paperTrade, livePrice, finalizeTrade]);

  /* ------------------------------ replay ------------------------------ */

  const advanceReplay = useCallback(
    (steps, { toStart = false } = {}) => {
      if (mode !== 'backtest' || !candles.length) return;
      const startIdx = clamp(cursor, 0, candles.length - 1);

      if (toStart) {
        if (paperTrade) {
          showToast('Close the active trade before rewinding.', 'info');
          return;
        }
        setCursor(0);
        return;
      }

      if (steps < 0) {
        if (paperTrade) {
          showToast('Close the active trade before stepping back.', 'info');
          return;
        }
        setCursor(Math.max(0, startIdx + steps));
        return;
      }

      const target = Math.min(candles.length - 1, startIdx + steps);
      if (target === startIdx) return;

      let idx = startIdx;
      let active = paperTrade;
      let closed = null;
      for (let i = startIdx + 1; i <= target; i += 1) {
        const bar = candles[i];
        if (active) {
          const hit = evaluatePositionOnCandle(active, bar);
          if (hit) {
            closed = { trade: active, ...hit, exitTime: bar.time };
            active = null;
          }
        }
        idx = i;
      }
      setCursor(idx);
      if (closed) {
        finalizeTrade(
          closed.trade,
          closed.exitPrice,
          closed.reason === 'take_profit' ? 'Take profit' : 'Stop loss',
          closed.exitTime,
        );
      }
    },
    [mode, candles, cursor, paperTrade, finalizeTrade, showToast],
  );

  useEffect(() => {
    if (mode !== 'backtest' || !playing) return undefined;
    if (!candles.length) {
      setPlaying(false);
      return undefined;
    }
    if (cursor >= candles.length - 1) {
      setPlaying(false);
      showToast('Reached the last candle in the replay.', 'info');
      return undefined;
    }
    const speedMeta = SPEED_OPTIONS.find((option) => option.id === speed) || SPEED_OPTIONS[1];
    const timer = window.setTimeout(() => {
      advanceReplay(1);
    }, speedMeta.ms);
    return () => window.clearTimeout(timer);
  }, [mode, playing, cursor, candles, speed, advanceReplay, showToast]);

  const togglePlay = () => {
    if (mode !== 'backtest') return;
    if (playing) {
      setPlaying(false);
      return;
    }
    if (loading || loadError || !candles.length) return;
    if (cursor >= candles.length - 1) {
      showToast('You are at the last candle. Rewind or step back first.', 'info');
      return;
    }
    if (tool !== 'cursor') setTool('cursor');
    setPlaying(true);
  };

  /* ---------------------------- navigation ---------------------------- */

  const handleToolChange = (next) => {
    if (next !== 'cursor' && playing) setPlaying(false);
    setTool(next);
  };

  const handleModeChange = (nextMode) => {
    if (nextMode === mode) return;
    if (paperTrade) {
      closeTradeAtMarket(nextMode === 'live' ? 'Closed on switch to Live' : 'Closed on switch to Backtest');
    }
    setPlaying(false);
    setTool('cursor');
    if (nextMode === 'backtest') {
      setCursor((prev) => clamp(prev, 0, Math.max(0, candles.length - 1)));
      setLiveError('');
    }
    setMode(nextMode);
  };

  const handleSelectSymbol = (raw) => {
    setSymbolPickerOpen(false);
    const clean = normalizeSymbolInput(raw) || String(raw || '').trim().toUpperCase();
    if (!clean || clean === symbol) return;
    if (paperTrade) closeTradeAtMarket('Closed on symbol switch');
    setPlaying(false);
    setTool('cursor');
    setLiveError('');
    setCandles([]);
    setLoading(true);
    setLoadError('');
    loadDrawingsFor(clean, timeframe);
    setSymbol(clean);
    const nextMeta = getSymbolMeta(clean);
    setSlPips(nextMeta.defaultSlPips);
    setTpPips(nextMeta.defaultTpPips);
    if (!CATALOG_MAP.has(clean)) {
      setCustomSymbols((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
    }
  };

  const handleTimeframeChange = (nextTimeframe) => {
    if (nextTimeframe === timeframe) return;
    if (paperTrade) closeTradeAtMarket('Closed on timeframe switch');
    setPlaying(false);
    setTool('cursor');
    setCandles([]);
    setLoading(true);
    setLoadError('');
    loadDrawingsFor(symbol, nextTimeframe);
    setTimeframe(nextTimeframe);
  };

  const handleToggleIndicator = (key) => {
    setIndicators((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleToggleStar = (raw) => {
    const clean = normalizeSymbolInput(raw) || raw;
    if (!clean) return;
    const starred = watchlist.includes(clean);
    if (starred) {
      setWatchlist(watchlist.filter((s) => s !== clean));
      showToast(`${clean} removed from watchlist.`, 'info');
    } else {
      setWatchlist([...watchlist, clean]);
      showToast(`${clean} added to watchlist.`, 'success');
      if (!CATALOG_MAP.has(clean)) {
        setCustomSymbols((prev) => (prev.includes(clean) ? prev : [...prev, clean]));
      }
    }
  };

  const handleRemoveFromWatchlist = (raw) => {
    const clean = normalizeSymbolInput(raw) || raw;
    if (!clean) return;
    setWatchlist(watchlist.filter((s) => s !== clean));
    showToast(`${clean} removed from watchlist.`, 'info');
  };

  const handleReload = () => {
    if (mode === 'backtest' && paperTrade) {
      showToast('Close the active trade before reloading candles.', 'info');
      return;
    }
    clearCandleCache(symbol, timeframe);
    setRefreshNonce((n) => n + 1);
    setReloadNonce((n) => n + 1);
    showToast('Refreshing candles and quotes…', 'info');
  };

  const handleSettingsSaved = (message) => {
    setSettingsOpen(false);
    setApiKeyVersion((v) => v + 1);
    setRefreshNonce((n) => n + 1);
    setQuotesError('');
    showToast(message || 'Settings saved.', 'success');
  };

  /* -------------------------- drawings + tools ------------------------ */

  const handleAddDrawing = (drawing) => {
    setDrawingHistory((prev) => [...prev, { ctx: ctxKey, drawings }]);
    setDrawings((prev) => [...prev, drawing]);
  };

  const handleUndoDrawing = () => {
    if (!drawingHistory.length) return;
    const last = drawingHistory[drawingHistory.length - 1];
    setDrawings(last.drawings);
    setDrawingHistory(drawingHistory.slice(0, -1));
  };

  const handleClearDrawings = () => {
    if (!drawings.length) return;
    setDrawingHistory((prev) => [...prev, { ctx: ctxKey, drawings }]);
    setDrawings([]);
    showToast('All drawings cleared. Use Undo to restore them.', 'info');
  };

  const handlePositionDrawn = (setupFromTool) => {
    if (!setupFromTool) return;
    setDirection(setupFromTool.direction);
    setSlPips(Math.round(setupFromTool.slPips * 10) / 10);
    setTpPips(Math.round(setupFromTool.tpPips * 10) / 10);
    showToast(
      `Position plan synced to Setup: ${setupFromTool.direction === 'long' ? 'Long' : 'Short'} · SL ${pipsText(setupFromTool.slPips)} · TP ${pipsText(setupFromTool.tpPips)}`,
      'info',
    );
  };

  /* --------------------------- paper trading -------------------------- */

  const handleOpenTrade = () => {
    if (paperTrade) {
      showToast('Close the open trade first.', 'info');
      return;
    }
    const calc = buildTradeSetup({
      direction,
      entry: currentPriceRef.current,
      slPips,
      tpPips,
      riskPct,
      balance,
      meta: symbolMeta,
    });
    if (!calc.valid) {
      showToast(calc.error, 'warn');
      return;
    }
    const entryTime =
      mode === 'live' ? Math.floor(Date.now() / 1000) : lastVisible ? lastVisible.time : Math.floor(Date.now() / 1000);
    const trade = {
      id: createId('pt'),
      symbol,
      timeframe,
      mode,
      direction,
      entryPrice: calc.entry,
      stopLoss: calc.stopLoss,
      takeProfit: calc.takeProfit,
      slPips: calc.slPips,
      tpPips: calc.tpPips,
      rr: calc.rr,
      lots: calc.lots,
      units: calc.units,
      riskPct,
      riskAmount: calc.riskAmount,
      rewardAmount: calc.rewardAmount,
      openedAt: new Date().toISOString(),
      entryTime,
    };
    setPaperTrade(trade);
    showToast(
      `${direction === 'long' ? 'Long' : 'Short'} paper trade opened at ${fmtPrice(trade.entryPrice, symbolMeta)} · SL ${pipsText(trade.slPips)} · TP ${pipsText(trade.tpPips)}`,
      'success',
    );
  };

  const handleLogSetup = () => {
    const calc = buildTradeSetup({
      direction,
      entry: currentPriceRef.current,
      slPips,
      tpPips,
      riskPct,
      balance,
      meta: symbolMeta,
    });
    if (!calc.valid) {
      showToast(calc.error, 'warn');
      return;
    }
    const record = {
      id: createId('su'),
      kind: 'setup',
      symbol,
      timeframe,
      mode,
      direction,
      entryPrice: calc.entry,
      stopLoss: calc.stopLoss,
      takeProfit: calc.takeProfit,
      slPips: calc.slPips,
      tpPips: calc.tpPips,
      rr: calc.rr,
      lots: calc.lots,
      units: calc.units,
      riskPct,
      riskAmount: calc.riskAmount,
      rewardAmount: calc.rewardAmount,
      createdAt: new Date().toISOString(),
    };
    setTradeLog((prev) => [record, ...prev].slice(0, 100));
    showToast(
      `Setup logged for ${symbol} · ${direction === 'long' ? 'Long' : 'Short'} · R:R 1:${calc.rr.toFixed(2)}`,
      'success',
    );
  };

  const handleCloseTrade = () => {
    if (!paperTrade) return;
    closeTradeAtMarket('Closed at market');
  };

  /* ------------------------------ render ------------------------------ */

  const replayDisabled = loading || Boolean(loadError) || !candles.length;
  const atStart = !candles.length || clamp(cursor, 0, candles.length - 1) <= 0;
  const atEnd = !candles.length || clamp(cursor, 0, candles.length - 1) >= candles.length - 1;

  return (
    <div className="mt-app">
      <header className="mt-topbar">
        <div className="mt-brand">
          <BrandMark />
          <span className="mt-brand-text">
            <strong>MAD Backtesting</strong>
            <em>CHARTS &amp; REPLAY</em>
          </span>
        </div>

        <button
          type="button"
          className="symbol-trigger"
          onClick={() => setSymbolPickerOpen(true)}
          aria-label={`Change symbol. Current symbol: ${symbol}`}
        >
          <span className="symbol-trigger-symbol">{symbol}</span>
          <span className="symbol-trigger-name">{symbolMeta.name}</span>
          <Search size={13} className="symbol-trigger-icon" />
        </button>

        <div className="mode-toggle" role="group" aria-label="Trading mode">
          <button
            type="button"
            className={mode === 'backtest' ? 'is-active' : ''}
            aria-pressed={mode === 'backtest'}
            onClick={() => handleModeChange('backtest')}
          >
            <Rewind size={13} /> Backtest
          </button>
          <button
            type="button"
            className={mode === 'live' ? 'is-active' : ''}
            aria-pressed={mode === 'live'}
            onClick={() => handleModeChange('live')}
          >
            <Activity size={13} /> Live
          </button>
        </div>

        <div className="price-block" aria-live="polite">
          <span className="price-value">{currentPrice != null && Number.isFinite(currentPrice) ? fmtPrice(currentPrice, symbolMeta) : '—'}</span>
          <span className={`price-change ${topChange.abs >= 0 ? 'is-up' : 'is-down'}`}>
            {topChange.abs >= 0 ? '+' : ''}
            {fmtPrice(topChange.abs, symbolMeta)} ({fmtPct(topChange.pct)})
          </span>
        </div>

        <div className="topbar-spacer" />

        <div className="topbar-actions">
          <button
            type="button"
            className="icon-button"
            aria-label="Data settings"
            title="Data settings"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className={`icon-button${!rightCollapsed ? ' is-active' : ''}`}
            aria-label={rightCollapsed ? 'Show watchlist and setup panel' : 'Hide watchlist and setup panel'}
            title={rightCollapsed ? 'Show right panel' : 'Hide right panel'}
            onClick={() => setRightCollapsed((v) => !v)}
          >
            {rightCollapsed ? <PanelRightOpen size={16} /> : <PanelRightClose size={16} />}
          </button>
        </div>
      </header>

      <div className="mt-subbar">
        <div className="tf-group" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf.id}
              type="button"
              className={`tf-btn${tf.id === timeframe ? ' is-active' : ''}`}
              aria-pressed={tf.id === timeframe}
              title={`${tf.barLabel} candles`}
              onClick={() => handleTimeframeChange(tf.id)}
            >
              {tf.label}
            </button>
          ))}
        </div>

        <span className="subbar-divider" aria-hidden="true" />

        {mode === 'backtest' ? (
          <>
            <div className="replay-controls" role="group" aria-label="Replay controls">
              <button
                type="button"
                className="rc-btn"
                aria-label="Rewind to first candle"
                title="Rewind to start"
                disabled={replayDisabled || atStart}
                onClick={() => {
                  setPlaying(false);
                  advanceReplay(0, { toStart: true });
                }}
              >
                <Rewind size={15} />
              </button>
              <button
                type="button"
                className="rc-btn"
                aria-label="Step back one candle"
                title="Step back 1 bar"
                disabled={replayDisabled || atStart}
                onClick={() => {
                  setPlaying(false);
                  advanceReplay(-1);
                }}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                className={`rc-play${playing ? ' is-playing' : ''}`}
                aria-label={playing ? 'Pause replay' : 'Play replay'}
                aria-pressed={playing}
                title={playing ? 'Pause replay' : 'Play replay'}
                disabled={replayDisabled}
                onClick={togglePlay}
              >
                {playing ? <Pause size={13} /> : <Play size={13} />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                className="rc-btn"
                aria-label="Step forward one candle"
                title="Step forward 1 bar"
                disabled={replayDisabled || atEnd}
                onClick={() => {
                  setPlaying(false);
                  advanceReplay(1);
                }}
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                className="rc-btn"
                aria-label="Skip forward 10 candles"
                title="Skip forward 10 bars"
                disabled={replayDisabled || atEnd}
                onClick={() => {
                  setPlaying(false);
                  advanceReplay(10);
                }}
              >
                <FastForward size={15} />
              </button>
            </div>

            <div className="replay-progress" aria-hidden="true">
              <span className="replay-bar">
                <i style={{ width: `${clamp(replayPercent, 0, 100)}%` }} />
              </span>
              <span className="replay-count">
                {candles.length ? `${clamp(cursor + 1, 1, candles.length)} / ${candles.length}` : '—'}
              </span>
            </div>

            <label className="speed-control">
              <span>Speed</span>
              <select
                className="speed-select"
                value={speed}
                onChange={(event) => setSpeed(event.target.value)}
                aria-label="Replay speed"
              >
                {SPEED_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <>
            <div className={`live-pill${liveError ? ' has-error' : ''}`}>
              <i className="status-dot" />
              <span>{liveError ? 'Live updates paused' : 'Live market'}</span>
            </div>
            <span
              className="live-updated"
              title={liveError || (liveQuote?.updatedAt ? `Last quote ${new Date(liveQuote.updatedAt).toLocaleTimeString()}` : '')}
            >
              {liveError
                ? liveError
                : liveQuote?.updatedAt
                  ? `Quote ${fmtTime(liveQuote.updatedAt)} · every ${LIVE_QUOTE_POLL_MS / 1000}s`
                  : `Polling every ${LIVE_QUOTE_POLL_MS / 1000}s`}
            </span>
          </>
        )}

        <div className="subbar-spacer" />

        <button
          type="button"
          className="refresh-btn"
          onClick={handleReload}
          disabled={loading || (mode === 'backtest' && Boolean(paperTrade))}
          title={mode === 'backtest' && paperTrade ? 'Close the active trade before reloading' : 'Refresh candles'}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      <div className="mt-workspace">
        <DrawingToolbar
          tool={tool}
          onToolChange={handleToolChange}
          canUndo={drawingHistory.length > 0}
          onUndo={handleUndoDrawing}
          onClear={handleClearDrawings}
          hasDrawings={drawings.length > 0}
        />

        <main className="chart-column">
          <TradingChart
            candles={visibleCandles}
            symbol={symbol}
            symbolMeta={symbolMeta}
            timeframe={timeframe}
            resetKey={resetKey}
            mode={mode}
            indicators={indicators}
            drawings={drawings}
            onAddDrawing={handleAddDrawing}
            tool={tool}
            onToolChange={setTool}
            onPositionDrawn={handlePositionDrawn}
            paperTrade={paperTrade}
            currentPrice={currentPrice}
            loading={loading}
            error={loadError}
            hasKey={hasKey}
            onRetry={handleReload}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </main>

        {rightCollapsed ? (
          <aside className="right-rail" aria-label="Collapsed right panel">
            <button
              type="button"
              className="rail-btn"
              aria-label="Show watchlist and setup panel"
              title="Show watchlist & setup panel"
              onClick={() => setRightCollapsed(false)}
            >
              <PanelRightOpen size={16} />
            </button>
            <span className="rail-label">Watchlist · Setup</span>
          </aside>
        ) : (
          <aside className="right-panel" aria-label="Watchlist, indicators, setup and trade log">
            <RightSidebar
              watchlist={watchlist}
              quotes={quotes}
              activeSymbol={symbol}
              quotesError={quotesError}
              quotesLoading={quotesLoading}
              quotesUpdatedAt={quotesUpdatedAt}
              onSelectSymbol={handleSelectSymbol}
              onRemoveFromWatchlist={handleRemoveFromWatchlist}
              onOpenPicker={() => setSymbolPickerOpen(true)}
              onRetryQuotes={() => {
                setQuotesError('');
                setRefreshNonce((n) => n + 1);
              }}
              indicators={indicators}
              onToggleIndicator={handleToggleIndicator}
              symbolMeta={symbolMeta}
              currentPrice={currentPrice}
              mode={mode}
              balance={balance}
              onBalanceChange={setBalance}
              riskPct={riskPct}
              onRiskPctChange={setRiskPct}
              direction={direction}
              onDirectionChange={setDirection}
              slPips={slPips}
              onSlPipsChange={setSlPips}
              tpPips={tpPips}
              onTpPipsChange={setTpPips}
              setup={setup}
              paperTrade={paperTrade}
              openPnl={openPnl}
              onOpenTrade={handleOpenTrade}
              onLogSetup={handleLogSetup}
              onCloseTrade={handleCloseTrade}
              tradeLog={tradeLog}
            />
          </aside>
        )}
      </div>

      <SymbolPicker
        open={symbolPickerOpen}
        onClose={() => setSymbolPickerOpen(false)}
        currentSymbol={symbol}
        watchlist={watchlist}
        customSymbols={customSymbols}
        onSelect={handleSelectSymbol}
        onToggleStar={handleToggleStar}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={handleSettingsSaved}
      />

      {toast ? (
        <div className={`toast toast-${toast.kind}`} role="status">
          <span className="toast-icon">
            {toast.kind === 'success' ? <Check size={13} /> : toast.kind === 'warn' ? <CircleAlert size={13} /> : <Info size={13} />}
          </span>
          <span>{toast.text}</span>
        </div>
      ) : null}
    </div>
  );
}
