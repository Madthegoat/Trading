/**
 * Matt Backtest — Twelve Data market data service
 * ---------------------------------------------------------------
 * Real historical OHLCV candles come from the Twelve Data /time_series
 * endpoint. This is the only file that knows where candles come from.
 *
 * Endpoint used:
 *   https://api.twelvedata.com/time_series
 *     ?symbol={PAIR}&interval={INTERVAL}&outputsize={SIZE}
 *     &apikey={API_KEY}&timezone=UTC
 *
 * Candle shape: { time, open, high, low, close, volume }
 *   time = Unix timestamp in SECONDS (UTC), oldest candle first.
 *
 * Free plan protection:
 *   - Every dataset is cached in localStorage under
 *     `matt_backtest_v1:candles:{symbol}_{interval}_{outputsize}`.
 *   - Cached data is always checked before a network request.
 *   - Replay (Play, Pause, Step, Speed) only slices this array locally.
 *   - Refresh Data clears the cached entries for that one pair.
 *
 * Free plan limits: 8 API calls per minute, 800 per day.
 */

export const TWELVE_DATA_API_KEY = '33fa9511f5c04a718b2ae9afcde74976';
export const DEFAULT_TWELVE_DATA_API_KEY = TWELVE_DATA_API_KEY;
export const TWELVE_DATA_BASE_URL = 'https://api.twelvedata.com';

export const DEFAULT_OUTPUT_SIZE = 1000;
export const OUTPUT_SIZES = [1000, 2000, 5000];
export const MAX_OUTPUT_SIZE = 5000;

export const TIMEFRAMES = [
  { id: '1m', label: '1m', minutes: 1, interval: '1min' },
  { id: '5m', label: '5m', minutes: 5, interval: '5min' },
  { id: '15m', label: '15m', minutes: 15, interval: '15min' },
  { id: '1H', label: '1H', minutes: 60, interval: '1h' },
  { id: '4H', label: '4H', minutes: 240, interval: '4h' },
  { id: '1D', label: '1D', minutes: 1440, interval: '1day' },
];

/**
 * Instrument metadata drives price formatting, position sizing and P&L.
 * pipValuePerLot = USD value of a one-pip move for one lot.
 * contractSize   = units per lot (shown beside position size).
 * twelveSymbol   = the symbol sent to Twelve Data (with a slash).
 */
