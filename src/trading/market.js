import { calculateSetup } from '../utils/calc.js';
import { roundPrice } from '../utils/format.js';
import { TIMEFRAMES } from './config.js';

/* ------------------------------------------------------------------ */
/* Timeframes                                                         */
/* ------------------------------------------------------------------ */

export const TIMEFRAME_LIST = TIMEFRAMES;
export const TIMEFRAME_IDS = TIMEFRAMES.map((tf) => tf.id);

export function getTimeframeMeta(timeframe) {
  return TIMEFRAMES.find((tf) => tf.id === timeframe) || TIMEFRAMES[0];
}

export function isIntraday(timeframe) {
  return Boolean(getTimeframeMeta(timeframe).intraday);
}

/* ------------------------------------------------------------------ */
/* Symbol catalog                                                     */
/* ------------------------------------------------------------------ */

const FIAT = new Set(['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD', 'CHF', 'NZD', 'SEK', 'NOK', 'SGD', 'HKD', 'MXN', 'ZAR', 'TRY', 'CNH']);
const CRYPTO = new Set(['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'BNB', 'ADA', 'LTC', 'DOT', 'AVAX', 'LINK', 'MATIC', 'SHIB', 'TRX', 'USDT', 'USDC', 'BCH', 'XLM', 'ATOM', 'UNI', 'ETC']);

/** Rough USD value of one pip on one standard lot, used when no table value exists. */
const FX_PIP_VALUE = {
  'EUR/USD': 10,
  'GBP/USD': 10,
  'AUD/USD': 10,
  'NZD/USD': 10,
  'EUR/AUD': 6.6,
  'EUR/GBP': 11.8,
  'EUR/CHF': 11.4,
  'EUR/CAD': 7.3,
  'EUR/NZD': 6,
  'GBP/AUD': 6.6,
  'GBP/CAD': 7.3,
  'GBP/CHF': 11.4,
  'GBP/NZD': 6,
  'AUD/CAD': 7.3,
  'AUD/CHF': 11.4,
  'AUD/NZD': 6,
  'USD/CAD': 7.3,
  'USD/CHF': 11.4,
  'USD/JPY': 6.7,
  'GBP/JPY': 6.7,
  'EUR/JPY': 6.7,
  'AUD/JPY': 6.7,
  'CAD/JPY': 6.7,
  'CHF/JPY': 6.7,
  'NZD/JPY': 6.7,
};

function fxMeta(base, quote, name, extra = {}) {
  const symbol = `${base}/${quote}`;
  const jpy = quote === 'JPY';
  const pipSize = jpy ? 0.01 : 0.0001;
  const digits = jpy ? 3 : 5;
  const pipValue = FX_PIP_VALUE[symbol] ?? (quote === 'USD' ? 10 : 7);
  const sl = jpy ? 20 : 20;
  return {
    symbol,
    apiSymbol: symbol,
    kind: 'Forex',
    name,
    base,
    quote,
    digits,
    tickSize: jpy ? 0.001 : 0.00001,
    pipSize,
    pipValuePerLot: pipValue,
    contractSize: 100000,
    lotDecimals: 2,
    defaultSlPips: sl,
    defaultTpPips: sl * 2,
    ...extra,
  };
}

function metalMeta(base, quote, name, extra = {}) {
  const symbol = `${base}/${quote}`;
  const silver = base === 'XAG';
  const digits = silver ? 3 : 2;
  const pipSize = silver ? 0.01 : 0.1;
  return {
    symbol,
    apiSymbol: symbol,
    kind: 'Metals',
    name,
    base,
    quote,
    digits,
    tickSize: silver ? 0.001 : 0.01,
    pipSize,
    pipValuePerLot: silver ? 50 : 10,
    contractSize: silver ? 5000 : 100,
    lotDecimals: 2,
    defaultSlPips: 100,
    defaultTpPips: 200,
    ...extra,
  };
}

function cryptoMeta(base, quote, name, extra = {}) {
  const symbol = `${base}/${quote}`;
  const table = {
    BTC: { digits: 2, tickSize: 0.01, pipSize: 1, contractSize: 1, pipValuePerLot: 1, lotDecimals: 4, sl: 500 },
    ETH: { digits: 2, tickSize: 0.01, pipSize: 1, contractSize: 1, pipValuePerLot: 1, lotDecimals: 3, sl: 80 },
    SOL: { digits: 3, tickSize: 0.001, pipSize: 0.01, contractSize: 100, pipValuePerLot: 1, lotDecimals: 3, sl: 500 },
    XRP: { digits: 5, tickSize: 0.00001, pipSize: 0.0001, contractSize: 1000, pipValuePerLot: 0.1, lotDecimals: 2, sl: 500 },
  }[base] || { digits: 5, tickSize: 0.00001, pipSize: 0.0001, contractSize: 1000, pipValuePerLot: 0.1, lotDecimals: 2, sl: 500 };
  return {
    symbol,
    apiSymbol: symbol,
    kind: 'Crypto',
    name,
    base,
    quote,
    digits: table.digits,
    tickSize: table.tickSize,
    pipSize: table.pipSize,
    pipValuePerLot: table.pipValuePerLot,
    contractSize: table.contractSize,
    lotDecimals: table.lotDecimals,
    defaultSlPips: table.sl,
    defaultTpPips: table.sl * 2,
    ...extra,
  };
}

function equityMeta(symbol, name, extra = {}) {
  return {
    symbol,
    apiSymbol: symbol,
    kind: 'Equity',
    name,
    base: symbol,
    quote: 'USD',
    digits: 2,
    tickSize: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01, // one unit: $0.01 per pip
    contractSize: 1,
    lotDecimals: 2,
    defaultSlPips: 150,
    defaultTpPips: 300,
    ...extra,
  };
}

export const SYMBOL_CATALOG = [
  // Major Forex
  fxMeta('EUR', 'USD', 'Euro / US Dollar'),
  fxMeta('GBP', 'USD', 'British Pound / US Dollar'),
  fxMeta('USD', 'JPY', 'US Dollar / Japanese Yen'),
  fxMeta('USD', 'CHF', 'US Dollar / Swiss Franc'),
  fxMeta('USD', 'CAD', 'US Dollar / Canadian Dollar'),
  fxMeta('AUD', 'USD', 'Australian Dollar / US Dollar'),
  fxMeta('NZD', 'USD', 'New Zealand Dollar / US Dollar'),
  fxMeta('EUR', 'GBP', 'Euro / British Pound'),
  fxMeta('EUR', 'JPY', 'Euro / Japanese Yen'),
  fxMeta('EUR', 'AUD', 'Euro / Australian Dollar'),
  fxMeta('EUR', 'CHF', 'Euro / Swiss Franc'),
  fxMeta('EUR', 'CAD', 'Euro / Canadian Dollar'),
  fxMeta('EUR', 'NZD', 'Euro / New Zealand Dollar'),
  fxMeta('GBP', 'JPY', 'British Pound / Japanese Yen'),
  fxMeta('GBP', 'AUD', 'British Pound / Australian Dollar'),
  fxMeta('GBP', 'CHF', 'British Pound / Swiss Franc'),
  fxMeta('GBP', 'CAD', 'British Pound / Canadian Dollar'),
  fxMeta('GBP', 'NZD', 'British Pound / New Zealand Dollar'),
  fxMeta('AUD', 'JPY', 'Australian Dollar / Japanese Yen'),
  fxMeta('AUD', 'CAD', 'Australian Dollar / Canadian Dollar'),
  fxMeta('AUD', 'CHF', 'Australian Dollar / Swiss Franc'),
  fxMeta('AUD', 'NZD', 'Australian Dollar / New Zealand Dollar'),
  fxMeta('CAD', 'JPY', 'Canadian Dollar / Japanese Yen'),
  fxMeta('CHF', 'JPY', 'Swiss Franc / Japanese Yen'),
  fxMeta('NZD', 'JPY', 'New Zealand Dollar / Japanese Yen'),
  // Metals
  metalMeta('XAU', 'USD', 'Gold Spot / US Dollar'),
  metalMeta('XAG', 'USD', 'Silver Spot / US Dollar'),
  metalMeta('XPT', 'USD', 'Platinum Spot / US Dollar'),
  // Crypto
  cryptoMeta('BTC', 'USD', 'Bitcoin / US Dollar'),
  cryptoMeta('ETH', 'USD', 'Ethereum / US Dollar'),
  cryptoMeta('SOL', 'USD', 'Solana / US Dollar'),
  cryptoMeta('XRP', 'USD', 'XRP / US Dollar'),
  cryptoMeta('BNB', 'USD', 'BNB / US Dollar'),
  cryptoMeta('DOGE', 'USD', 'Dogecoin / US Dollar'),
  cryptoMeta('ADA', 'USD', 'Cardano / US Dollar'),
  cryptoMeta('LTC', 'USD', 'Litecoin / US Dollar'),
  cryptoMeta('DOT', 'USD', 'Polkadot / US Dollar'),
  cryptoMeta('AVAX', 'USD', 'Avalanche / US Dollar'),
  cryptoMeta('LINK', 'USD', 'Chainlink / US Dollar'),
  cryptoMeta('MATIC', 'USD', 'Polygon / US Dollar'),
  // Equities & indices
  equityMeta('AAPL', 'Apple Inc.'),
  equityMeta('MSFT', 'Microsoft Corp.'),
  equityMeta('NVDA', 'NVIDIA Corp.'),
  equityMeta('TSLA', 'Tesla Inc.'),
  equityMeta('AMZN', 'Amazon.com Inc.'),
  equityMeta('GOOGL', 'Alphabet Inc.'),
  equityMeta('META', 'Meta Platforms Inc.'),
  equityMeta('SPY', 'SPDR S&P 500 ETF'),
  equityMeta('QQQ', 'Invesco QQQ Trust'),
  equityMeta('SPX500', 'S&P 500 Index', { kind: 'Index', defaultSlPips: 2000, defaultTpPips: 4000 }),
  equityMeta('NAS100', 'Nasdaq 100 Index', { kind: 'Index', defaultSlPips: 2000, defaultTpPips: 4000 }),
];

export const SYMBOL_KINDS = ['Forex', 'Metals', 'Crypto', 'Equity', 'Index'];

export const CATALOG_MAP = new Map(SYMBOL_CATALOG.map((item) => [item.symbol, item]));

const KIND_PLURAL = {
  Forex: 'Forex',
  Metals: 'Metals',
  Crypto: 'Crypto',
  Equity: 'Equities',
  Index: 'Indices',
};

export function kindLabel(kind) {
  return KIND_PLURAL[kind] || kind;
}

/**
 * Clean a user-entered symbol.
 * "eurusd" -> "EUR/USD", "xauusd" -> "XAU/USD", "btcusdt" -> "BTC/USD",
 * "aapl" -> "AAPL", "EUR-USD" -> "EUR/USD".
 */
export function normalizeSymbolInput(raw) {
  let s = String(raw ?? '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  if (s.includes('/')) {
    const parts = s.split('/').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const base = parts[0];
      const quote = parts[1] === 'USDT' ? 'USD' : parts[1];
      return `${base}/${quote}`;
    }
    return parts[0] || '';
  }
  const compact = s.replace(/[^A-Z0-9]/g, '');
  if (!compact) return '';
  if (compact.length === 6) {
    const base = compact.slice(0, 3);
    const quoteRaw = compact.slice(3);
    const quote = quoteRaw === 'USDT' ? 'USD' : quoteRaw;
    if ((FIAT.has(base) || CRYPTO.has(base) || ['XAU', 'XAG', 'XPT', 'XPD'].includes(base)) && (FIAT.has(quote) || CRYPTO.has(quote))) {
      return `${base}/${quote}`;
    }
  }
  if (compact.endsWith('USDT') && compact.length > 4) {
    const base = compact.slice(0, -4);
    if (CRYPTO.has(base) || base.length >= 2) return `${base}/USD`;
  }
  if (compact.endsWith('USD') && compact.length > 3) {
    const base = compact.slice(0, -3);
    if (CRYPTO.has(base) || ['XAU', 'XAG', 'XPT', 'XPD'].includes(base)) return `${base}/USD`;
  }
  return compact;
}

/** Build metadata for any display symbol, including custom user symbols. */
export function getSymbolMeta(symbol) {
  const clean = normalizeSymbolInput(symbol) || String(symbol || '').toUpperCase();
  if (CATALOG_MAP.has(clean)) return CATALOG_MAP.get(clean);

  if (clean.includes('/')) {
    const [base, quote] = clean.split('/');
    if (CATALOG_MAP.has(clean)) return CATALOG_MAP.get(clean);
    if (['XAU', 'XAG', 'XPT', 'XPD'].includes(base)) {
      return metalMeta(base, quote, `${base}/${quote} · Custom metal`);
    }
    if (CRYPTO.has(base)) {
      return cryptoMeta(base, quote, `${base}/${quote} · Custom crypto`);
    }
    if (FIAT.has(base) || FIAT.has(quote) || base.length === 3) {
      return fxMeta(base, quote, `${base}/${quote} · Custom pair`);
    }
  }

  return equityMeta(clean, `${clean} · Custom symbol`);
}

/** Find catalog entries (and custom symbols) that match a search query. */
export function searchSymbolCatalog(query, customSymbols = []) {
  const raw = String(query ?? '').trim().toUpperCase();
  const compact = raw.replace(/[^A-Z0-9]/g, '');
  const matches = (item) => {
    if (!raw) return true;
    const sym = item.symbol.toUpperCase();
    const symCompact = sym.replace(/[^A-Z0-9]/g, '');
    return (
      sym.includes(raw) ||
      symCompact.includes(compact) ||
      item.name.toUpperCase().includes(raw) ||
      item.kind.toUpperCase().includes(raw)
    );
  };

  const custom = customSymbols
    .map((s) => CATALOG_MAP.get(s) || getSymbolMeta(s))
    .filter((item) => !CATALOG_MAP.has(item.symbol) && item.symbol);
  const all = [...custom, ...SYMBOL_CATALOG];
  if (!raw) return all;
  return all.filter(matches);
}

/* ------------------------------------------------------------------ */
/* Indicator math                                                     */
/* ------------------------------------------------------------------ */

/** Simple moving average. Returns [{ time, value }]. */
export function calcSMA(candles, period) {
  const out = [];
  if (!candles || candles.length < period) return out;
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) out.push({ time: candles[i].time, value: sum / period });
  }
  return out;
}

