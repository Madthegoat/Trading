/**
 * Offline CSV backtesting data engine.
 *
 * Parsed 1-minute candles are stored in IndexedDB per symbol as one compact
 * Float64Array of [timestampMs, open, high, low, close, volume, ...] rows.
 * Higher timeframes are resampled on demand from that single base series.
 */

const DB_NAME = 'matt_trading_csv_v1';
const DB_VERSION = 1;
const STORE_DATA = 'datasets';
const STORE_META = 'meta';

const CHUNK_VALUES = 600000; // 100,000 bars per chunk
const resampleCache = new Map();

/* ------------------------------------------------------------------ */
/* IndexedDB                                                           */
/* ------------------------------------------------------------------ */

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support IndexedDB, so CSV data cannot be stored.'));
      return;
    }
    let request;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      reject(new Error('Could not open the local CSV database.'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DATA)) db.createObjectStore(STORE_DATA, { keyPath: 'symbol' });
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'symbol' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Could not open the local CSV database.'));
    request.onblocked = () => reject(new Error('The local CSV database is blocked by another tab. Close it and try again.'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Local CSV storage request failed.'));
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Local CSV storage transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Local CSV storage transaction was cancelled.'));
  });
}

/** Lightweight metadata without loading the candle array. */
export async function getCsvMeta(symbol) {
  const db = await openDb();
  const tx = db.transaction(STORE_META, 'readonly');
  const row = await requestResult(tx.objectStore(STORE_META).get(String(symbol)));
  return row || null;
}

/** Remove a symbol's uploaded CSV dataset from IndexedDB. */
export async function deleteCsvDataset(symbol) {
  const key = String(symbol);
  const db = await openDb();
  const tx = db.transaction([STORE_DATA, STORE_META], 'readwrite');
  tx.objectStore(STORE_DATA).delete(key);
  tx.objectStore(STORE_META).delete(key);
  await transactionDone(tx);
  clearResampleCache(key);
}

/** Clear all cached resampled arrays (optionally for one symbol). */
export function clearResampleCache(symbol) {
  if (!symbol) {
    resampleCache.clear();
    return;
  }
  const prefix = `${symbol}|`;
  for (const key of resampleCache.keys()) {
    if (key.startsWith(prefix)) resampleCache.delete(key);
  }
}

/** Save a parsed dataset under the active display symbol. */
export async function saveCsvDataset(symbol, parsed, fileName = '') {
  const key = String(symbol);
  const importedAt = Date.now();
  const meta = {
    symbol: key,
    fileName: String(fileName || ''),
    importedAt,
    count: parsed.count,
    baseMs: parsed.baseMs,
    startMs: parsed.startMs,
    endMs: parsed.endMs,
  };
  const db = await openDb();
  const tx = db.transaction([STORE_DATA, STORE_META], 'readwrite');
  tx.objectStore(STORE_DATA).put({ ...meta, values: parsed.values });
  tx.objectStore(STORE_META).put(meta);
  await transactionDone(tx);
  clearResampleCache(key);
  return meta;
}

/* ------------------------------------------------------------------ */
/* CSV parser                                                          */
/* ------------------------------------------------------------------ */