export const SYMBOLS = [
  {
    symbol: 'EURUSD',
    twelveSymbol: 'EUR/USD',
    name: 'Euro / U.S. Dollar',
    kind: 'Forex',
    basePrice: 1.085,
    digits: 5,
    tickSize: 0.00001,
    pipSize: 0.0001,
    pipValuePerLot: 10,
    contractSize: 100000,
    lotDecimals: 2,
    volatility: 0.0052,
    volumeBase: 86000,
    sampleSlPips: [12, 28],
  },
  {
    symbol: 'GBPUSD',
    twelveSymbol: 'GBP/USD',
    name: 'British Pound / U.S. Dollar',
    kind: 'Forex',
    basePrice: 1.265,
    digits: 5,
    tickSize: 0.00001,
    pipSize: 0.0001,
    pipValuePerLot: 10,
    contractSize: 100000,
    lotDecimals: 2,
    volatility: 0.006,
    volumeBase: 74000,
    sampleSlPips: [14, 34],
  },
  {
    symbol: 'USDJPY',
    twelveSymbol: 'USD/JPY',
    name: 'U.S. Dollar / Japanese Yen',
    kind: 'Forex',
    basePrice: 151.2,
    digits: 3,
    tickSize: 0.001,
    pipSize: 0.01,
    pipValuePerLot: 6.6,
    contractSize: 100000,
    lotDecimals: 2,
    volatility: 0.0062,
    volumeBase: 92000,
    sampleSlPips: [14, 34],
  },
  {
    symbol: 'EURAUD',
    twelveSymbol: 'EUR/AUD',
    name: 'Euro / Australian Dollar',
    kind: 'Forex',
    basePrice: 1.635,
    digits: 5,
    tickSize: 0.00001,
    pipSize: 0.0001,
    pipValuePerLot: 6.6,
    contractSize: 100000,
    lotDecimals: 2,
    volatility: 0.007,
    volumeBase: 41000,
    sampleSlPips: [18, 42],
  },
  {
    symbol: 'XAUUSD',
    twelveSymbol: 'XAU/USD',
    name: 'Gold Spot / U.S. Dollar',
    kind: 'Metals',
    basePrice: 2650,
    digits: 2,
    tickSize: 0.01,
    pipSize: 0.1,
    pipValuePerLot: 10,
    contractSize: 100,
    lotDecimals: 2,
    volatility: 0.011,
    volumeBase: 142000,
    sampleSlPips: [35, 90],
  },
  {
    symbol: 'BTCUSD',
    twelveSymbol: 'BTC/USD',
    name: 'Bitcoin / U.S. Dollar',
    kind: 'Crypto',
    basePrice: 92000,
    digits: 2,
    tickSize: 0.01,
    pipSize: 1,
    pipValuePerLot: 1,
    contractSize: 1,
    lotDecimals: 3,
    volatility: 0.026,
    volumeBase: 1250,
    sampleSlPips: [600, 1600],
  },
  {
    symbol: 'SOLUSDT.P',
    twelveSymbol: 'SOL/USD',
    name: 'Solana / U.S. Dollar',
    kind: 'Crypto',
    basePrice: 185,
    digits: 3,
    tickSize: 0.001,
    pipSize: 0.01,
    pipValuePerLot: 0.5,
    contractSize: 50,
    lotDecimals: 3,
    volatility: 0.042,
    volumeBase: 18500,
    sampleSlPips: [180, 520],
  },
  {
    symbol: 'XRPUSD',
    twelveSymbol: 'XRP/USD',
    name: 'XRP / U.S. Dollar',
    kind: 'Crypto',
    basePrice: 2.35,
    digits: 5,
    tickSize: 0.00001,
    pipSize: 0.0001,
    pipValuePerLot: 1,
    contractSize: 10000,
    lotDecimals: 3,
    volatility: 0.032,
    volumeBase: 4500000,
    sampleSlPips: [250, 700],
  },
  {
    symbol: 'SPCX',
    twelveSymbol: 'SPCX',
    name: 'SPCX · U.S. Equity',
    kind: 'Equity',
    basePrice: 420,
    digits: 2,
    tickSize: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 1,
    contractSize: 100,
    lotDecimals: 2,
    volatility: 0.019,
    volumeBase: 1600000,
    sampleSlPips: [90, 260],
  },
];

const SYMBOL_MAP = Object.fromEntries(SYMBOLS.map((item) => [item.symbol, item]));
const TIMEFRAME_MAP = Object.fromEntries(TIMEFRAMES.map((item) => [item.id, item]));

const CACHE_PREFIX = 'matt_backtest_v1:candles:';
const CACHE_VERSION = 1;
const REQUEST_TIMEOUT_MS = 20000;

let activeApiKey = TWELVE_DATA_API_KEY;

export class TwelveDataError extends Error {
  constructor(message, code = 'PROVIDER_ERROR') {
    super(message);
    this.name = 'TwelveDataError';
    this.code = code;
  }
}

export function getSymbolMeta(symbol) {
  return SYMBOL_MAP[symbol] || SYMBOLS[0];
}

export function getTimeframeMeta(timeframe) {
  return TIMEFRAME_MAP[timeframe] || TIMEFRAMES[2];
}

/** EURUSD -> EUR/USD, XAUUSD -> XAU/USD, SOLUSDT.P -> SOL/USD. */
export function toTwelveDataSymbol(symbol) {
  const meta = SYMBOL_MAP[symbol];
  if (meta?.twelveSymbol) return meta.twelveSymbol;
  const clean = String(symbol || '').trim().toUpperCase().replace(/\.P$/, '');
  const match = clean.match(/^([A-Z0-9]+?)(USDT|USD|EUR|GBP|JPY|AUD|CAD|CHF|NZD)$/);
  if (match) {
    const [, base, quote] = match;
    return `${base}/${quote === 'USDT' ? 'USD' : quote}`;
  }
  return clean;
}