/** Exponential moving average, seeded with the first SMA. */
export function calcEMA(candles, period) {
  const out = [];
  if (!candles || candles.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i += 1) seed += candles[i].close;
  let ema = seed / period;
  out.push({ time: candles[period - 1].time, value: ema });
  for (let i = period; i < candles.length; i += 1) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: ema });
  }
  return out;
}

/** Relative Strength Index (Wilder smoothing). Returns [{ time, value }]. */
export function calcRSI(candles, period = 14) {
  const out = [];
  if (!candles || candles.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    if (change >= 0) gain += change;
    else loss -= change;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const value = () => {
    if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
    const rs = avgGain / avgLoss;
    return 100 - 100 / (1 + rs);
  };
  out.push({ time: candles[period].time, value: value() });
  for (let i = period + 1; i < candles.length; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    const up = change > 0 ? change : 0;
    const down = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + up) / period;
    avgLoss = (avgLoss * (period - 1) + down) / period;
    out.push({ time: candles[i].time, value: value() });
  }
  return out;
}

export function lastValue(data) {
  return data && data.length ? data[data.length - 1].value : null;
}

/* ------------------------------------------------------------------ */
/* Trade setup helpers                                                */
/* ------------------------------------------------------------------ */

/**
 * Build a trade setup from entry price and pip distances.
 * Returns { valid, error, entry, stopLoss, takeProfit, slPips, tpPips,
 *           rr, riskAmount, rewardAmount, lots, units, slDistance, tpDistance }.
 */
