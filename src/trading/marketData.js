import {
  API_KEY_PLACEHOLDER,
  CANDLE_CACHE_TTL_MS,
  CANDLE_OUTPUT_SIZE,
  QUOTE_MEM_MAX_AGE_MS,
  RATE_LIMIT_CREDITS_PER_MINUTE,
  RATE_WINDOW_MS,
  STORAGE_KEYS,
  TWELVE_DATA_API_KEY,
  TWELVE_DATA_BASE_URL,
} from './config.js';
import { getSymbolMeta, getTimeframeMeta, normalizeSymbolInput } from './market.js';

export class TwelveDataError extends Error {
  constructor(message, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'TwelveDataError';
    this.code = code;
    this.status = status;
  }
}

/* ------------------------------------------------------------------ */
/* API key                                                            */
/* ------------------------------------------------------------------ */

function isPlaceholderKey(key) {
  return !key || String(key).trim() === '' || String(key).trim() === API_KEY_PLACEHOLDER;
}

export function getStoredApiKey() {
  try {
    return localStorage.getItem(STORAGE_KEYS.apiKey) || '';
  } catch {
    return '';
  }
}

export function getApiKey() {
  const stored = getStoredApiKey();
  if (!isPlaceholderKey(stored)) return stored.trim();
  if (isPlaceholderKey(TWELVE_DATA_API_KEY)) return '';
  return String(TWELVE_DATA_API_KEY).trim();
}

export function hasApiKey() {
  return !isPlaceholderKey(getApiKey());
}

export function hasCustomApiKey() {
  return !isPlaceholderKey(getStoredApiKey());
}

export function saveStoredApiKey(key) {
  const clean = String(key || '').trim();
  try {
    if (!clean) localStorage.removeItem(STORAGE_KEYS.apiKey);
    else localStorage.setItem(STORAGE_KEYS.apiKey, clean);
  } catch {
    /* storage is optional */
  }
  clearQuoteCache();
  return getApiKey();
}

/* ------------------------------------------------------------------ */
/* Credit-aware request gate                                          */
/* ------------------------------------------------------------------ */

let windowStart = Date.now();
let usedCredits = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function rateDeferred() {
  const err = new TwelveDataError('Rate limit: waiting for the next minute.', 'RATE_DEFERRED', 0);
  return err;
}

/**
 * Reserve API credits before a request. Twelve Data counts 1 credit per
 * symbol, so a 5-symbol quote batch uses 5 credits. The gate keeps all
 * requests under the per-minute budget. Background polls pass maxWaitMs: 0
 * and skip a tick when the budget is used up.
 */
