const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatters = new Map();

function numberFormat(min, max) {
  const key = `${min}-${max}`;
  if (!numberFormatters.has(key)) {
    numberFormatters.set(
      key,
      new Intl.NumberFormat('en-US', {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      }),
    );
  }
  return numberFormatters.get(key);
}

function cleanZero(value) {
  return Object.is(value, -0) ? 0 : value;
}

export function fmtUsd(value) {
  const n = Number(value) || 0;
  return usd.format(cleanZero(n));
}

export function fmtSignedUsd(value) {
  const n = Number(value) || 0;
  const formatted = usd.format(Math.abs(cleanZero(n)));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `-${formatted}`;
  return formatted;
}

export function fmtNumber(value, digits = 2) {
  const n = Number(value) || 0;
  return numberFormat(digits, digits).format(cleanZero(n));
}

export function fmtCompact(value) {
  const n = Number(value) || 0;
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

export function fmtSignedNumber(value, digits = 2) {
  const n = Number(value) || 0;
  if (n > 0) return `+${fmtNumber(n, digits)}`;
  if (n < 0) return `-${fmtNumber(Math.abs(n), digits)}`;
  return fmtNumber(0, digits);
}

export function fmtPct(value, { sign = true, digits = 2 } = {}) {
  const n = Number(value) || 0;
  const abs = fmtNumber(Math.abs(n), digits);
  if (n > 0) return sign ? `+${abs}%` : `${abs}%`;
  if (n < 0) return `-${abs}%`;
  return `${abs}%`;
}

export function fmtPips(value) {
  const n = Number(value) || 0;
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const rounded = Math.round(abs);
  const text = Math.abs(abs - rounded) < 0.05 || abs >= 100 ? fmtNumber(rounded, 0) : fmtNumber(abs, 1);
  return n < 0 ? `-${text}` : text;
}

export function fmtPrice(value, symbolMeta) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const digits = symbolMeta?.digits ?? 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

export function roundPrice(value, symbolMeta) {
  const tick = symbolMeta?.tickSize || 0.00001;
  const digits = symbolMeta?.digits ?? 5;
  const factor = 10 ** digits;
  return Math.round(Math.round(value / tick) * tick * factor) / factor;
}

const dateShort = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dayMonth = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' });
const timeOnly = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const monthShort = new Intl.DateTimeFormat('en-US', { month: 'short' });

export function fmtDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return dateShort.format(date);
}

export function fmtDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return dateTime.format(date).replace(',', ' ·');
}

export function fmtDayMonth(value) {
  if (!value) return '—';
  return dayMonth.format(new Date(value));
}

export function fmtTime(value) {
  if (!value) return '—';
  return timeOnly.format(new Date(value));
}

export function fmtMonthYear(value) {
  return monthYear.format(new Date(value));
}

export function fmtMonthShort(value) {
  return monthShort.format(new Date(value));
}

export function toDateInput(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Candle timestamps are UTC Unix seconds. Daily candles show their UTC date
 * (the trading day); intraday candles show local date + time.
 */
export function fmtCandleTime(seconds, timeframe) {
  const ms = Number(seconds) * 1000;
  if (!Number.isFinite(ms)) return '—';
  if (timeframe === '1D') {
    const date = new Date(ms);
    const day = String(date.getUTCDate()).padStart(2, '0');
    const month = monthShort.format(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)));
    return `${day} ${month} ${date.getUTCFullYear()}`;
  }
  return fmtDateTime(ms);
}

export function toDateInputFromCandle(seconds, timeframe) {
  const ms = Number(seconds) * 1000;
  if (!Number.isFinite(ms)) return '';
  if (timeframe === '1D') {
    const date = new Date(ms);
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return toDateInput(ms);
}

/** Compact axis labels for chart time scale. */
export function formatAxisTime(timestamp, timeframe) {
  const date = new Date(timestamp);
  const day = String(date.getDate()).padStart(2, '0');
  const month = monthShort.format(date);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  if (timeframe === '1D') {
    return `${day} ${month} '${String(date.getFullYear()).slice(2)}`;
  }
  return `${day} ${month} ${hours}:${minutes}`;
}