export function buildTradeSetup({ direction, entry, slPips, tpPips, riskPct, balance, meta }) {
  if (!Number.isFinite(entry) || entry <= 0) {
    return { valid: false, error: 'No current price is available yet. Wait for the chart to load.' };
  }
  if (!Number.isFinite(slPips) || slPips <= 0) {
    return { valid: false, error: 'Stop loss must be greater than 0 pips.' };
  }
  if (!Number.isFinite(tpPips) || tpPips <= 0) {
    return { valid: false, error: 'Take profit must be greater than 0 pips.' };
  }
  if (!Number.isFinite(balance) || balance <= 0) {
    return { valid: false, error: 'Balance must be greater than 0.' };
  }
  if (!Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 100) {
    return { valid: false, error: 'Risk must be between 0 and 100 percent.' };
  }
  const dir = direction === 'long' ? 1 : -1;
  const roundedEntry = roundPrice(entry, meta);
  const stopLoss = roundPrice(roundedEntry - dir * slPips * meta.pipSize, meta);
  const takeProfit = roundPrice(roundedEntry + dir * tpPips * meta.pipSize, meta);
  if (stopLoss <= 0) {
    return { valid: false, error: 'Stop loss would be below zero. Reduce the stop distance.' };
  }
  const calc = calculateSetup({
    direction,
    entry: roundedEntry,
    stopLoss,
    takeProfit,
    riskPct,
    balance,
    meta,
  });
  if (!calc.valid) return { ...calc, error: calc.error || 'Check the setup values.' };
  return {
    ...calc,
    valid: true,
    error: '',
    entry: roundedEntry,
    stopLoss,
    takeProfit,
  };
}