/** 1m -> 1min, 15m -> 15min, 1H -> 1h, 4H -> 4h, 1D -> 1day. */
export function toTwelveDataInterval(timeframe) {
  return getTimeframeMeta(timeframe).interval;
}

export function getCandleCacheKey(symbol, interval, outputsize) {
  return `${CACHE_PREFIX}${symbol}_${interval}_${outputsize}`;
}

export function setTwelveDataApiKey(key) {
  activeApiKey = String(key || '').trim();
}

export function getTwelveDataApiKey() {
  return activeApiKey;
}

export function hasTwelveDataApiKey() {
  return Boolean(activeApiKey);
}

function normalizeOutputSize(value) {
  const size = Math.round(Number(value));
  if (!Number.isFinite(size) || size <= 0) return DEFAULT_OUTPUT_SIZE;
  return Math.min(MAX_OUTPUT_SIZE, Math.max(100, size));
}

/** Twelve Data returns "YYYY-MM-DD HH:mm:ss" (UTC when timezone=UTC). */
function parseTwelveDateTime(value) {
  const text = String(value || '').trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!match) return NaN;
  const [, year, month, day, hour = '0', minute = '0', second = '0'] = match;
  return (
    Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)) /
    1000
  );
}

function normalizeCandles(values) {
  const candles = [];
  (Array.isArray(values) ? values : []).forEach((row) => {
    const time = parseTwelveDateTime(row?.datetime);
    const open = Number(row?.open);
    const high = Number(row?.high);
    const low = Number(row?.low);
    const close = Number(row?.close);
    if (!Number.isFinite(time) || ![open, high, low, close].every(Number.isFinite)) return;
    const volume = Number(row?.volume);
    candles.push({
      time,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  });
  candles.sort((a, b) => a.time - b.time);
  return candles;
}

function readCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.version !== CACHE_VERSION || !Array.isArray(parsed.candles) || parsed.candles.length === 0) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.candles;
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // Ignore unavailable storage.
    }
    return null;
  }
}

function pruneOldCaches(keepKey) {
  try {
    const entries = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(CACHE_PREFIX) || key === keepKey) continue;
      let savedAt = 0;
      try {
        savedAt = Number(JSON.parse(localStorage.getItem(key))?.savedAt) || 0;
      } catch {
        savedAt = 0;
      }
      entries.push({ key, savedAt });
    }
    entries.sort((a, b) => a.savedAt - b.savedAt);
    const removeCount = Math.max(1, Math.ceil(entries.length / 3));
    entries.slice(0, removeCount).forEach((entry) => localStorage.removeItem(entry.key));
  } catch {
    // Ignore quota and storage access errors.
  }
}

function writeCache(key, candles) {
  const payload = JSON.stringify({ version: CACHE_VERSION, savedAt: Date.now(), candles });
  try {
    localStorage.setItem(key, payload);
    return;
  } catch {
    pruneOldCaches(key);
    try {
      localStorage.setItem(key, payload);
    } catch {
      // The dataset still works for this page load; it just is not cached.
    }
  }
}

/**
 * Remove cached candles for one pair (every timeframe / output size).
 * Pass no symbol to clear the whole candle cache.
 */
export function clearCandleCache(symbol = null) {
  let removed = 0;
  try {
    const match = symbol ? `${CACHE_PREFIX}${symbol}_` : CACHE_PREFIX;
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(match)) keys.push(key);
    }
    keys.forEach((key) => {
      localStorage.removeItem(key);
      removed += 1;
    });
  } catch {
    // Ignore storage access errors.
  }
  return removed;
}

export function readCandleCache(symbol, timeframe, outputSize = DEFAULT_OUTPUT_SIZE) {
  const interval = toTwelveDataInterval(timeframe);
  return readCache(getCandleCacheKey(symbol, interval, normalizeOutputSize(outputSize)));
}

