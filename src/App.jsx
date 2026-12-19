import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FastForward,
  History,
  Info,
  Link2,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  Scissors,
  Search,
  Settings,
  SkipForward,
  Trash2,
  Upload,
} from 'lucide-react';
import { computePnl, evaluatePositionOnCandle, getOpenPnl } from './utils/calc.js';
import { fmtCandleTime, fmtPct, fmtPrice, fmtSignedUsd, fmtTime } from './utils/format.js';
import {
  DEFAULT_SYMBOL,
  DEFAULT_SPEED,
  DEFAULT_TIMEFRAME,
  QUOTE_MEM_MAX_AGE_MS,
  SPEED_OPTIONS,
  TIMEFRAMES,
  WATCHLIST_CHUNK_SIZE,
} from './trading/config.js';
import {
  CATALOG_MAP,
  buildTradeSetup,
  createId,
  evaluateExitAtPrice,
  getSymbolMeta,
  getTimeframeMeta,
  normalizeSymbolInput,
  pipsText,
  positionLevels,
} from './trading/market.js';
import { clearCandleCache, fetchQuotes, getApiKey, getCandles, hasApiKey } from './trading/marketData.js';
import { applyPriceTickToCandles, startLivePriceStream } from './trading/liveFeed.js';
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
import AuthScreen from './trading/AuthScreen.jsx';
import BacktestTradeLog from './trading/BacktestTradeLog.jsx';
import CsvImportModal from './trading/CsvImportModal.jsx';
import { deleteCsvDataset, loadCsvCandles } from './trading/csvEngine.js';
import { getSessionUser, onAuthStateChange, signOut as supabaseSignOut } from './services/authService.js';
import {
  clearBacktestTrades,
  deleteBacktestTrade,
  ensureJournalSession,
  fetchBacktestTrades,
  fetchSymbolDrawings,
  saveBacktestTrade,
  saveSymbolDrawings,
} from './trading/cloudLog.js';

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/** Default replay cut for a freshly loaded dataset. */
function defaultReplayIndex(length) {
  if (length <= 1) return 0;
  return Math.min(Math.max(1, Math.floor((length - 1) * 0.62)), Math.max(0, length - 8));
}

/** Index of the last candle whose open time is at or before the timestamp. */
function lastBarIndexAtOrBefore(candles, timestamp) {
  let lo = 0;
  let hi = candles.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= timestamp) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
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