/** Price levels for a drawn Long/Short position tool, using its saved R:R. */
export function positionLevels(drawing, meta) {
  if (!drawing || !drawing.points || drawing.points.length < 2) return null;
  const entry = Number(drawing.points[0].price);
  const stop = Number(drawing.points[1].price);
  const isLong = drawing.type === 'long';
  if (!isLong && drawing.type !== 'short') return null;
  if (!(entry > 0) || !(stop > 0)) return null;
  // A long stop must sit below entry; a short stop must sit above entry.
  if (isLong ? !(stop < entry) : !(stop > entry)) return null;
  const risk = Math.abs(entry - stop);
  if (!(risk > meta.tickSize * 2)) return null;
  const rrRaw = Number(drawing.rr);
  const rr = Number.isFinite(rrRaw) && rrRaw > 0 ? Math.min(100, Math.max(0.1, rrRaw)) : 2;
  const dir = isLong ? 1 : -1;
  const slPips = risk / meta.pipSize;
  const tpPips = slPips * rr;
  return {
    direction: drawing.type,
    isLong,
    entryPrice: roundPrice(entry, meta),
    stopLoss: roundPrice(stop, meta),
    takeProfit: roundPrice(entry + dir * risk * rr, meta),
    slPips,
    tpPips,
    rr,
    risk,
  };
}

