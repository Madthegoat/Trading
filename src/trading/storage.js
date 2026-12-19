import { DEFAULT_INDICATORS, DEFAULT_WORKSPACE, STORAGE_KEYS } from './config.js';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage is optional */
  }
}

/* ---------------------------- Workspace ---------------------------- */

export function loadWorkspace() {
  const raw = readJson(STORAGE_KEYS.workspace, null);
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_WORKSPACE,
      watchlist: [...DEFAULT_WORKSPACE.watchlist],
      customSymbols: [],
      indicators: { ...DEFAULT_INDICATORS },
      isFirstRun: true,
    };
  }
  const numbers = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  return {
    watchlist: Array.isArray(raw.watchlist) && raw.watchlist.length ? raw.watchlist.filter((s) => typeof s === 'string' && s) : [...DEFAULT_WORKSPACE.watchlist],
    customSymbols: Array.isArray(raw.customSymbols) ? raw.customSymbols.filter((s) => typeof s === 'string' && s) : [],
    balance: Math.max(1, numbers(raw.balance, DEFAULT_WORKSPACE.balance)),
    riskPct: Math.min(100, Math.max(0.1, numbers(raw.riskPct, DEFAULT_WORKSPACE.riskPct))),
    direction: raw.direction === 'short' ? 'short' : 'long',
    slPips: Math.max(0.1, numbers(raw.slPips, DEFAULT_WORKSPACE.slPips)),
    tpPips: Math.max(0.1, numbers(raw.tpPips, DEFAULT_WORKSPACE.tpPips)),
    speed: typeof raw.speed === 'string' ? raw.speed : DEFAULT_WORKSPACE.speed,
    rightPanelCollapsed: Boolean(raw.rightPanelCollapsed),
    indicators: { ...DEFAULT_INDICATORS, ...(raw.indicators && typeof raw.indicators === 'object' ? raw.indicators : {}) },
    isFirstRun: false,
  };
}

export function saveWorkspace(workspace) {
  writeJson(STORAGE_KEYS.workspace, {
    watchlist: workspace.watchlist,
    customSymbols: workspace.customSymbols,
    balance: workspace.balance,
    riskPct: workspace.riskPct,
    direction: workspace.direction,
    slPips: workspace.slPips,
    tpPips: workspace.tpPips,
    speed: workspace.speed,
    rightPanelCollapsed: workspace.rightPanelCollapsed,
    indicators: workspace.indicators,
  });
}

/* ----------------------------- Drawings ---------------------------- */

function drawingKey(symbol, timeframe) {
  return `${STORAGE_KEYS.drawings}${symbol}|${timeframe}`;
}

function isValidPoint(point) {
  return point && Number.isFinite(Number(point.time)) && Number.isFinite(Number(point.price));
}

function cleanDrawing(item) {
  if (!item || typeof item !== 'object' || typeof item.type !== 'string') return null;
  if (!Array.isArray(item.points)) return null;
  const points = item.points.filter(isValidPoint).map((p) => ({ time: Math.round(Number(p.time)), price: Number(p.price) }));
  if (!points.length) return null;
  const out = {
    id: typeof item.id === 'string' ? item.id : `d_${Math.random().toString(36).slice(2, 9)}`,
    type: item.type,
    points,
  };
  if (item.type === 'text') {
    out.text = typeof item.text === 'string' ? item.text.slice(0, 120) : '';
    if (!out.text) return null;
    out.points = [points[0]];
  }
  return out;
}

export function loadDrawings(symbol, timeframe) {
  const raw = readJson(drawingKey(symbol, timeframe), []);
  if (!Array.isArray(raw)) return [];
  return raw.map(cleanDrawing).filter(Boolean);
}

export function saveDrawings(symbol, timeframe, drawings) {
  const key = drawingKey(symbol, timeframe);
  if (!Array.isArray(drawings) || drawings.length === 0) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }
  writeJson(key, drawings);
}

/* ------------------------------ Trades ----------------------------- */

export function loadTrades() {
  const raw = readJson(STORAGE_KEYS.trades, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => item && typeof item === 'object' && typeof item.symbol === 'string').slice(0, 100);
}

export function saveTrades(trades) {
  writeJson(STORAGE_KEYS.trades, Array.isArray(trades) ? trades.slice(0, 100) : []);
}