function normalizeHeaderName(value) {
  return String(value ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function detectDelimiter(headerLine) {
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  let best = ',';
  let bestCount = -1;
  Object.entries(counts).forEach(([delim, count]) => {
    if (count > bestCount) {
      best = delim;
      bestCount = count;
    }
  });
  return bestCount > 0 ? best : ',';
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delimiter) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((cell) => cell.trim());
}

function isNumericCell(cell) {
  return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(String(cell ?? '').trim());
}

function headerRole(cell) {
  const h = normalizeHeaderName(cell);
  if (!h) return null;
  if (['datetime', 'date_time', 'timestamp', 'gmttime', 'localtime', 'dateutc', 'timeutc', 'timegmt'].includes(h)) {
    return h === 'date_time' ? 'date' : 'datetime';
  }
  if (h === 'date' || h === 'tradedate' || h === 'day') return 'date';
  if (h === 'time' || h === 'tradetime' || h === 'hour') return 'time';
  if (['open', 'o', 'openprice'].includes(h)) return 'open';
  if (['high', 'h', 'highprice', 'max'].includes(h)) return 'high';
  if (['low', 'l', 'lowprice', 'min'].includes(h)) return 'low';
  if (['close', 'c', 'closeprice', 'last', 'price', 'adjclose'].includes(h)) return 'close';
  if (['volume', 'v', 'vol', 'tickvol', 'tickvolume'].includes(h)) return 'volume';
  return null;
}

function detectHeader(cells) {
  const roles = cells.map(headerRole);
  const known = roles.filter(Boolean);
  if (known.length < 3) return null;
  if (!roles.includes('open') || !roles.includes('close')) return null;
  // A header row must not look like an OHLC data row.
  if (cells.slice(0, 3).every(isNumericCell)) return null;
  const index = { datetime: -1, date: -1, time: -1, open: -1, high: -1, low: -1, close: -1, volume: -1 };
  roles.forEach((role, i) => {
    if (!role) return;
    if (role === 'date' && index.datetime < 0 && index.date < 0) index.date = i;
    else if (role === 'datetime' && index.datetime < 0) index.datetime = i;
    else if (role === 'time' && index.time < 0) index.time = i;
    else if (role === 'time' && index.datetime < 0) index.time = i;
    else if (index[role] < 0) index[role] = i;
  });
  if (index.datetime < 0 && index.date < 0) return null;
  return index;
}

function epochToMs(n) {
  if (!Number.isFinite(n)) return NaN;
  const abs = Math.abs(n);
  if (abs >= 1e17) return Math.round(n / 1e6); // nanoseconds
  if (abs >= 1e14) return Math.round(n / 1000); // microseconds
  if (abs >= 1e11) return Math.round(n); // milliseconds
  if (abs >= 1e8) return Math.round(n * 1000); // seconds
  return NaN;
}

function parseTimestampMs(raw) {
  const text = String(raw ?? '').trim().replace(/^"|"$/g, '');
  if (!text) return NaN;
  if (/^[+-]?\d+(\.\d+)?$/.test(text)) return epochToMs(Number(text));

  // Compact YYYYMMDD or YYYYMMDD HHMMSS / YYYYMMDDHHMMSS
  let m = text.match(/^(\d{4})(\d{2})(\d{2})(?:[\sT]?(\d{2})(\d{2})(\d{2})?)?$/);
  if (m) {
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0));
  }

  // YYYY-MM-DD / YYYY.MM.DD / YYYY/MM/DD with optional time and timezone.
  m = text.match(
    /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?$/,
  );
  if (m) {
    const ms = m[7] ? Number(m[7].padEnd(3, '0').slice(0, 3)) : 0;
    let time = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0), ms);
    if (m[8] && m[8] !== 'Z') {
      const sign = m[8][0] === '-' ? 1 : -1;
      const clean = m[8].replace(':', '');
      const offsetMin = Number(clean.slice(1, 3)) * 60 + Number(clean.slice(3, 5));
      time += sign * offsetMin * 60000;
    }
    return time;
  }

  // DD.MM.YYYY HH:mm:ss(.SSS) (Dukascopy / many brokers)
  m = text.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?)?$/);
  if (m) {
    const ms = m[7] ? Number(m[7].padEnd(3, '0').slice(0, 3)) : 0;
    return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0), ms);
  }

  // TradingView / ISO strings with explicit timezone or fallback.
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function toNumber(value) {
  const clean = String(value ?? '').trim().replace(/,/g, '');
  if (!clean) return NaN;
  return Number(clean);
}

function createRowStore() {
  const chunks = [];
  let current = new Float64Array(CHUNK_VALUES);
  let cursor = 0;
  let count = 0;
  return {
    push(ts, open, high, low, close, volume) {
      if (cursor + 6 > CHUNK_VALUES) {
        chunks.push(current.subarray(0, cursor));
        current = new Float64Array(CHUNK_VALUES);
        cursor = 0;
      }
      current[cursor] = ts;
      current[cursor + 1] = open;
      current[cursor + 2] = high;
      current[cursor + 3] = low;
      current[cursor + 4] = close;
      current[cursor + 5] = volume;
      cursor += 6;
      count += 1;
    },
    finish() {
      chunks.push(current.subarray(0, cursor));
      const values = new Float64Array(count * 6);
      let offset = 0;
      chunks.forEach((chunk) => {
        values.set(chunk, offset);
        offset += chunk.length;
      });
      return { values, count };
    },
  };
}

