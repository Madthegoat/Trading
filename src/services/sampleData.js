import { DEFAULT_TWELVE_DATA_API_KEY, getSymbolMeta } from './dataService.js';
import { roundPrice, fmtMonthShort } from '../utils/format.js';

export function makeId(prefix) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export const DEFAULT_SETTINGS = {
  defaultBalance: 10000,
  defaultRiskPct: 1,
  preferredPairs: ['EURUSD', 'XAUUSD', 'BTCUSD'],
  twelveDataApiKey: DEFAULT_TWELVE_DATA_API_KEY,
  displayName: '',
};

export function normalizeSettings(input = {}) {
  const balance = Number(input.defaultBalance);
  const risk = Number(input.defaultRiskPct);
  return {
    ...DEFAULT_SETTINGS,
    ...input,
    defaultBalance: Number.isFinite(balance) && balance > 0 ? balance : DEFAULT_SETTINGS.defaultBalance,
    defaultRiskPct: Number.isFinite(risk) && risk > 0 && risk <= 100 ? risk : DEFAULT_SETTINGS.defaultRiskPct,
    preferredPairs: Array.isArray(input.preferredPairs)
      ? input.preferredPairs.filter((pair) => pair && getSymbolMeta(pair)?.symbol === pair)
      : [...DEFAULT_SETTINGS.preferredPairs],
    // An explicitly cleared key stays empty so the UI can show "No API Key Set".
    twelveDataApiKey:
      typeof input.twelveDataApiKey === 'string'
        ? input.twelveDataApiKey.trim()
        : DEFAULT_SETTINGS.twelveDataApiKey,
    displayName: typeof input.displayName === 'string' ? input.displayName.trim().slice(0, 60) : '',
  };
}

const SESSION_NAMES = [
  { until: 7, name: 'Asia Session' },
  { until: 12, name: 'London Session' },
  { until: 16, name: 'London / NY' },
  { until: 21, name: 'New York Session' },
  { until: 24, name: 'Late New York' },
];

export function makeSessionTag(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const hour = d.getHours();
  const slot = SESSION_NAMES.find((item) => hour < item.until) || SESSION_NAMES[SESSION_NAMES.length - 1];
  return `${slot.name} · ${d.getDate()} ${fmtMonthShort(d)}`;
}

