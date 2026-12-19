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
    riskMode: raw.riskMode === 'usd' ? 'usd' : 'pct',
    fixedRiskUsd: Math.max(1, numbers(raw.fixedRiskUsd, DEFAULT_WORKSPACE.fixedRiskUsd)),
    rr: Math.min(100, Math.max(0.1, numbers(raw.rr, DEFAULT_WORKSPACE.rr))),
    magnet: Boolean(raw.magnet),
    syncDrawings: raw.syncDrawings !== false,
    direction: raw.direction === 'short' ? 'short' : 'long',
    slPips: Math.max(0.1, numbers(raw.slPips, DEFAULT_WORKSPACE.slPips)),
    tpPips: Math.max(0.1, numbers(raw.tpPips, DEFAULT_WORKSPACE.tpPips)),
    speed: typeof raw.speed === 'string' && ['0.5x', '1x', '2x', '5x'].includes(raw.speed) ? raw.speed : DEFAULT_WORKSPACE.speed,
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
    riskMode: workspace.riskMode,
    fixedRiskUsd: workspace.fixedRiskUsd,
    rr: workspace.rr,
    magnet: workspace.magnet,
    syncDrawings: workspace.syncDrawings !== false,
    direction: workspace.direction,
    slPips: workspace.slPips,
    tpPips: workspace.tpPips,
    speed: workspace.speed,
    rightPanelCollapsed: workspace.rightPanelCollapsed,
    indicators: workspace.indicators,
  });
}

/* ----------------------------- Drawings ---------------------------- */

export function drawingKey(symbol) {
  return `${STORAGE_KEYS.drawings}${symbol}`;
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
  if (typeof item.color === 'string' && ['white', 'gray', 'red', 'green'].includes(item.color)) {
    out.color = item.color;
  }
  if (Number.isFinite(Number(item.opacity))) {
    out.opacity = Math.min(0.6, Math.max(0.02, Number(item.opacity)));
  }
  if (item.locked) out.locked = true;
  if (typeof item.timeframe === 'string' && item.timeframe) {
    out.timeframe = item.timeframe.slice(0, 8);
  }
  if (item.type === 'long' || item.type === 'short') {
    const rr = Number(item.rr);
    out.rr = Number.isFinite(rr) ? Math.min(100, Math.max(0.1, rr)) : 2;
  }
  if (item.type === 'text') {
    out.text = typeof item.text === 'string' ? item.text.slice(0, 120) : '';
    if (!out.text) return null;
    out.points = [points[0]];
  }
  return out;
}

export function cleanDrawings(drawings) {
  if (!Array.isArray(drawings)) return [];
  return drawings.map(cleanDrawing).filter(Boolean);
}

/**
 * Drawings are stored once per symbol, with absolute (timestamp, price)
 * anchors, so the same list is used by every timeframe.
 */
export function loadDrawings(symbol) {
  const key = drawingKey(symbol);
  const raw = readJson(key, null);

  // Older builds saved one list per `symbol|timeframe` key. Merge those into
  // the shared symbol list and keep each drawing's original timeframe label.
  const prefix = `${STORAGE_KEYS.drawings}${symbol}|`;
  const legacyKeys = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const itemKey = localStorage.key(i);
      if (itemKey && itemKey.startsWith(prefix)) legacyKeys.push(itemKey);
    }
  } catch {
    /* ignore */
  }

  if (Array.isArray(raw) && !legacyKeys.length) return cleanDrawings(raw);

  const existing = Array.isArray(raw) ? cleanDrawings(raw) : [];
  const byId = new Map(existing.map((item) => [item.id, item]));
  const merged = [...existing];

  legacyKeys.forEach((legacyKey) => {
    const legacyTimeframe = legacyKey.slice(prefix.length);
    const list = readJson(legacyKey, []);
    if (!Array.isArray(list)) return;
    list.forEach((item) => {
      const cleaned = cleanDrawing(item);
      if (!cleaned) return;
      if (!cleaned.timeframe && legacyTimeframe) cleaned.timeframe = legacyTimeframe;
      const current = byId.get(cleaned.id);
      if (current) {
        if (!current.timeframe && cleaned.timeframe) current.timeframe = cleaned.timeframe;
        return;
      }
      byId.set(cleaned.id, cleaned);
      merged.push(cleaned);
    });
  });

  if (merged.length) writeJson(key, merged);
  try {
    legacyKeys.forEach((legacyKey) => localStorage.removeItem(legacyKey));
  } catch {
    /* ignore */
  }
  return merged;
}

/** Keep the old 3-argument call working too: saveDrawings(symbol, timeframe, list). */
export function saveDrawings(symbol, drawingsOrTimeframe, maybeDrawings) {
  const key = drawingKey(symbol);
  const drawings = Array.isArray(drawingsOrTimeframe) ? drawingsOrTimeframe : maybeDrawings;
  if (!Array.isArray(drawings) || drawings.length === 0) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return;
  }
  writeJson(key, cleanDrawings(drawings));
}

/* ------------------------------ Trades ----------------------------- */

export function loadTrades() {
  const raw = readJson(STORAGE_KEYS.trades, []);
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => item && typeof item === 'object' && typeof item.symbol === 'string').slice(0, 500);
}

export function saveTrades(trades) {
  writeJson(STORAGE_KEYS.trades, Array.isArray(trades) ? trades.slice(0, 500) : []);
}