function reverseRows(values, count) {
  const out = new Float64Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    const src = (count - 1 - i) * 6;
    const dst = i * 6;
    for (let k = 0; k < 6; k += 1) out[dst + k] = values[src + k];
  }
  return out;
}

function sortRows(values, count) {
  const order = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) order[i] = i;
  order.sort((a, b) => values[a * 6] - values[b * 6]);
  const out = new Float64Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    const src = order[i] * 6;
    const dst = i * 6;
    for (let k = 0; k < 6; k += 1) out[dst + k] = values[src + k];
  }
  return out;
}

function dedupeRows(values, count) {
  if (!count) return { values: new Float64Array(0), count: 0 };
  const out = new Float64Array(count * 6);
  let outCount = 0;
  for (let i = 0; i < count; i += 1) {
    const src = i * 6;
    const ts = values[src];
    if (outCount > 0 && out[ (outCount - 1) * 6 ] === ts) {
      const dst = (outCount - 1) * 6;
      for (let k = 1; k < 6; k += 1) out[dst + k] = values[src + k];
    } else {
      const dst = outCount * 6;
      for (let k = 0; k < 6; k += 1) out[dst + k] = values[src + k];
      outCount += 1;
    }
  }
  return outCount === count ? { values: out, count } : { values: out.slice(0, outCount * 6), count: outCount };
}

function detectBaseMs(values, count) {
  if (count < 2) return 60000;
  const maxSamples = 4000;
  const stride = Math.max(1, Math.floor((count - 1) / maxSamples));
  const deltas = [];
  for (let i = stride; i < count; i += stride) {
    const delta = values[i * 6] - values[(i - stride) * 6];
    if (Number.isFinite(delta) && delta > 0) deltas.push(delta / stride);
  }
  if (!deltas.length) return 60000;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  // Snap tiny floating noise to whole milliseconds.
  return Math.max(1, Math.round(median));
}

function parseCleanDataset(rows) {
  const sorted = dedupeRows(rows.values, rows.count);
  if (!sorted.count) throw new Error('The CSV has no valid OHLC rows.');
  const values = sorted.values;
  const count = sorted.count;
  const baseMs = detectBaseMs(values, count);
  return {
    values,
    count,
    baseMs,
    startMs: values[0],
    endMs: values[(count - 1) * 6],
  };
}

/**
 * Parse an OHLC CSV file into a compact dataset.
 * Supports comma, semicolon, tab and pipe delimiters, with or without a header.
 */
export function parseCsvText(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const lines = source.split(/\r\n|\n|\r/);
  let headerLineIndex = -1;
  let delimiter = ',';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    delimiter = detectDelimiter(line);
    headerLineIndex = i;
    break;
  }
  if (headerLineIndex < 0) throw new Error('The CSV file is empty.');

  const firstCells = splitCsvLine(lines[headerLineIndex], delimiter);
  const header = detectHeader(firstCells);
  let dataStart = headerLineIndex;
  let columnIndex;
  if (header) {
    dataStart = headerLineIndex + 1;
    columnIndex = header;
  } else {
    columnIndex = { datetime: 0, date: -1, time: -1, open: 1, high: 2, low: 3, close: 4, volume: 5 };
  }

  const store = createRowStore();
  let previousTs = 0;
  let ascending = true;
  let descending = true;

  for (let i = dataStart; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cells = splitCsvLine(line, delimiter);
    let ts = NaN;
    if (columnIndex.datetime >= 0) {
      ts = parseTimestampMs(cells[columnIndex.datetime]);
    } else if (columnIndex.date >= 0) {
      const datePart = cells[columnIndex.date] || '';
      const timePart = columnIndex.time >= 0 ? cells[columnIndex.time] || '' : '';
      ts = parseTimestampMs(timePart ? `${datePart} ${timePart}` : datePart);
    }
    const open = toNumber(cells[columnIndex.open]);
    const high = toNumber(cells[columnIndex.high]);
    const low = toNumber(cells[columnIndex.low]);
    const close = toNumber(cells[columnIndex.close]);
    const volume = columnIndex.volume >= 0 ? toNumber(cells[columnIndex.volume]) : 0;
    if (![ts, open, high, low, close].every(Number.isFinite)) continue;

    const safeHigh = Math.max(high, open, close);
    const safeLow = Math.min(low, open, close);
    const safeVolume = Number.isFinite(volume) && volume >= 0 ? volume : 0;
    if (previousTs) {
      if (ts < previousTs) ascending = false;
      if (ts > previousTs) descending = false;
      if (ts !== previousTs) previousTs = ts;
    } else {
      previousTs = ts;
    }
    store.push(ts, open, safeHigh, safeLow, close, safeVolume);
  }

  const built = store.finish();
  if (!built.count) {
    throw new Error('No valid OHLC rows were found. Check the column headers: date/time, open, high, low, close, volume.');
  }

  let rows = built;
  if (!ascending && descending) {
    rows = { values: reverseRows(built.values, built.count), count: built.count };
  } else if (!ascending && !descending) {
    rows = { values: sortRows(built.values, built.count), count: built.count };
  }
  return parseCleanDataset(rows);
}