export function createNewSession({
  settings,
  symbol = 'EURUSD',
  timeframe = '15m',
  cursorTime = null,
  tagDate = new Date(),
}) {
  const now = new Date().toISOString();
  const safe = normalizeSettings(settings);
  return {
    id: makeId('session'),
    tag: makeSessionTag(tagDate),
    symbol,
    timeframe,
    startingBalance: safe.defaultBalance,
    riskPct: safe.defaultRiskPct,
    cursorTime,
    notes: '',
    status: 'active',
    position: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultUserData(settings) {
  return {
    settings: normalizeSettings(settings),
    sessions: [],
    trades: [],
    activeSessionId: null,
  };
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE_PLANS = [
  { daysAgo: 103, symbol: 'EURUSD', timeframe: '1D', riskPct: 1, outcomes: ['win', 'loss', 'win', 'win', 'loss'] },
  { daysAgo: 86, symbol: 'XAUUSD', timeframe: '4H', riskPct: 1, outcomes: ['win', 'win', 'loss', 'win', 'loss'] },
  { daysAgo: 67, symbol: 'BTCUSD', timeframe: '4H', riskPct: 0.75, outcomes: ['loss', 'loss', 'win', 'loss', 'win'] },
  { daysAgo: 52, symbol: 'GBPUSD', timeframe: '1H', riskPct: 1, outcomes: ['win', 'manual+', 'win', 'win', 'loss'] },
  { daysAgo: 37, symbol: 'SOLUSDT.P', timeframe: '1H', riskPct: 1, outcomes: ['manual-', 'loss', 'loss', 'win', 'loss'] },
  { daysAgo: 22, symbol: 'USDJPY', timeframe: '1H', riskPct: 0.75, outcomes: ['win', 'win', 'loss', 'loss', 'manual+'] },
  { daysAgo: 9, symbol: 'EURAUD', timeframe: '4H', riskPct: 1, outcomes: ['loss', 'win', 'loss', 'loss', 'win'] },
  { daysAgo: 4, symbol: 'XRPUSD', timeframe: '1H', riskPct: 1, outcomes: ['win', 'manual-', 'win', 'win', 'win'] },
];

/**
 * Realistic sample book for the demo account and for new accounts that
 * opt into sample history. Dates are relative to "today" so the analytics
 * calendar always has recent activity.
 */
export function createSeededUserData(settingsInput) {
  const settings = normalizeSettings(settingsInput);
  const rand = seededRandom(20261219);
  const now = new Date();
  const trades = [];
  const sessions = [];

  SAMPLE_PLANS.forEach((plan, planIndex) => {
    const meta = getSymbolMeta(plan.symbol);
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() - plan.daysAgo, 0, 0, 0, 0);
    while (base.getDay() === 0 || base.getDay() === 6) base.setDate(base.getDate() - 1);

    let clock = new Date(base);
    clock.setHours(7 + Math.floor(rand() * 2), 15 + Math.floor(rand() * 40), 0, 0);
    let balance = settings.defaultBalance;
    const sessionId = `sample_session_${planIndex + 1}`;
    const sessionTrades = [];

    plan.outcomes.forEach((token, tradeIndex) => {
      const isLong = rand() > 0.5;
      const direction = isLong ? 'long' : 'short';
      const dir = isLong ? 1 : -1;
      const entryPrice = roundPrice(meta.basePrice * (1 + (rand() - 0.5) * 0.07), meta);
      const [minSl, maxSl] = meta.sampleSlPips;
      const slPips = Math.round(minSl + rand() * (maxSl - minSl));
      const rr = Math.round((1.45 + rand() * 0.95) * 10) / 10;
      const tpPips = slPips * rr;
      const stopLoss = roundPrice(entryPrice - dir * slPips * meta.pipSize, meta);
      const takeProfit = roundPrice(entryPrice + dir * tpPips * meta.pipSize, meta);
      const riskAmountTarget = (balance * plan.riskPct) / 100;
      const lotStep = 10 ** -meta.lotDecimals;
      let lots = Math.round(riskAmountTarget / (slPips * meta.pipValuePerLot) / lotStep) * lotStep;
      if (lots < lotStep) lots = lotStep;
      lots = Number(lots.toFixed(meta.lotDecimals));
      const riskAmount = slPips * meta.pipValuePerLot * lots;

      let rMultiple;
      let exitReason;
      let outcome;
      if (token === 'win') {
        rMultiple = rr;
        exitReason = 'take_profit';
        outcome = 'win';
      } else if (token === 'loss') {
        rMultiple = -1;
        exitReason = 'stop_loss';
        outcome = 'loss';
      } else if (token === 'manual+') {
        rMultiple = Math.round((0.55 + rand() * 0.65) * 100) / 100;
        exitReason = 'manual';
        outcome = 'win';
      } else {
        rMultiple = -Math.round((0.3 + rand() * 0.3) * 100) / 100;
        exitReason = 'manual';
        outcome = 'loss';
      }

      const pnl = Math.round(rMultiple * riskAmount * 100) / 100;
      const exitPrice = roundPrice(entryPrice + dir * slPips * meta.pipSize * rMultiple, meta);

      const entryTime = new Date(clock);
      const duration = 25 + Math.floor(rand() * 70);
      const exitTime = new Date(entryTime.getTime() + duration * 60000);
      clock = new Date(exitTime.getTime() + (15 + Math.floor(rand() * 30)) * 60000);

      const trade = {
        id: `sample_trade_${planIndex + 1}_${tradeIndex + 1}`,
        sessionId,
        sessionTag: '',
        symbol: plan.symbol,
        timeframe: plan.timeframe,
        direction,
        entryPrice,
        exitPrice,
        stopLoss,
        takeProfit,
        slPips,
        tpPips,
        rr,
        lots,
        units: lots * meta.contractSize,
        riskPct: plan.riskPct,
        riskAmount,
        pipsMoved: slPips * rMultiple,
        pnl,
        pnlPct: balance > 0 ? (pnl / balance) * 100 : 0,
        rMultiple,
        outcome,
        exitReason,
        entryTime: entryTime.toISOString(),
        exitTime: exitTime.toISOString(),
        createdAt: exitTime.toISOString(),
        snapshot: null,
      };

      balance += pnl;
      sessionTrades.push(trade);
    });

    const tag = makeSessionTag(new Date(sessionTrades[0].entryTime));
    sessionTrades.forEach((trade) => {
      trade.sessionTag = tag;
      trades.push(trade);
    });

    sessions.push({
      id: sessionId,
      tag,
      symbol: plan.symbol,
      timeframe: plan.timeframe,
      startingBalance: settings.defaultBalance,
      riskPct: plan.riskPct,
      cursorTime: sessionTrades[sessionTrades.length - 1].exitTime,
      notes:
        planIndex === 2
          ? 'Chop on the 4H. Waited for the trend to extend instead of taking the first pullback.'
          : planIndex === 5
            ? 'Clean trend day. Held the runner to target and sized down on the second entry.'
            : '',
      status: 'completed',
      position: null,
      createdAt: new Date(base).toISOString(),
      updatedAt: sessionTrades[sessionTrades.length - 1].exitTime,
    });
  });

  const active = createNewSession({
    settings,
    symbol: settings.preferredPairs[0] || 'EURUSD',
    timeframe: '15m',
    cursorTime: null,
  });

  return {
    settings,
    sessions: [...sessions, active],
    trades,
    activeSessionId: active.id,
  };
}

/** Make sure a data record always has a usable active session. */
export function ensureActiveSession(data) {
  const draft = {
    ...data,
    settings: normalizeSettings(data?.settings),
    sessions: Array.isArray(data?.sessions) ? [...data.sessions] : [],
    trades: Array.isArray(data?.trades) ? [...data.trades] : [],
  };

  const active = draft.sessions.find((session) => session.status === 'active');
  if (active) {
    draft.activeSessionId = active.id;
    return draft;
  }

  const fresh = createNewSession({
    settings: draft.settings,
    symbol: draft.settings.preferredPairs[0] || 'EURUSD',
    timeframe: '15m',
  });
  draft.sessions.push(fresh);
  draft.activeSessionId = fresh.id;
  return draft;
}