function friendlyProviderError(payload, httpStatus) {
  const code = Number(payload?.code) || httpStatus;
  const raw = String(payload?.message || '')
    .replace(/\*\*/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (code === 429 || /(rate limit|credits|too many requests|api calls)/i.test(raw)) {
    return new TwelveDataError(
      'Twelve Data rate limit reached. The free plan allows 8 calls per minute and 800 per day. Wait a minute, then press Refresh Data.',
      'RATE_LIMIT',
    );
  }
  if (code === 401 || code === 403 || /(apikey|api key|unauthorized|forbidden)/i.test(raw)) {
    return new TwelveDataError(
      'Twelve Data rejected the API key. Check the key in Account & Settings and save it again.',
      'INVALID_KEY',
    );
  }
  if (code === 404 || /(symbol|figi).*(invalid|missing)|not found/i.test(raw)) {
    return new TwelveDataError(
      raw && raw.length < 160
        ? `Twelve Data could not find this symbol or timeframe. ${raw}`
        : 'Twelve Data could not find this symbol or timeframe. Pick another market.',
      'NOT_FOUND',
    );
  }
  if (httpStatus === 400) {
    return new TwelveDataError(
      raw && raw.length < 160
        ? `Twelve Data could not serve this request. ${raw}`
        : 'Twelve Data could not serve this request. Try another pair or timeframe.',
      'BAD_REQUEST',
    );
  }
  return new TwelveDataError(
    raw && raw.length < 160 ? `Twelve Data error: ${raw}` : 'Twelve Data could not return candles. Try again.',
    'PROVIDER_ERROR',
  );
}

/**
 * Fetch historical candles for one market and timeframe.
 * Returns cached data when present; otherwise calls Twelve Data once.
 *
 * @param {string} symbol        App symbol, e.g. "EURUSD"
 * @param {string} timeframe     "1m" | "5m" | "15m" | "1H" | "4H" | "1D"
 * @param {number} [outputSize]  Number of candles, default 1000
 * @returns {Promise<Array<{time:number, open:number, high:number, low:number, close:number, volume:number}>>}
 */
export async function getHistoricalCandles(symbol, timeframe, outputSize = DEFAULT_OUTPUT_SIZE) {
  const meta = getSymbolMeta(symbol);
  const apiSymbol = toTwelveDataSymbol(meta.symbol);
  const interval = toTwelveDataInterval(timeframe);
  const size = normalizeOutputSize(outputSize);
  const cacheKey = getCandleCacheKey(meta.symbol, interval, size);

  // 1. Always check the local cache first.
  const cached = readCache(cacheKey);
  if (cached) return cached;

  // 2. No key: stop before making a request.
  const apiKey = getTwelveDataApiKey();
  if (!apiKey) {
    throw new TwelveDataError(
      'No Twelve Data API key is set. Add your key in Account & Settings to load live candles.',
      'NO_API_KEY',
    );
  }

  // 3. Live request to Twelve Data.
  const url = new URL(`${TWELVE_DATA_BASE_URL}/time_series`);
  url.searchParams.set('symbol', apiSymbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('outputsize', String(size));
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('timezone', 'UTC');

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(url.toString(), { signal: controller.signal, method: 'GET' });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new TwelveDataError('Twelve Data took too long to respond. Check your connection and try again.', 'TIMEOUT');
    }
    throw new TwelveDataError(
      'Could not reach Twelve Data. Check your internet connection and try again.',
      'NETWORK',
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new TwelveDataError(
      `Twelve Data returned an unreadable response (HTTP ${response.status}). Try again.`,
      'BAD_RESPONSE',
    );
  }

  if (!response.ok || payload?.status === 'error') {
    throw friendlyProviderError(payload, response.status);
  }

  const candles = normalizeCandles(payload?.values);
  if (candles.length === 0) {
    throw new TwelveDataError(`No candles came back for ${apiSymbol} (${interval}). Try another pair or timeframe.`, 'EMPTY');
  }

  writeCache(cacheKey, candles);
  return candles;
}