async function acquireCredits(weight, { maxWaitMs = 65000 } = {}) {
  const cost = Math.max(1, Number(weight) || 1);
  for (let guard = 0; guard < 3; guard += 1) {
    const now = Date.now();
    if (now - windowStart >= RATE_WINDOW_MS) {
      windowStart = now;
      usedCredits = 0;
    }
    if (usedCredits + cost <= RATE_LIMIT_CREDITS_PER_MINUTE) {
      usedCredits += cost;
      return;
    }
    const wait = RATE_WINDOW_MS - (now - windowStart) + 80;
    if (wait > maxWaitMs) throw rateDeferred();
    await sleep(wait);
  }
  usedCredits += cost;
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                       */
/* ------------------------------------------------------------------ */

function toTwelveError(payload, httpStatus) {
  const code = Number(payload?.code) || Number(httpStatus) || 0;
  const raw = String(payload?.message || payload?.error || '').trim();
  const message = raw.slice(0, 180);

  if (code === 429 || /run out of api credits|credits limit|too many requests/i.test(raw)) {
    return new TwelveDataError('Rate limit reached. Wait about a minute, then try again.', 'RATE_LIMIT', code);
  }
  if (code === 401 || code === 403 || /api key|apikey|invalid key|not authorized|forbidden|missing.*key/i.test(raw)) {
    return new TwelveDataError('The API key is missing or not valid. Open Settings and paste a valid Twelve Data key.', 'INVALID_KEY', code);
  }
  if (code === 400 || /symbol|interval|not found|not available|invalid/i.test(raw)) {
    return new TwelveDataError('No data for this symbol or timeframe. Check the symbol and try again.', 'BAD_REQUEST', code);
  }
  return new TwelveDataError(message || 'The data provider rejected the request. Try again.', 'API_ERROR', code);
}

async function fetchJson(url, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetch(url, { signal: controller.signal });
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new TwelveDataError('The request timed out. Check your connection and try again.', 'TIMEOUT');
      }
      throw new TwelveDataError('Network error. Check your connection and try again.', 'NETWORK');
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new TwelveDataError('The data provider returned an unreadable response. Try again.', 'BAD_RESPONSE');
    }
    if (!response.ok || payload?.status === 'error') {
      throw toTwelveError(payload, response.status);
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

function buildUrl(path, params) {
  const url = new URL(`${TWELVE_DATA_BASE_URL}${path}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  });
  const key = getApiKey();
  if (key) url.searchParams.set('apikey', key);
  return url.toString();
}

function requireKey() {
  if (!hasApiKey()) {
    throw new TwelveDataError(
      'No Twelve Data API key is set. Add TWELVE_DATA_API_KEY in src/trading/config.js or paste a key in Settings.',
      'NO_API_KEY',
    );
  }
}

/* ------------------------------------------------------------------ */
/* Candle cache + time_series                                         */
/* ------------------------------------------------------------------ */

function candleCacheKey(apiSymbol, interval, outputSize) {
  return `${STORAGE_KEYS.candlePrefix}${apiSymbol.replace(/\//g, '-')}_${interval}_${outputSize}`;
}

function readCandleCache(cacheKey) {
  try {
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.candles) || !parsed.candles.length) return null;
    if (parsed.v !== 2) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCandleCache(cacheKey, candles) {
  try {
    localStorage.setItem(cacheKey, JSON.stringify({ v: 2, savedAt: Date.now(), candles }));
  } catch {
    /* storage may be full or blocked; cache is optional */
  }
}

export function clearCandleCache(symbol, timeframe) {
  try {
    const meta = getSymbolMeta(symbol);
    const tf = getTimeframeMeta(timeframe);
    const prefix = `${STORAGE_KEYS.candlePrefix}${meta.apiSymbol.replace(/\//g, '-')}_${tf.interval}_`;
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

export function clearAllCandleCache() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_KEYS.candlePrefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

function parseCandles(payload) {
  if (!payload || !Array.isArray(payload.values)) return [];
  const raw = [];
  for (let i = 0; i < payload.values.length; i += 1) {
    const row = payload.values[i];
    const time = Math.floor(new Date(row.datetime).getTime() / 1000);
    const open = Number(row.open);
    const high = Number(row.high);
    const low = Number(row.low);
    const close = Number(row.close);
    if (![time, open, high, low, close].every(Number.isFinite)) continue;
    raw.push({ time, open, high, low, close, volume: Number(row.volume) || 0 });
  }
  // The API is asked for ascending order, but sort defensively anyway:
  // Lightweight Charts requires strictly ascending bar times.
  raw.sort((a, b) => a.time - b.time);
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    if (out.length && out[out.length - 1].time === raw[i].time) out[out.length - 1] = raw[i];
    else out.push(raw[i]);
  }
  return out;
}

/**
 * Fetch historical candles for a display symbol and timeframe id.
 * A cached response in localStorage is returned immediately, even when old, so
 * switching timeframes or symbols does not spend Twelve Data credits. Use the
 * Refresh button (which clears the cache) or force: true to fetch new history.
 */
export async function getCandles(symbol, timeframe, { force = false, outputSize = CANDLE_OUTPUT_SIZE, maxWaitMs = 65000 } = {}) {
  const meta = getSymbolMeta(symbol);
  const tf = getTimeframeMeta(timeframe);
  const cacheKey = candleCacheKey(meta.apiSymbol, tf.interval, outputSize);

  if (!force) {
    const cached = readCandleCache(cacheKey);
    if (cached) return cached.candles;
  }

  requireKey();

  try {
    await acquireCredits(1, { maxWaitMs });
  } catch (err) {
    if (err?.code === 'RATE_DEFERRED') {
      throw new TwelveDataError('Rate limit reached. Wait about a minute, then try again.', 'RATE_LIMIT');
    }
    throw err;
  }

  const url = buildUrl('/time_series', {
    symbol: meta.apiSymbol,
    interval: tf.interval,
    outputsize: outputSize,
    timezone: 'UTC',
    order: 'asc',
  });

  const payload = await fetchJson(url);
  const candles = parseCandles(payload);
  if (!candles.length) {
    throw new TwelveDataError('No candle data came back for this symbol and timeframe. Try another symbol or timeframe.', 'EMPTY');
  }
  writeCandleCache(cacheKey, candles);
  return candles;
}

/* ------------------------------------------------------------------ */
/* Quotes (in-memory cache + single-flight)                           */
/* ------------------------------------------------------------------ */

/** apiSymbol -> { data, ts, promise } */
const quoteCache = new Map();

export function clearQuoteCache() {
  quoteCache.clear();
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return NaN;
  return Number(value);
}

function normalizeQuote(item, apiSymbol) {
  if (!item || typeof item !== 'object') return null;
  const price = toNumber(item.close ?? item.price);
  if (!Number.isFinite(price) || price <= 0) return null;
  const prev = toNumber(item.previous_close);
  let change = toNumber(item.change);
  if (!Number.isFinite(change)) change = Number.isFinite(prev) && prev > 0 ? price - prev : 0;
  let percentChange = toNumber(item.percent_change);
  if (!Number.isFinite(percentChange)) percentChange = Number.isFinite(prev) && prev > 0 ? (change / prev) * 100 : 0;
  return {
    symbol: apiSymbol,
    apiSymbol,
    name: typeof item.name === 'string' ? item.name : '',
    price,
    previousClose: Number.isFinite(prev) ? prev : null,
    change,
    percentChange,
    isMarketOpen: item.is_market_open === true,
    exchange: typeof item.exchange === 'string' ? item.exchange : '',
    updatedAt: Date.now(),
  };
}

async function fetchQuoteBatch(apiSymbols, maxWaitMs) {
  await acquireCredits(apiSymbols.length, { maxWaitMs });
  const url = buildUrl('/quote', { symbol: apiSymbols.join(',') });
  const payload = await fetchJson(url);

  const found = new Map();
  if (apiSymbols.length === 1) {
    const sym = apiSymbols[0];
    if (payload && (payload.status === 'error' || payload.code)) throw toTwelveError(payload, 400);
    const quote = normalizeQuote(payload, sym);
    if (quote) found.set(sym, quote);
  } else {
    apiSymbols.forEach((sym) => {
      const item = payload?.[sym];
      if (!item || item.status === 'error' || item.code) return;
      const quote = normalizeQuote(item, sym);
      if (quote) found.set(sym, quote);
    });
  }

  if (!found.size) {
    const firstError = apiSymbols.length === 1 ? payload : apiSymbols.map((sym) => payload?.[sym]).find((x) => x && (x.status === 'error' || x.code));
    if (firstError) throw toTwelveError(firstError, 400);
    throw new TwelveDataError('No quote data came back for this symbol.', 'EMPTY');
  }

  const now = Date.now();
  apiSymbols.forEach((sym) => {
    const entry = quoteCache.get(sym) || { data: null, ts: 0, promise: null };
    if (found.has(sym)) {
      entry.data = found.get(sym);
      entry.ts = now;
    }
    entry.promise = null;
    quoteCache.set(sym, entry);
  });
  return found;
}

/**
 * Fetch quotes for one or more display symbols.
 * Options:
 *  - force: ignore fresh cache and refresh
 *  - maxAgeMs: how old a memory-cached quote may be (default 20 s)
 *  - maxWaitMs: passed to the credit gate; 0 skips a tick when the budget is full
 * Returns { [displaySymbol]: quote }.
 */
export async function fetchQuotes(symbols, { force = false, maxAgeMs = QUOTE_MEM_MAX_AGE_MS, maxWaitMs = 65000 } = {}) {
  const uniqueDisplay = [...new Set((symbols || []).map((s) => normalizeSymbolInput(s) || s).filter(Boolean))];
  if (!uniqueDisplay.length) return {};

  const metas = uniqueDisplay.map((display) => ({ display, apiSymbol: getSymbolMeta(display).apiSymbol }));
  const now = Date.now();

  const needFetch = [];
  const toAwait = [];
  const myPendingSymbols = [];

  metas.forEach(({ apiSymbol }) => {
    const entry = quoteCache.get(apiSymbol);
    const fresh = entry?.data && !force && now - entry.ts <= maxAgeMs;
    if (fresh) return;
    if (entry?.promise) {
      toAwait.push(entry.promise);
      return;
    }
    if (!needFetch.includes(apiSymbol)) needFetch.push(apiSymbol);
  });

  if (needFetch.length) {
    requireKey();
    const promise = fetchQuoteBatch(needFetch, maxWaitMs);
    needFetch.forEach((sym) => {
      const entry = quoteCache.get(sym) || { data: null, ts: 0, promise: null };
      entry.promise = promise;
      quoteCache.set(sym, entry);
      myPendingSymbols.push(sym);
    });
    toAwait.push(promise);
  }

  // Wait for everything this call depends on. Keep the first real error.
  let firstError = null;
  for (const promise of toAwait) {
    try {
      await promise;
    } catch (err) {
      // Clear pending markers if this was our own batch.
      if (myPendingSymbols.length) {
        myPendingSymbols.forEach((sym) => {
          const entry = quoteCache.get(sym);
          if (entry && entry.promise === promise) entry.promise = null;
        });
      }
      if (!firstError) firstError = err;
    }
  }

  const result = {};
  let missing = false;
  metas.forEach(({ display, apiSymbol }) => {
    const entry = quoteCache.get(apiSymbol);
    if (entry?.data) result[display] = entry.data;
    else missing = true;
  });

  if (firstError && (missing || Object.keys(result).length === 0)) throw firstError;
  return result;
}

export function getCachedQuote(symbol) {
  const apiSymbol = getSymbolMeta(symbol).apiSymbol;
  return quoteCache.get(apiSymbol)?.data || null;
}