/** Turn a drawn Long/Short position tool into setup values. */
export function positionSetupFromDrawing(drawing, meta) {
  const levels = positionLevels(drawing, meta);
  if (!levels) return null;
  return {
    direction: levels.direction,
    entryPrice: levels.entryPrice,
    stopLoss: levels.stopLoss,
    takeProfit: levels.takeProfit,
    slPips: levels.slPips,
    tpPips: levels.tpPips,
    rr: levels.rr,
  };
}

/** Stop/target hit test on a single live price. */
export function evaluateExitAtPrice(position, price) {
  if (!position || !Number.isFinite(price)) return null;
  const long = position.direction === 'long';
  if (long) {
    if (price <= position.stopLoss) return { exitPrice: position.stopLoss, reason: 'stop_loss' };
    if (price >= position.takeProfit) return { exitPrice: position.takeProfit, reason: 'take_profit' };
  } else {
    if (price >= position.stopLoss) return { exitPrice: position.stopLoss, reason: 'stop_loss' };
    if (price <= position.takeProfit) return { exitPrice: position.takeProfit, reason: 'take_profit' };
  }
  return null;
}

/** Short, plain-language pip text, e.g. "20 pips". */
export function pipsText(value) {
  const n = Math.abs(Number(value) || 0);
  const text = n >= 100 || Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1);
  return `${text} pips`;
}

export function createId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