/* ------------------------------------------------------------------ */
/* Resampling                                                          */
/* ------------------------------------------------------------------ */

export function bucketStartMs(ms, timeframe) {
  if (timeframe.id === '1W') {
    const dayStart = Math.floor(ms / 86400000) * 86400000;
    const day = new Date(dayStart).getUTCDay();
    const daysFromMonday = (day + 6) % 7;
    return dayStart - daysFromMonday * 86400000;
  }
  const size = Math.max(1000, Number(timeframe.ms) || 60000);
  return Math.floor(ms / size) * size;
}

/** Aggregate a flat base dataset into candles for one timeframe. */
export function resampleFlat(values, count, baseMs, timeframe) {
  const targetMs = Number(timeframe.ms) || 60000;
  if (targetMs <= baseMs && timeframe.id !== '1W') {
    const out = new Array(count);
    for (let i = 0; i < count; i += 1) {
      const src = i * 6;
      out[i] = {
        time: Math.floor(values[src] / 1000),
        open: values[src + 1],
        high: values[src + 2],
        low: values[src + 3],
        close: values[src + 4],
        volume: values[src + 5],
      };
    }
    return out;
  }

  const out = [];
  let bucket = null;
  let open = 0;
  let high = 0;
  let low = 0;
  let close = 0;
  let volume = 0;

  const flush = () => {
    if (bucket == null) return;
    out.push({
      time: Math.floor(bucket / 1000),
      open,
      high,
      low,
      close,
      volume,
    });
  };

  for (let i = 0; i < count; i += 1) {
    const src = i * 6;
    const ts = values[src];
    const b = bucketStartMs(ts, timeframe);
    if (bucket == null || b !== bucket) {
      flush();
      bucket = b;
      open = values[src + 1];
      high = values[src + 2];
      low = values[src + 3];
      close = values[src + 4];
      volume = values[src + 5];
    } else {
      high = Math.max(high, values[src + 2]);
      low = Math.min(low, values[src + 3]);
      close = values[src + 4];
      volume += values[src + 5];
    }
  }
  flush();
  return out;
}

/**
 * Load a symbol's CSV dataset, resample it to the active timeframe and return
 * app candles. Returns null when no CSV is stored for the symbol.
 */
export async function loadCsvCandles(symbol, timeframe) {
  const key = String(symbol);
  const meta = await getCsvMeta(key);
  if (!meta) return null;

  const cacheKey = `${key}|${meta.importedAt}|${timeframe.id}`;
  const cached = resampleCache.get(cacheKey);
  if (cached) return { meta, candles: cached };

  const db = await openDb();
  const tx = db.transaction(STORE_DATA, 'readonly');
  const record = await requestResult(tx.objectStore(STORE_DATA).get(key));
  if (!record || !record.values) return null;

  const candles = resampleFlat(record.values, record.count, record.baseMs, timeframe);
  resampleCache.set(cacheKey, candles);
  // Keep the in-memory resample cache bounded.
  if (resampleCache.size > 24) {
    const firstKey = resampleCache.keys().next().value;
    resampleCache.delete(firstKey);
  }
  return { meta, candles };
}

export function formatBaseInterval(ms) {
  const value = Number(ms) || 0;
  if (value > 0 && value % 86400000 === 0) return `${value / 86400000}D`;
  if (value > 0 && value % 3600000 === 0) return `${value / 3600000}h`;
  if (value > 0 && value % 60000 === 0) return `${value / 60000}m`;
  if (value > 0 && value % 1000 === 0) return `${value / 1000}s`;
  return `${value}ms`;
}
