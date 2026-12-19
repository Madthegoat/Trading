/**
 * MAD Backtesting — configuration.
 *
 * TWELVE_DATA_API_KEY is the single configurable key for the app.
 * To use your own key, replace the value below, or paste a key in
 * Settings inside the app (the saved key overrides this value).
 */
export const TWELVE_DATA_API_KEY = '33fa9511f5c04a718b2ae9afcde74976';

export const API_KEY_PLACEHOLDER = 'YOUR_API_KEY';
export const TWELVE_DATA_BASE_URL = 'https://api.twelvedata.com';
export const TWELVE_DATA_WS_URL = 'wss://ws.twelvedata.com/v1/quotes/price';

/** Number of candles requested for a chart load. */
export const CANDLE_OUTPUT_SIZE = 700;

/** Cache lifetimes (candles are cached in localStorage). */
export const CANDLE_CACHE_TTL_MS = 10 * 60 * 1000;
export const LIVE_CANDLE_TTL_MS = 45 * 1000;

/** Live polling intervals. Tuned for the Twelve Data free plan (8 credits/min). */
export const LIVE_QUOTE_POLL_MS = 25 * 1000;
export const LIVE_WATCHLIST_POLL_MS = 25 * 1000;
export const WATCHLIST_REFRESH_BATCH = 2;
export const LIVE_CANDLES_REFRESH_MS = 3 * 60 * 1000;
export const QUOTE_MEM_MAX_AGE_MS = 20 * 1000;

/** Live WebSocket feed timing. */
export const LIVE_WS_HEARTBEAT_MS = 10 * 1000;
export const LIVE_WS_RECONNECT_MS = 3 * 1000;
export const LIVE_WS_STALE_MS = 30 * 1000;
export const WATCHLIST_CHUNK_SIZE = 3;

/** Twelve Data free plan: 8 API credits per minute. One quote = 1 credit per symbol. */
export const RATE_LIMIT_CREDITS_PER_MINUTE = 8;
export const RATE_WINDOW_MS = 60 * 1000;

/** Timeframes offered in the UI, mapped to Twelve Data interval values. */
export const TIMEFRAMES = [
  { id: '1m', label: '1m', interval: '1min', intraday: true, ms: 60 * 1000, barLabel: '1 min' },
  { id: '5m', label: '5m', interval: '5min', intraday: true, ms: 5 * 60 * 1000, barLabel: '5 min' },
  { id: '15m', label: '15m', interval: '15min', intraday: true, ms: 15 * 60 * 1000, barLabel: '15 min' },
  { id: '30m', label: '30m', interval: '30min', intraday: true, ms: 30 * 60 * 1000, barLabel: '30 min' },
  { id: '1h', label: '1h', interval: '1h', intraday: true, ms: 60 * 60 * 1000, barLabel: '1 hour' },
  { id: '4h', label: '4h', interval: '4h', intraday: true, ms: 4 * 60 * 60 * 1000, barLabel: '4 hours' },
  { id: '1D', label: '1D', interval: '1day', intraday: false, ms: 24 * 60 * 60 * 1000, barLabel: '1 day' },
  { id: '1W', label: '1W', interval: '1week', intraday: false, ms: 7 * 24 * 60 * 60 * 1000, barLabel: '1 week' },
];

export const DEFAULT_TIMEFRAME = '15m';
export const DEFAULT_SYMBOL = 'EUR/USD';

/** Backtest replay speed: label -> delay between bars in ms. */
export const SPEED_OPTIONS = [
  { id: '0.5x', label: '0.5×', ms: 1400 },
  { id: '1x', label: '1×', ms: 800 },
  { id: '2x', label: '2×', ms: 420 },
  { id: '5x', label: '5×', ms: 140 },
];
export const DEFAULT_SPEED = '1x';

/** Risk-to-reward presets for the position tool and backtest panel. */
export const RR_PRESETS = [1, 1.5, 2, 3];

export const DEFAULT_WATCHLIST = [
  'EUR/USD',
  'GBP/USD',
  'USD/JPY',
  'EUR/AUD',
  'XAU/USD',
  'BTC/USD',
  'SOL/USD',
  'XRP/USD',
];

export const DEFAULT_INDICATORS = {
  ema20: false,
  ema50: false,
  ema200: false,
  sma20: false,
  volume: false,
  rsi: false,
};

export const DEFAULT_WORKSPACE = {
  watchlist: DEFAULT_WATCHLIST,
  customSymbols: [],
  balance: 10000,
  riskPct: 1,
  riskMode: 'pct',
  fixedRiskUsd: 100,
  rr: 2,
  magnet: false,
  syncDrawings: true,
  direction: 'long',
  slPips: 20,
  tpPips: 40,
  speed: DEFAULT_SPEED,
  rightPanelCollapsed: false,
  indicators: DEFAULT_INDICATORS,
};

/** Zone tint options. */
export const ZONE_COLORS = {
  white: { label: 'White', hex: '#FFFFFF', rgb: '255,255,255' },
  gray: { label: 'Gray', hex: '#9A9A9A', rgb: '154,154,154' },
  red: { label: 'Red', hex: '#E5484D', rgb: '229,72,77' },
  green: { label: 'Green', hex: '#23B26D', rgb: '35,178,109' },
};

export const STORAGE_KEYS = {
  apiKey: 'matt_trading:v1:api_key',
  workspace: 'matt_trading:v1:workspace',
  drawings: 'matt_trading:v1:drawings:',
  trades: 'matt_trading:v1:trades',
  candlePrefix: 'matt_trading:v1:candles:',
};

/** Default indicator colours (monochrome scale). */
export const INDICATOR_META = {
  ema20: { label: 'EMA 20', color: '#FFFFFF', swatch: 'solid' },
  ema50: { label: 'EMA 50', color: '#A3A3A3', swatch: 'solid' },
  ema200: { label: 'EMA 200', color: '#6A6A6A', swatch: 'solid' },
  sma20: { label: 'SMA 20', color: '#CFCFCF', swatch: 'dashed' },
  volume: { label: 'Volume', color: '#9C9C9C', swatch: 'bars' },
  rsi: { label: 'RSI 14', color: '#DADADA', swatch: 'dot' },
};
