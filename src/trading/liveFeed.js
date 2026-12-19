/**
 * Twelve Data live price WebSocket stream.
 *
 * The price endpoint only sends { symbol, price, timestamp } ticks, so the app
 * applies each tick to the active candle in memory. Only one stream can be
 * open at a time; starting a new stream closes the previous one.
 */
import {
  LIVE_WS_HEARTBEAT_MS,
  LIVE_WS_RECONNECT_MS,
  LIVE_WS_STALE_MS,
  TWELVE_DATA_WS_URL,
} from './config.js';
import { roundPrice } from '../utils/format.js';

let activeStream = null;

function normalizeSymbol(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function tickTimeSeconds(timestamp) {
  const raw = Number(timestamp);
  if (!Number.isFinite(raw) || raw <= 0) return Math.floor(Date.now() / 1000);
  return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
}

/** Unix time (seconds) of the candle that contains this tick timestamp. */
export function barStartForTimeframe(timeframe, timestampSeconds) {
  const meta = timeframe || {};
  const ts = tickTimeSeconds(timestampSeconds);
  if (meta.id === '1W') {
    const dayStart = Math.floor(ts / 86400) * 86400;
    const day = new Date(dayStart * 1000).getUTCDay();
    const daysFromMonday = (day + 6) % 7;
    return dayStart - daysFromMonday * 86400;
  }
  const seconds = Math.max(1, Math.round((Number(meta.ms) || 60 * 1000) / 1000));
  return Math.floor(ts / seconds) * seconds;
}

/**
 * Return a new candle list with the tick applied. Updates the active bar's
 * close/high/low, or appends the first tick of a new interval as a new bar.
 */
export function applyPriceTickToCandles(current, tick, timeframe, meta) {
  if (!Array.isArray(current) || !current.length) return current;
  const rawPrice = Number(tick?.price);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return current;
  const price = meta ? roundPrice(rawPrice, meta) : rawPrice;
  const time = barStartForTimeframe(timeframe, tick?.timestamp);
  const last = current[current.length - 1];
  if (time < last.time) return current;
  if (time === last.time) {
    return [
      ...current.slice(0, -1),
      {
        ...last,
        high: Math.max(last.high, price),
        low: Math.min(last.low, price),
        close: price,
      },
    ];
  }
  return [
    ...current,
    {
      time,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 0,
    },
  ];
}

/**
 * Open the single live price stream for one symbol.
 * Returns a stop function that closes the socket and clears every timer.
 */
export function startLivePriceStream({ apiKey, symbol, onTick, onStatus, onError }) {
  if (activeStream) {
    activeStream.close();
    activeStream = null;
  }

  const apiSymbol = String(symbol || '');
  const stream = {
    closed: false,
    socket: null,
    heartbeatTimer: null,
    idleTimer: null,
    reconnectTimer: null,
    lastTickAt: 0,
    subscribedAt: 0,
    lastTickKey: '',
    close: null,
  };
  let status = '';

  const setStatus = (next) => {
    if (stream.closed || status === next) return;
    status = next;
    onStatus?.(next);
  };

  const clearHeartbeat = () => {
    if (stream.heartbeatTimer) {
      window.clearInterval(stream.heartbeatTimer);
      stream.heartbeatTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (stream.closed || stream.reconnectTimer) return;
    stream.reconnectTimer = window.setTimeout(() => {
      stream.reconnectTimer = null;
      connect();
    }, LIVE_WS_RECONNECT_MS);
  };

  const connect = () => {
    if (stream.closed) return;
    if (!apiKey) {
      onError?.('No Twelve Data API key is set. Open Settings and add a key.');
      setStatus('closed');
      return;
    }
    if (stream.socket && (stream.socket.readyState === 0 || stream.socket.readyState === 1)) return;

    stream.subscribedAt = 0;
    setStatus('connecting');

    let ws;
    try {
      ws = new WebSocket(`${TWELVE_DATA_WS_URL}?apikey=${encodeURIComponent(apiKey)}`);
    } catch {
      onError?.('Could not open the live WebSocket connection. Retrying...');
      scheduleReconnect();
      return;
    }
    stream.socket = ws;

    ws.onopen = () => {
      if (stream.closed || stream.socket !== ws) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        return;
      }
      stream.subscribedAt = Date.now();
      try {
        ws.send(JSON.stringify({ action: 'subscribe', params: { symbols: apiSymbol } }));
      } catch {
        /* ignore send errors; onclose will reconnect */
      }
      clearHeartbeat();
      stream.heartbeatTimer = window.setInterval(() => {
        if (stream.closed || stream.socket !== ws) return;
        if (ws.readyState === 1) {
          try {
            ws.send(JSON.stringify({ action: 'heartbeat' }));
          } catch {
            /* ignore */
          }
        }
      }, LIVE_WS_HEARTBEAT_MS);
    };

    ws.onmessage = (event) => {
      if (stream.closed || stream.socket !== ws) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message || typeof message !== 'object') return;

      if (message.event === 'price') {
        if (message.symbol && normalizeSymbol(message.symbol) !== normalizeSymbol(apiSymbol)) return;
        const price = Number(message.price);
        if (!Number.isFinite(price) || price <= 0) return;
        const timestamp = tickTimeSeconds(message.timestamp);
        stream.lastTickAt = Date.now();
        setStatus('live');
        // The feed repeats unchanged quotes; skip exact duplicates.
        const tickKey = `${timestamp}:${price}`;
        if (tickKey === stream.lastTickKey) return;
        stream.lastTickKey = tickKey;
        onTick?.({ symbol: apiSymbol, price, timestamp });
        return;
      }

      if (message.event === 'subscribe-status' || message.event === 'subscribe') {
        if (message.status === 'error' || (Array.isArray(message.fails) && message.fails.length)) {
          const fail = Array.isArray(message.fails) && message.fails.length ? message.fails[0] : null;
          onError?.(
            message.message ||
              fail?.message ||
              fail?.msg ||
              'Could not subscribe to the live price feed.',
          );
        } else if (!stream.subscribedAt) {
          stream.subscribedAt = Date.now();
        }
        return;
      }

      if (message.status === 'error' || message.event === 'error') {
        onError?.(message.message || 'Live price feed error.');
      }
    };

    ws.onerror = () => {
      if (stream.closed || stream.socket !== ws) return;
      onError?.('Live WebSocket connection had an error. Reconnecting...');
    };

    ws.onclose = () => {
      if (stream.socket === ws) {
        stream.socket = null;
        clearHeartbeat();
      }
      if (stream.closed) return;
      setStatus('connecting');
      scheduleReconnect();
    };
  };

  stream.close = () => {
    if (stream.closed) return;
    stream.closed = true;
    clearHeartbeat();
    if (stream.idleTimer) window.clearInterval(stream.idleTimer);
    if (stream.reconnectTimer) window.clearTimeout(stream.reconnectTimer);
    stream.idleTimer = null;
    stream.reconnectTimer = null;
    const ws = stream.socket;
    stream.socket = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    if (activeStream === stream) activeStream = null;
  };

  activeStream = stream;

  stream.idleTimer = window.setInterval(() => {
    if (stream.closed) return;
    const now = Date.now();
    if (status === 'live' && stream.lastTickAt && now - stream.lastTickAt >= LIVE_WS_STALE_MS) {
      setStatus('closed');
    } else if (status === 'connecting' && stream.subscribedAt && now - stream.subscribedAt >= LIVE_WS_STALE_MS) {
      setStatus('closed');
    }
  }, 1000);

  connect();
  return () => stream.close();
}