function Workspace({ user }) {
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
  const [rr, setRr] = useState(ws.rr);
  const [riskMode, setRiskMode] = useState(ws.riskMode);
  const [fixedRiskUsd, setFixedRiskUsd] = useState(ws.fixedRiskUsd);
  const [magnet, setMagnet] = useState(Boolean(ws.magnet));
  const [syncDrawings, setSyncDrawings] = useState(ws.syncDrawings !== false);
  const [selectedDrawingId, setSelectedDrawingId] = useState(null);
  const [selectBarMode, setSelectBarMode] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cloudState, setCloudState] = useState('local');
  const [drawingsCloudState, setDrawingsCloudState] = useState('local');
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
  // One shared replay cut (Unix seconds) for every timeframe. The visible
  // bar index is derived from this timestamp for the active dataset.
  const [replayTimestamp, setReplayTimestamp] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tool, setTool] = useState('cursor');

  const drawingsSymbolRef = useRef(DEFAULT_SYMBOL);
  const chartColumnRef = useRef(null);
  const [drawings, setDrawings] = useState(() => loadDrawings(DEFAULT_SYMBOL));
  const [drawingHistory, setDrawingHistory] = useState([]);
  const [redoHistory, setRedoHistory] = useState([]);

  /* --------------------------- quotes + trades ------------------------ */

  const [quotes, setQuotes] = useState({});
  const [quotesError, setQuotesError] = useState('');
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [quotesUpdatedAt, setQuotesUpdatedAt] = useState(0);
  const [liveError, setLiveError] = useState('');
  const [liveStatus, setLiveStatus] = useState('connecting');

  const [paperTrade, setPaperTrade] = useState(null);
  const [tradeLog, setTradeLog] = useState(() => loadTrades());

  const [symbolPickerOpen, setSymbolPickerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvMeta, setCsvMeta] = useState(null);
  const [dataSource, setDataSource] = useState('api');
  const [toast, setToast] = useState(null);

  /* ------------------------------- refs ------------------------------- */

  const toastTimerRef = useRef(null);
  const modeRef = useRef(mode);
  const symbolRef = useRef(symbol);
  const watchlistRef = useRef(watchlist);
  const currentPriceRef = useRef(null);
  const balanceRef = useRef(balance);
  const tradeLogRef = useRef(tradeLog);
  const drawingsRef = useRef(drawings);
  const timeframeRef = useRef(timeframe);
  const candlesRef = useRef(candles);
  const liveTickRef = useRef(null);
  const replayTimestampRef = useRef(replayTimestamp);
  const pendingDrawingSaveRef = useRef(null);
  const schemaToastShownRef = useRef(false);
  modeRef.current = mode;
  symbolRef.current = symbol;
  watchlistRef.current = watchlist;
  balanceRef.current = balance;
  tradeLogRef.current = tradeLog;
  drawingsRef.current = drawings;
  timeframeRef.current = timeframe;
  candlesRef.current = candles;
  replayTimestampRef.current = replayTimestamp;

  /* ------------------------------ derived ----------------------------- */

  const symbolMeta = useMemo(() => getSymbolMeta(symbol), [symbol]);
  const watchlistKey = watchlist.join('|');
  const hasKey = hasApiKey();

  const cursor = useMemo(() => {
    if (!candles.length) return 0;
    const ts = Number(replayTimestamp);
    if (!Number.isFinite(ts) || ts <= 0) return defaultReplayIndex(candles.length);
    const idx = lastBarIndexAtOrBefore(candles, ts);
    return idx < 0 ? 0 : idx;
  }, [candles, replayTimestamp]);

  const visibleCandles = useMemo(() => {
    if (mode !== 'backtest') return candles;
    if (!candles.length) return [];
    return candles.slice(0, cursor + 1);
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

  const effectiveRiskPct = riskMode === 'usd' ? (balance > 0 ? (fixedRiskUsd / balance) * 100 : 0) : riskPct;
  const selectedDrawing = useMemo(
    () => drawings.find((item) => item.id === selectedDrawingId) || null,
    [drawings, selectedDrawingId],
  );
  const selectedPositionTool = useMemo(() => {
    if (!selectedDrawing || (selectedDrawing.type !== 'long' && selectedDrawing.type !== 'short')) return null;
    return positionLevels(selectedDrawing, symbolMeta);
  }, [selectedDrawing, symbolMeta]);

  const computeSetupFor = (dir) => {
    const tool = selectedPositionTool && selectedPositionTool.direction === dir ? selectedPositionTool : null;
    if (tool) {
      return buildTradeSetup({
        direction: dir,
        entry: tool.entryPrice,
        slPips: tool.slPips,
        tpPips: tool.tpPips,
        riskPct: effectiveRiskPct,
        balance,
        meta: symbolMeta,
      });
    }
    return buildTradeSetup({
      direction: dir,
      entry: currentPrice,
      slPips,
      tpPips: slPips * rr,
      riskPct: effectiveRiskPct,
      balance,
      meta: symbolMeta,
    });
  };

  const setup = useMemo(
    () => computeSetupFor(direction),
    [direction, selectedPositionTool, currentPrice, slPips, rr, effectiveRiskPct, balance, symbolMeta],
  );
  const setupLong = useMemo(
    () => computeSetupFor('long'),
    [selectedPositionTool, currentPrice, slPips, rr, effectiveRiskPct, balance, symbolMeta],
  );
  const setupShort = useMemo(
    () => computeSetupFor('short'),
    [selectedPositionTool, currentPrice, slPips, rr, effectiveRiskPct, balance, symbolMeta],
  );

  useEffect(() => {
    if (!selectedPositionTool) return;
    setDirection(selectedPositionTool.direction);
    setSlPips(Math.round(selectedPositionTool.slPips * 10) / 10);
    setTpPips(Math.round(selectedPositionTool.tpPips * 10) / 10);
    setRr(selectedPositionTool.rr);
    // Only sync when the selected position tool changes values or selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDrawingId, selectedPositionTool?.direction, selectedPositionTool?.rr, selectedPositionTool?.slPips, selectedPositionTool?.entryPrice, selectedPositionTool?.stopLoss]);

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

  const chartDrawings = useMemo(() => {
    if (syncDrawings) return drawings;
    return drawings.filter((item) => !item.timeframe || item.timeframe === timeframe);
  }, [drawings, syncDrawings, timeframe]);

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

  /* --------------------------- cloud trade log ------------------------ */

  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    (async () => {
      try {
        await ensureJournalSession(user);
        const rows = await fetchBacktestTrades(user.id);
        if (cancelled) return;
        setCloudState('synced');
        if (rows.length) {
          setTradeLog(rows);
          return;
        }
        const localBacktest = tradeLogRef.current.filter((t) => t && t.kind === 'trade' && t.mode !== 'live');
        if (localBacktest.length) {
          for (const item of localBacktest) {
            try {
              await saveBacktestTrade(user, item);
            } catch {
              /* keep the other local rows */
            }
          }
          if (!cancelled) setTradeLog(localBacktest.map((t) => ({ ...t, cloud: true })));
        }
      } catch (err) {
        if (cancelled) return;
        setCloudState('error');
        schemaToastShownRef.current = true;
        showToast(err?.message || 'Could not load the cloud trade log.', 'warn');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, showToast]);

  const handleDeleteTrade = async (id) => {
    setTradeLog((prev) => prev.filter((item) => item.id !== id));
    if (user?.id && cloudState === 'synced') {
      try {
        await deleteBacktestTrade(user.id, id);
      } catch (err) {
        showToast(err?.message || 'Could not delete the trade from Supabase.', 'warn');
      }
    }
  };

  const handleResetSession = async () => {
    setTradeLog((prev) => prev.filter((item) => !(item && item.kind !== 'setup' && item.mode !== 'live')));
    if (user?.id && cloudState === 'synced') {
      try {
        await clearBacktestTrades(user.id);
      } catch (err) {
        showToast(err?.message || 'Could not reset the trade log in Supabase.', 'warn');
      }
    }
    showToast('Backtest trade log reset.', 'success');
  };

  const handleSignOut = async () => {
    setPlaying(false);
    await supabaseSignOut();
  };

  /* --------------------------- persistence ---------------------------- */

  useEffect(() => {
    saveWorkspace({
      watchlist,
      customSymbols,
      balance,
      riskPct,
      riskMode,
      fixedRiskUsd,
      rr,
      magnet,
      direction,
      slPips,
      tpPips,
      speed,
      rightPanelCollapsed: rightCollapsed,
      indicators,
      syncDrawings,
    });
  }, [watchlist, customSymbols, balance, riskPct, riskMode, fixedRiskUsd, rr, magnet, syncDrawings, direction, slPips, tpPips, speed, rightCollapsed, indicators]);

  useEffect(() => {
    saveTrades(tradeLog);
  }, [tradeLog]);

  // Drawings are stored once per symbol and shared across every timeframe.
  useEffect(() => {
    if (drawingsSymbolRef.current !== symbol) return;
    saveDrawings(symbol, drawings);
    if (!user?.id || drawingsCloudState !== 'synced') return;
    const targetSymbol = symbol;
    const snapshot = drawings;
    const previous = pendingDrawingSaveRef.current;
    if (previous) {
      window.clearTimeout(previous.timer);
      if (previous.symbol !== targetSymbol) previous.flush();
    }
    const entry = {
      symbol: targetSymbol,
      timer: null,
      flush: () => {
        saveSymbolDrawings(user, targetSymbol, snapshot).catch((err) => {
          setDrawingsCloudState('error');
          if (!schemaToastShownRef.current) {
            schemaToastShownRef.current = true;
            showToast(err?.message || 'Could not save drawings to Supabase.', 'warn');
          }
        });
      },
    };
    entry.timer = window.setTimeout(() => {
      if (pendingDrawingSaveRef.current === entry) pendingDrawingSaveRef.current = null;
      entry.flush();
    }, 600);
    pendingDrawingSaveRef.current = entry;
  }, [symbol, drawings, user, drawingsCloudState, showToast]);

  useEffect(
    () => () => {
      const pending = pendingDrawingSaveRef.current;
      if (pending) {
        window.clearTimeout(pending.timer);
        pending.flush();
        pendingDrawingSaveRef.current = null;
      }
    },
    [],
  );

  // Cloud drawings: one saved list per user + symbol.
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    const targetSymbol = symbol;
    const localSnapshot = JSON.stringify(drawingsRef.current);
    // Drop a queued save for this symbol until the cloud copy is loaded, so
    // an old or partial local list cannot overwrite newer cloud drawings.
    const pending = pendingDrawingSaveRef.current;
    if (pending) {
      window.clearTimeout(pending.timer);
      pendingDrawingSaveRef.current = null;
      if (pending.symbol !== targetSymbol) pending.flush();
    }
    setDrawingsCloudState('local');
    (async () => {
      try {
        const remote = await fetchSymbolDrawings(user.id, targetSymbol);
        if (cancelled) return;
        setDrawingsCloudState('synced');
        if (remote.length) {
          if (JSON.stringify(drawingsRef.current) === localSnapshot) {
            saveDrawings(targetSymbol, remote);
            setDrawings(remote);
            setDrawingHistory([]);
            setRedoHistory([]);
            setSelectedDrawingId(null);
          } else {
            await saveSymbolDrawings(user, targetSymbol, drawingsRef.current);
          }
        } else if (drawingsRef.current.length) {
          await saveSymbolDrawings(user, targetSymbol, drawingsRef.current);
        }
      } catch (err) {
        if (cancelled) return;
        setDrawingsCloudState('error');
        if (!schemaToastShownRef.current) {
          schemaToastShownRef.current = true;
          showToast(err?.message || 'Could not load drawings from Supabase.', 'warn');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, symbol, showToast]);

  const loadDrawingsFor = (nextSymbol) => {
    drawingsSymbolRef.current = nextSymbol;
    setDrawings(loadDrawings(nextSymbol));
    setDrawingHistory([]);
    setRedoHistory([]);
    setSelectedDrawingId(null);
    setSelectBarMode(false);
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
        let data = null;
        let source = 'api';
        let csvInfo = null;

        // Backtest mode prefers the local CSV base data, resampled offline to
        // the active timeframe. Live mode always uses the Twelve Data path.
        if (modeRef.current === 'backtest') {
          try {
            const loaded = await loadCsvCandles(symbol, getTimeframeMeta(timeframe));
            if (loaded && loaded.candles.length) {
              data = loaded.candles;
              source = 'csv';
              csvInfo = loaded.meta;
            }
          } catch {
            // Fall through to the API when local CSV storage cannot be read.
          }
        }

        if (cancelled) return;
        if (!data) {
          data = await getCandles(symbol, timeframe);
          if (cancelled) return;
        }

        setCsvMeta(csvInfo);
        setDataSource(source);
        // Keep the shared replay cut when switching timeframes. Only set a
        // default cut when there is no timestamp yet or it is before the data.
        const currentTs = replayTimestampRef.current;
        if (!currentTs || currentTs < data[0].time) {
          const nextTs = data[defaultReplayIndex(data.length)].time;
          replayTimestampRef.current = nextTs;
          setReplayTimestamp(nextTs);
        }
        const pendingTick = liveTickRef.current;
        const nextData =
          modeRef.current === 'live' && pendingTick && pendingTick.symbol === symbol
            ? applyPriceTickToCandles(data, pendingTick, getTimeframeMeta(timeframe), getSymbolMeta(symbol)) || data
            : data;
        setCandles(nextData);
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
  }, [symbol, timeframe, reloadNonce, apiKeyVersion, mode]);

  /* --------------------- watchlist quote loading ---------------------- */

  useEffect(() => {
    // Live prices come from the WebSocket for the active symbol only, so do
    // not spend REST credits on watchlist quote polling in Live mode.
    if (mode === 'live') {
      setQuotesLoading(false);
      return undefined;
    }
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
  }, [mode, watchlistKey, apiKeyVersion, refreshNonce]);

  /* ----------------------- live price WebSocket ----------------------- */

  useEffect(() => {
    if (mode !== 'live') return undefined;
    if (!hasKey) {
      setLiveStatus('closed');
      setLiveError('No Twelve Data API key is set. Open Settings and add a key.');
      return undefined;
    }
    const activeSymbol = symbol;
    const activeMeta = getSymbolMeta(activeSymbol);
    setLiveError('');
    setLiveStatus('connecting');
    liveTickRef.current = null;

    const stop = startLivePriceStream({
      apiKey: getApiKey(),
      symbol: activeMeta.apiSymbol,
      onStatus: (next) => {
        setLiveStatus(next);
        if (next === 'live') setLiveError('');
      },
      onError: (message) => {
        setLiveError(message || 'Live price feed error.');
      },
      onTick: (tick) => {
        const price = Number(tick.price);
        if (!Number.isFinite(price) || price <= 0) return;
        liveTickRef.current = { symbol: activeSymbol, price, timestamp: tick.timestamp };
        const tf = getTimeframeMeta(timeframeRef.current);
        setCandles((prev) => applyPriceTickToCandles(prev, tick, tf, activeMeta) || prev);
        setQuotes((prev) => {
          const existing = prev[activeSymbol];
          const prevClose = Number(existing?.previousClose);
          const baseline = Number(existing?.baselinePrice);
          const lastCandle = candlesRef.current[candlesRef.current.length - 1];
          const fallback =
            lastCandle && Number.isFinite(lastCandle.close) && lastCandle.close > 0 ? lastCandle.close : price;
          const base =
            Number.isFinite(prevClose) && prevClose > 0
              ? prevClose
              : Number.isFinite(baseline) && baseline > 0
                ? baseline
                : fallback;
          const change = price - base;
          const percentChange = base > 0 ? (change / base) * 100 : 0;
          return {
            ...prev,
            [activeSymbol]: {
              ...(existing || {}),
              symbol: activeMeta.apiSymbol,
              apiSymbol: activeMeta.apiSymbol,
              name: existing?.name || activeMeta.name || '',
              price,
              previousClose: base,
              baselinePrice: base,
              change,
              percentChange,
              updatedAt: Date.now(),
            },
          };
        });
        setQuotesUpdatedAt(Date.now());
      },
    });

    return () => {
      stop();
      liveTickRef.current = null;
    };
  }, [mode, symbol, hasKey, apiKeyVersion]);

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
      const outcome = rounded > 0.005 ? 'win' : rounded < -0.005 ? 'loss' : 'breakeven';
      const balanceBefore = balanceRef.current || 1;
      const rMultiple = trade.riskAmount > 0 ? rounded / trade.riskAmount : 0;
      const record = {
        id: createId('tr'),
        kind: 'trade',
        symbol: trade.symbol,
        timeframe: trade.timeframe,
        mode: trade.mode === 'live' ? 'live' : 'backtest',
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
        pnlPct: balanceBefore > 0 ? (rounded / balanceBefore) * 100 : 0,
        rMultiple,
        outcome,
        status: outcome,
        reason,
        openedAt: trade.openedAt,
        closedAt: new Date().toISOString(),
        entryTime: trade.entryTime,
        exitTime: exitTime ?? Math.floor(Date.now() / 1000),
        createdAt: new Date().toISOString(),
      };
      setTradeLog((prev) => [record, ...prev].slice(0, 500));
      setBalance((prev) => Math.max(0, Math.round((prev + rounded) * 100) / 100));
      setPaperTrade(null);
      if (notify) {
        showToast(
          `${reason} · ${trade.symbol} ${trade.direction === 'long' ? 'Long' : 'Short'} · ${fmtSignedUsd(rounded)} · ${rMultiple >= 0 ? '+' : ''}${rMultiple.toFixed(2)}R`,
          rounded < 0 ? 'info' : 'success',
        );
      }
      if (user?.id && cloudState === 'synced') {
        saveBacktestTrade(user, record).catch((err) => {
          setCloudState('error');
          showToast(err?.message || 'Could not save the trade to Supabase.', 'warn');
        });
      }
      return record;
    },
    [showToast, user, cloudState],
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
        setReplayTimestamp(candles[0].time);
        return;
      }

      if (steps < 0) {
        if (paperTrade) {
          showToast('Close the active trade before stepping back.', 'info');
          return;
        }
        const prevIdx = Math.max(0, startIdx + steps);
        setReplayTimestamp(candles[prevIdx].time);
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
      setReplayTimestamp(candles[idx].time);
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
    if (next !== 'cursor') {
      setSelectBarMode(false);
      setSelectedDrawingId(null);
    }
    setTool(next);
  };

  const handleModeChange = (nextMode) => {
    if (nextMode === mode) return;
    if (paperTrade) {
      closeTradeAtMarket(nextMode === 'live' ? 'Closed on switch to Live' : 'Closed on switch to Backtest');
    }
    setPlaying(false);
    setTool('cursor');
    setSelectBarMode(false);
    setSelectedDrawingId(null);
    if (nextMode === 'live') {
      setLogOpen(false);
      setLiveError('');
      setLiveStatus('connecting');
    }
    if (nextMode === 'backtest') {
      setLiveError('');
      liveTickRef.current = null;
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
    loadDrawingsFor(clean);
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
    setSelectBarMode(false);
    setSelectedDrawingId(null);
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
    showToast(csvMeta ? 'Reloading local CSV candles…' : 'Refreshing candles and quotes…', 'info');
  };

  const handleOpenCsv = () => {
    if (paperTrade) {
      showToast('Close the active trade before importing CSV data.', 'info');
      return;
    }
    setCsvOpen(true);
  };

  const handleCsvImported = (meta) => {
    setCsvOpen(false);
    setCsvMeta(meta);
    setReloadNonce((n) => n + 1);
    showToast(`CSV imported for ${symbol}: ${meta.count.toLocaleString('en-US')} base bars. Using local data.`, 'success');
  };

  const handleClearCsv = async () => {
    if (paperTrade) {
      showToast('Close the active trade before clearing CSV data.', 'info');
      return;
    }
    try {
      await deleteCsvDataset(symbol);
      setCsvMeta(null);
      setCsvOpen(false);
      setDataSource('api');
      setReloadNonce((n) => n + 1);
      showToast(`CSV data cleared for ${symbol}. Switching back to Twelve Data.`, 'info');
    } catch (err) {
      showToast(err?.message || 'Could not clear the CSV data.', 'warn');
      throw err;
    }
  };

  const handleSettingsSaved = (message) => {
    setSettingsOpen(false);
    setApiKeyVersion((v) => v + 1);
    setRefreshNonce((n) => n + 1);
    setQuotesError('');
    showToast(message || 'Settings saved.', 'success');
  };

  /* -------------------------- drawings + tools ------------------------ */

  const pushDrawingHistory = (snapshot) => {
    setDrawingHistory((prev) => [...prev, { drawings: snapshot }].slice(-60));
    setRedoHistory([]);
  };

  const handleAddDrawing = (drawing) => {
    pushDrawingHistory(drawings);
    const next = drawing.timeframe ? drawing : { ...drawing, timeframe };
    setDrawings((prev) => [...prev, next]);
  };

  const handleUpdateDrawing = (updated) => {
    if (!updated) return;
    pushDrawingHistory(drawings);
    setDrawings((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  };

  const handleDeleteDrawing = (id) => {
    pushDrawingHistory(drawings);
    setDrawings((prev) => prev.filter((item) => item.id !== id));
    setSelectedDrawingId((prev) => (prev === id ? null : prev));
  };

  const handleCloneDrawing = (id) => {
    const source = drawings.find((item) => item.id === id);
    if (!source) return;
    const clone = {
      ...source,
      id: createId('d'),
      locked: false,
      timeframe,
      points: source.points.map((p) => ({ ...p })),
    };
    pushDrawingHistory(drawings);
    setDrawings((prev) => [...prev, clone]);
    setSelectedDrawingId(clone.id);
    showToast('Drawing cloned.', 'info');
  };

  const handleToggleLock = (id) => {
    pushDrawingHistory(drawings);
    setDrawings((prev) => prev.map((item) => (item.id === id ? { ...item, locked: !item.locked } : item)));
  };

  const handleUndoDrawing = () => {
    if (!drawingHistory.length) return;
    const last = drawingHistory[drawingHistory.length - 1];
    setRedoHistory((prev) => [...prev, { drawings }].slice(-60));
    setDrawingHistory((prev) => prev.slice(0, -1));
    setDrawings(last.drawings);
    setSelectedDrawingId(null);
  };

  const handleRedoDrawing = () => {
    if (!redoHistory.length) return;
    const next = redoHistory[redoHistory.length - 1];
    setDrawingHistory((prev) => [...prev, { drawings }].slice(-60));
    setRedoHistory((prev) => prev.slice(0, -1));
    setDrawings(next.drawings);
    setSelectedDrawingId(null);
  };

  const handleToggleSyncDrawings = () => {
    const next = !syncDrawings;
    setSyncDrawings(next);
    setSelectedDrawingId(null);
    setDrawingHistory([]);
    setRedoHistory([]);
    showToast(`Sync Drawings Across Timeframes: ${next ? 'On' : 'Off'}`, 'info');
  };

  const handleClearDrawings = () => {
    if (!drawings.length) return;
    pushDrawingHistory(drawings);
    setDrawings([]);
    setSelectedDrawingId(null);
    showToast('All drawings cleared. Use Undo to restore them.', 'info');
  };

  const handlePositionDrawn = (setupFromTool) => {
    if (!setupFromTool) return;
    setDirection(setupFromTool.direction);
    setSlPips(Math.round(setupFromTool.slPips * 10) / 10);
    setTpPips(Math.round(setupFromTool.tpPips * 10) / 10);
    if (Number.isFinite(Number(setupFromTool.rr)) && Number(setupFromTool.rr) > 0) setRr(Number(setupFromTool.rr));
    showToast(
      `Position plan synced to Setup: ${setupFromTool.direction === 'long' ? 'Long' : 'Short'} · SL ${pipsText(setupFromTool.slPips)} · TP ${pipsText(setupFromTool.tpPips)} · R:R 1:${Number(setupFromTool.rr || 2).toFixed(2)}`,
      'info',
    );
  };

  const handleRrChange = (value) => {
    const next = Number(value);
    if (!Number.isFinite(next) || next <= 0) return;
    const clamped = Math.min(100, Math.max(0.1, next));
    setRr(clamped);
    setTpPips(Math.round(slPips * clamped * 100) / 100);
    if (selectedDrawing && (selectedDrawing.type === 'long' || selectedDrawing.type === 'short') && !selectedDrawing.locked) {
      const updated = { ...selectedDrawing, rr: clamped };
      pushDrawingHistory(drawings);
      setDrawings((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    }
  };

  const handleSlPipsChange = (value) => {
    const next = Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0.1;
    setSlPips(next);
    setTpPips(Math.round(next * rr * 100) / 100);
  };

  /* --------------------------- paper trading -------------------------- */

  const handleOpenTrade = (overrideDirection) => {
    if (mode !== 'backtest') return;
    if (paperTrade) {
      showToast('Close the open trade first.', 'info');
      return;
    }
    const dir = overrideDirection === 'long' || overrideDirection === 'short' ? overrideDirection : direction;
    const calc = computeSetupFor(dir);
    if (!calc.valid) {
      showToast(calc.error, 'warn');
      return;
    }
    const entryTime = lastVisible ? lastVisible.time : Math.floor(Date.now() / 1000);
    const trade = {
      id: createId('pt'),
      symbol,
      timeframe,
      mode: 'backtest',
      direction: dir,
      entryPrice: calc.entry,
      stopLoss: calc.stopLoss,
      takeProfit: calc.takeProfit,
      slPips: calc.slPips,
      tpPips: calc.tpPips,
      rr: calc.rr,
      lots: calc.lots,
      units: calc.units,
      riskPct: effectiveRiskPct,
      riskAmount: calc.riskAmount,
      rewardAmount: calc.rewardAmount,
      openedAt: new Date().toISOString(),
      entryTime,
    };
    setPaperTrade(trade);
    showToast(
      `${dir === 'long' ? 'Long' : 'Short'} paper trade opened at ${fmtPrice(trade.entryPrice, symbolMeta)} · SL ${pipsText(trade.slPips)} · TP ${pipsText(trade.tpPips)}`,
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

  /* ------------------------- replay select bar ----------------------- */

  const handleSelectCursor = (index) => {
    if (paperTrade) {
      showToast('Close the active trade before changing the replay point.', 'info');
      return;
    }
    setPlaying(false);
    const idx = clamp(Number(index) || 0, 0, Math.max(0, candles.length - 1));
    if (candles[idx]) setReplayTimestamp(candles[idx].time);
    setSelectBarMode(false);
    setSelectedDrawingId(null);
  };

  const toggleSelectBarMode = () => {
    if (mode !== 'backtest') return;
    if (paperTrade) {
      showToast('Close the active trade before selecting a new bar.', 'info');
      return;
    }
    setPlaying(false);
    setTool('cursor');
    setSelectedDrawingId(null);
    setSelectBarMode((value) => !value);
  };

  const handleJumpToLive = () => {
    if (mode !== 'backtest') return;
    if (paperTrade) {
      showToast('Close the active trade before jumping to the latest bar.', 'info');
      return;
    }
    setPlaying(false);
    setSelectBarMode(false);
    if (candles.length) setReplayTimestamp(candles[candles.length - 1].time);
  };

  const handleReplaySlider = (value) => {
    if (paperTrade) return;
    setPlaying(false);
    const idx = clamp(Number(value) || 0, 0, Math.max(0, candles.length - 1));
    if (candles[idx]) setReplayTimestamp(candles[idx].time);
  };

  /* -------------------------- fullscreen ----------------------------- */

  const handleToggleFullscreen = () => {
    const el = chartColumnRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      if (typeof el.requestFullscreen === 'function') {
        el.requestFullscreen().catch(() => showToast('Fullscreen is not available here.', 'warn'));
      }
    } else if (typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement) && document.fullscreenElement === chartColumnRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  /* -------------------------- shortcuts ------------------------------ */

  useEffect(() => {
    const onKey = (event) => {
      const target = event.target;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (symbolPickerOpen || settingsOpen) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = String(event.key || '').toLowerCase();
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) handleRedoDrawing();
        else handleUndoDrawing();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        handleRedoDrawing();
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedDrawingId) {
        const item = drawings.find((d) => d.id === selectedDrawingId);
        if (item && !item.locked) {
          event.preventDefault();
          handleDeleteDrawing(selectedDrawingId);
        }
        return;
      }
      if (event.code === 'Space' && mode === 'backtest') {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const openLogTrade = useMemo(() => {
    if (!paperTrade || mode !== 'backtest') return null;
    const pnl = openPnl ? openPnl.pnl : 0;
    const risk = Number(paperTrade.riskAmount) || 0;
    return {
      id: paperTrade.id,
      kind: 'trade',
      open: true,
      mode: 'backtest',
      symbol: paperTrade.symbol,
      timeframe: paperTrade.timeframe,
      direction: paperTrade.direction,
      entryPrice: paperTrade.entryPrice,
      stopLoss: paperTrade.stopLoss,
      takeProfit: paperTrade.takeProfit,
      slPips: paperTrade.slPips,
      tpPips: paperTrade.tpPips,
      rr: paperTrade.rr,
      lots: paperTrade.lots,
      pips: openPnl ? openPnl.pips : 0,
      pnl,
      pnlPct: balance > 0 ? (pnl / balance) * 100 : 0,
      rMultiple: risk > 0 ? pnl / risk : 0,
      outcome: 'open',
      status: 'open',
      openedAt: paperTrade.openedAt,
      closedAt: null,
    };
  }, [paperTrade, mode, openPnl, balance]);

  /* ------------------------------ render ------------------------------ */

  const replayDisabled = loading || Boolean(loadError) || !candles.length;
  const atStart = !candles.length || clamp(cursor, 0, candles.length - 1) <= 0;
  const atEnd = !candles.length || clamp(cursor, 0, candles.length - 1) >= candles.length - 1;

  return (
    <div className="mt-app">
      <header className={`mt-topbar${mode === 'live' ? ' has-live-badge' : ''}`}>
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

        {mode === 'live' ? (
          <div
            className={`ws-badge is-${liveStatus}`}
            role="status"
            title={
              liveError ||
              (liveStatus === 'live'
                ? 'Streaming live price ticks over WebSocket'
                : liveStatus === 'closed'
                  ? 'No ticks have arrived. The market may be closed.'
                  : 'Connecting to the live WebSocket feed...')
            }
          >
            <i className="ws-badge-dot" aria-hidden="true" />
            <span>{liveStatus === 'live' ? 'LIVE (WS)' : liveStatus === 'closed' ? 'MARKET CLOSED' : 'CONNECTING...'}</span>
          </div>
        ) : null}

        <div className="topbar-spacer" />

        <div className="topbar-actions">
          <button
            type="button"
            className={`sync-toggle${syncDrawings ? ' is-active' : ''}`}
            aria-pressed={syncDrawings}
            aria-label="Sync Drawings Across Timeframes"
            title={`Sync Drawings Across Timeframes: ${syncDrawings ? 'On' : 'Off'}`}
            onClick={handleToggleSyncDrawings}
          >
            <Link2 size={14} />
            <span className="sync-toggle-label">Sync Drawings Across Timeframes</span>
            <span className="sync-toggle-state">{syncDrawings ? 'ON' : 'OFF'}</span>
          </button>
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
            <button
              type="button"
              className={`replay-toggle-btn${selectBarMode ? ' is-active' : ''}`}
              aria-pressed={selectBarMode}
              title="Select a bar on the chart to start the replay from"
              disabled={replayDisabled}
              onClick={toggleSelectBarMode}
            >
              <Scissors size={12} /> Select Bar
            </button>
            <button
              type="button"
              className="replay-toggle-btn"
              title="Jump to the latest bar"
              onClick={handleJumpToLive}
              disabled={replayDisabled || atEnd}
            >
              <SkipForward size={12} /> Jump to Live
            </button>
          </>
        ) : (
          <>
            <div className={`live-pill${liveError || liveStatus === 'closed' ? ' has-error' : ''}`}>
              <i className="status-dot" />
              <span>
                {liveError
                  ? 'Live feed issue'
                  : liveStatus === 'live'
                    ? 'WebSocket feed'
                    : liveStatus === 'closed'
                      ? 'No ticks'
                      : 'Connecting live feed'}
              </span>
            </div>
            <span
              className="live-updated"
              title={liveError || (liveQuote?.updatedAt ? `Last tick ${new Date(liveQuote.updatedAt).toLocaleTimeString()}` : '')}
            >
              {liveError
                ? liveError
                : liveQuote?.updatedAt
                  ? `Last tick ${fmtTime(liveQuote.updatedAt)} · ${symbol}`
                  : liveStatus === 'closed'
                    ? 'Market closed or no ticks yet — waiting for a price tick'
                    : 'Waiting for the first WebSocket price tick'}
            </span>
          </>
        )}

        <div className="subbar-spacer" />

        {mode === 'backtest' ? (
          <>
            <div className="csv-data-group" role="group" aria-label="Backtest data source">
              <span
                className={`csv-source-badge${dataSource === 'csv' ? ' is-csv' : ''}`}
                title={
                  dataSource === 'csv'
                    ? 'Backtest candles come from the local CSV database (offline resampling).'
                    : 'Backtest candles come from the Twelve Data REST API.'
                }
              >
                {dataSource === 'csv' ? 'DATA: CSV (LOCAL)' : 'DATA: TWELVE DATA (API)'}
              </span>
              <button
                type="button"
                className="refresh-btn csv-import-btn"
                onClick={handleOpenCsv}
                title={`Import 1-minute OHLC CSV for ${symbol}`}
              >
                <Upload size={13} /> {csvMeta ? 'Replace CSV' : 'Import CSV'}
              </button>
              {csvMeta ? (
                <button
                  type="button"
                  className="refresh-btn csv-clear-btn"
                  onClick={() => {
                    handleClearCsv().catch(() => {});
                  }}
                  aria-label={`Clear CSV data for ${symbol}`}
                  title={`Clear CSV data for ${symbol} and use Twelve Data`}
                >
                  <Trash2 size={13} />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              className={`refresh-btn log-toggle-btn${logOpen ? ' is-active' : ''}`}
              aria-pressed={logOpen}
              title="Open backtesting trade log"
              onClick={() => setLogOpen((value) => !value)}
            >
              <History size={13} /> Trade Log
            </button>
          </>
        ) : null}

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
          canRedo={redoHistory.length > 0}
          onRedo={handleRedoDrawing}
          onClear={handleClearDrawings}
          hasDrawings={chartDrawings.length > 0}
        />

        <main className="chart-column" ref={chartColumnRef}>
          <TradingChart
            candles={visibleCandles}
            allCandles={candles}
            cursor={cursor}
            onSelectCursor={handleSelectCursor}
            selectBarMode={selectBarMode}
            magnet={magnet}
            onToggleMagnet={() => setMagnet((value) => !value)}
            rr={rr}
            selectedId={selectedDrawingId}
            onSelectDrawing={setSelectedDrawingId}
            onUpdateDrawing={handleUpdateDrawing}
            onDeleteDrawing={handleDeleteDrawing}
            onCloneDrawing={handleCloneDrawing}
            onToggleLock={handleToggleLock}
            isFullscreen={isFullscreen}
            onToggleFullscreen={handleToggleFullscreen}
            symbol={symbol}
            symbolMeta={symbolMeta}
            timeframe={timeframe}
            resetKey={resetKey}
            mode={mode}
            replayTimestamp={replayTimestamp}
            indicators={indicators}
            drawings={chartDrawings}
            onAddDrawing={handleAddDrawing}
            tool={tool}
            onToolChange={handleToolChange}
            onPositionDrawn={handlePositionDrawn}
            paperTrade={paperTrade}
            currentPrice={currentPrice}
            loading={loading}
            error={loadError}
            hasKey={hasKey}
            onRetry={handleReload}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          {mode === 'backtest' ? (
            <div className="replay-timeline">
              <span className="replay-timeline-label">TIMELINE</span>
              <input
                type="range"
                className="replay-slider"
                min="0"
                max={Math.max(0, candles.length - 1)}
                step="1"
                value={clamp(cursor, 0, Math.max(0, candles.length - 1))}
                disabled={replayDisabled || Boolean(paperTrade)}
                onChange={(event) => handleReplaySlider(event.target.value)}
                onPointerUp={() => {
                  if (selectBarMode) setSelectBarMode(false);
                }}
                aria-label="Replay timeline. Drag to choose the cut bar."
                title={paperTrade ? 'Close the active trade to move the timeline' : 'Drag to move the replay cut'}
                style={{ '--fill': `${clamp(replayPercent, 0, 100)}%` }}
              />
              <span className="replay-timeline-count">
                {candles.length ? `Bar ${clamp(cursor + 1, 1, candles.length)} / ${candles.length}` : '—'}
              </span>
              <span className="replay-timestamp" title="Shared replay time — same moment on every timeframe">
                {candles.length ? fmtCandleTime(candles[cursor].time, timeframe) : '—'}
              </span>
            </div>
          ) : null}

          <BacktestTradeLog
            open={mode === 'backtest' && logOpen}
            onClose={() => setLogOpen(false)}
            trades={tradeLog}
            openTrade={openLogTrade}
            onDeleteTrade={handleDeleteTrade}
            onResetSession={handleResetSession}
            cloudState={cloudState}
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
              riskMode={riskMode}
              onRiskModeChange={setRiskMode}
              fixedRiskUsd={fixedRiskUsd}
              onFixedRiskUsdChange={setFixedRiskUsd}
              rr={rr}
              onRrChange={handleRrChange}
              direction={direction}
              onDirectionChange={setDirection}
              slPips={slPips}
              onSlPipsChange={handleSlPipsChange}
              setup={setup}
              setupLong={setupLong}
              setupShort={setupShort}
              positionTool={selectedPositionTool}
              paperTrade={paperTrade}
              openPnl={openPnl}
              onOpenTrade={handleOpenTrade}
              onCloseTrade={handleCloseTrade}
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
        user={user}
        onSignOut={handleSignOut}
      />

      <CsvImportModal
        open={csvOpen && mode === 'backtest'}
        onClose={() => setCsvOpen(false)}
        symbol={symbol}
        meta={csvMeta}
        onImported={handleCsvImported}
        onCleared={handleClearCsv}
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

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    getSessionUser()
      .then((sessionUser) => {
        if (!active) return;
        setUser(sessionUser);
        setReady(true);
      })
      .catch(() => {
        if (active) setReady(true);
      });
    const unsubscribe = onAuthStateChange((event, nextUser) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') setUser(null);
      else if (nextUser) setUser(nextUser);
      setReady(true);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  if (!ready) {
    return (
      <div className="auth-screen">
        <div className="auth-card auth-loading-card" role="status">
          <Loader2 size={18} className="spin" />
          <span>Loading…</span>
        </div>
      </div>
    );
  }
  if (!user) return <AuthScreen />;
  return <Workspace key={user.id} user={user} />;
}
