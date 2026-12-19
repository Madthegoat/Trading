/**
 * Matt Backtest — Supabase user data layer
 * ---------------------------------------------------------------
 * All user-owned data lives in Supabase Postgres:
 *   user_settings      (one row per user)
 *   backtest_sessions  (replay sessions)
 *   backtest_trades    (closed trades)
 *
 * Every query is scoped to the signed-in user_id and protected by Row
 * Level Security (see supabase/schema.sql). localStorage is used only by
 * dataService.js for public candle caching — never for user data.
 *
 * Writes are queued and diffed: a full app snapshot goes in, and only
 * changed sessions/trades/settings are sent to Supabase. This keeps
 * replay cursor ticks cheap while closing a trade or deleting a session
 * can be flushed immediately.
 */
import { supabase } from './supabaseClient.js';
import {
  DEFAULT_SETTINGS,
  createNewSession,
  ensureActiveSession,
  normalizeSettings,
} from './sampleData.js';

const SYNC_DEBOUNCE_MS = 500;
const TABLE_LABELS = {
  user_settings: 'user_settings',
  backtest_sessions: 'backtest_sessions',
  backtest_trades: 'backtest_trades',
};

function numberOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function friendlyDbError(error, table = 'your workspace') {
  const message = String(error?.message || '');
  const code = String(error?.code || '');
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /could not find the table|relation .* does not exist|schema cache/i.test(message)
  ) {
    return new Error(
      `Supabase table "${TABLE_LABELS[table] || table}" is not ready. Run the SQL setup script in supabase/schema.sql inside your Supabase SQL Editor, then try again.`,
    );
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return new Error(
      'Supabase blocked this request by Row Level Security. Check that the SQL setup script was run for this project and that you are logged in.',
    );
  }
  if (/failed to fetch|networkerror|network request failed/i.test(message)) {
    return new Error('Could not reach Supabase. Check your internet connection and try again.');
  }
  if (code === '23505') {
    return new Error('That record already exists. Refresh the page and try again.');
  }
  return new Error(message || `Supabase could not access ${table}. Try again.`);
}

function throwIfError(error, table) {
  if (error) throw friendlyDbError(error, table);
}

/* ---------------------------------------------------------------- mapping */

function rowToSettings(row) {
  return normalizeSettings({
    defaultBalance: numberOr(row.default_balance, DEFAULT_SETTINGS.defaultBalance),
    defaultRiskPct: numberOr(row.default_risk_percent, DEFAULT_SETTINGS.defaultRiskPct),
    preferredPairs: row.preferred_pairs,
    twelveDataApiKey:
      row.twelve_data_api_key === null || row.twelve_data_api_key === undefined
        ? undefined
        : row.twelve_data_api_key,
    displayName: row.display_name || '',
  });
}

function settingsToRow(userId, settings, displayName) {
  return {
    user_id: userId,
    display_name: String(displayName || settings.displayName || '').trim().slice(0, 60),
    default_balance: numberOr(settings.defaultBalance, DEFAULT_SETTINGS.defaultBalance),
    default_risk_percent: numberOr(settings.defaultRiskPct, DEFAULT_SETTINGS.defaultRiskPct),
    preferred_pairs: Array.isArray(settings.preferredPairs) ? settings.preferredPairs : [],
    twelve_data_api_key: String(settings.twelveDataApiKey ?? ''),
  };
}

function rowToSession(row) {
  return {
    id: row.id,
    tag: row.name || 'Untitled session',
    symbol: row.symbol || 'EURUSD',
    timeframe: row.timeframe || '15m',
    startingBalance: numberOr(row.starting_balance, DEFAULT_SETTINGS.defaultBalance),
    riskPct: numberOr(row.risk_percent, DEFAULT_SETTINGS.defaultRiskPct),
    cursorTime: row.cursor_time || null,
    notes: row.notes || '',
    status: row.status === 'active' ? 'active' : 'completed',
    position: row.position || null,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

function sessionToRow(userId, session, currentBalance) {
  const now = new Date().toISOString();
  return {
    id: session.id,
    user_id: userId,
    name: session.tag || 'Untitled session',
    symbol: session.symbol || 'EURUSD',
    timeframe: session.timeframe || '15m',
    starting_balance: numberOr(session.startingBalance, DEFAULT_SETTINGS.defaultBalance),
    current_balance: numberOr(currentBalance, numberOr(session.startingBalance, DEFAULT_SETTINGS.defaultBalance)),
    risk_percent: numberOr(session.riskPct, DEFAULT_SETTINGS.defaultRiskPct),
    notes: session.notes || '',
    cursor_time: session.cursorTime || null,
    status: session.status === 'active' ? 'active' : 'completed',
    position: session.position || null,
    created_at: session.createdAt || now,
    updated_at: session.updatedAt || now,
  };
}

function rowToTrade(row) {
  const pnl = numberOr(row.pnl_dollar, 0);
  const outcome =
    row.outcome || (pnl > 0.005 ? 'win' : pnl < -0.005 ? 'loss' : 'breakeven');
  const tradedAt = row.traded_at || row.exit_time || row.created_at || new Date().toISOString();
  return {
    id: row.id,
    sessionId: row.session_id,
    sessionTag: row.session_tag || '',
    symbol: row.symbol,
    timeframe: row.timeframe || '15m',
    direction: row.direction === 'short' ? 'short' : 'long',
    entryPrice: numberOr(row.entry_price, 0),
    exitPrice: numberOr(row.exit_price, 0),
    stopLoss: numberOrNull(row.stop_loss),
    takeProfit: numberOrNull(row.take_profit),
    slPips: numberOr(row.sl_pips, 0),
    tpPips: numberOr(row.tp_pips, 0),
    rr: numberOr(row.rr_ratio, 0),
    lots: numberOr(row.lots, 0),
    units: numberOr(row.units, 0),
    riskPct: numberOr(row.risk_percent, 0),
    riskAmount: numberOr(row.risk_amount, 0),
    pipsMoved: numberOr(row.pips_moved, 0),
    pnl,
    pnlPct: numberOr(row.pnl_percent, 0),
    rMultiple: numberOr(row.r_multiple, 0),
    outcome,
    exitReason: row.exit_reason || 'manual',
    entryTime: row.entry_time || tradedAt,
    exitTime: row.exit_time || tradedAt,
    createdAt: row.created_at || tradedAt,
    snapshot: row.snapshot || null,
  };
}

function tradeToRow(userId, trade) {
  const now = new Date().toISOString();
  return {
    id: trade.id,
    user_id: userId,
    session_id: trade.sessionId,
    symbol: trade.symbol,
    direction: trade.direction === 'short' ? 'short' : 'long',
    entry_price: numberOr(trade.entryPrice, 0),
    exit_price: numberOr(trade.exitPrice, 0),
    sl_pips: numberOr(trade.slPips, 0),
    tp_pips: numberOr(trade.tpPips, 0),
    rr_ratio: numberOr(trade.rr, 0),
    pnl_dollar: numberOr(trade.pnl, 0),
    pnl_percent: numberOr(trade.pnlPct, 0),
    status: 'closed',
    notes: trade.notes || '',
    traded_at: trade.exitTime || trade.createdAt || now,
    timeframe: trade.timeframe || '15m',
    session_tag: trade.sessionTag || '',
    stop_loss: numberOrNull(trade.stopLoss),
    take_profit: numberOrNull(trade.takeProfit),
    lots: numberOrNull(trade.lots),
    units: numberOrNull(trade.units),
    risk_percent: numberOrNull(trade.riskPct),
    risk_amount: numberOrNull(trade.riskAmount),
    pips_moved: numberOrNull(trade.pipsMoved),
    r_multiple: numberOrNull(trade.rMultiple),
    outcome: trade.outcome || null,
    exit_reason: trade.exitReason || null,
    entry_time: trade.entryTime || null,
    exit_time: trade.exitTime || null,
    snapshot: trade.snapshot || null,
    created_at: trade.createdAt || now,
  };
}

/* -------------------------------------------------------------- sync state */

const sync = {
  userId: null,
  sessionStamps: new Map(),
  tradeStamps: new Map(),
  settingsStamp: '',
  pending: null,
  timer: null,
  running: null,
  errorHandler: null,
  lastError: null,
  displayName: '',
};

function resetSyncState(userId = null) {
  if (sync.timer) {
    window.clearTimeout(sync.timer);
    sync.timer = null;
  }
  sync.userId = userId;
  sync.pending = null;
  sync.sessionStamps = new Map();
  sync.tradeStamps = new Map();
  sync.settingsStamp = '';
  sync.lastError = null;
}

/** App-level hook for surfacing cloud sync failures as a toast. */
export function setSyncErrorHandler(handler) {
  sync.errorHandler = handler || null;
}

export function resetUserSync() {
  resetSyncState(null);
}

function notifySyncError(error) {
  if (!error) {
    sync.lastError = null;
    return;
  }
  const message = friendlyDbError(error, 'cloud sync').message;
  if (sync.lastError === message) return;
  sync.lastError = message;
  sync.errorHandler?.(new Error(message));
}

async function writeSnapshot(userId, data) {
  const settings = normalizeSettings(data.settings);
  const trades = data.trades || [];
  const sessions = data.sessions || [];

  // Settings (small single row, only when changed).
  const settingsRow = settingsToRow(userId, settings, sync.displayName);
  const settingsJson = JSON.stringify(settings);
  if (settingsJson !== sync.settingsStamp) {
    const { error } = await supabase
      .from('user_settings')
      .upsert({ ...settingsRow, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    throwIfError(error, 'user_settings');
    sync.settingsStamp = settingsJson;
  }

  // Session balances are derived from starting balance + closed trade P&L.
  const pnlBySession = new Map();
  trades.forEach((trade) => {
    pnlBySession.set(trade.sessionId, (pnlBySession.get(trade.sessionId) || 0) + numberOr(trade.pnl, 0));
  });

  // Upsert changed sessions first (trades reference session_id).
  const sessionIds = new Set(sessions.map((session) => session.id));
  const sessionsToUpsert = [];
  const newSessionStamps = new Map();
  sessions.forEach((session) => {
    const stamp = JSON.stringify(session);
    if (sync.sessionStamps.get(session.id) !== stamp) {
      const currentBalance = numberOr(session.startingBalance, 0) + (pnlBySession.get(session.id) || 0);
      sessionsToUpsert.push(sessionToRow(userId, session, currentBalance));
    }
    newSessionStamps.set(session.id, stamp);
  });

  if (sessionsToUpsert.length > 0) {
    const { error } = await supabase.from('backtest_sessions').upsert(sessionsToUpsert, { onConflict: 'id' });
    throwIfError(error, 'backtest_sessions');
    sessionsToUpsert.forEach((row) => {
      sync.sessionStamps.set(row.id, newSessionStamps.get(row.id));
    });
  }

  // Delete sessions removed on this device (trades cascade).
  const removedSessionIds = [...sync.sessionStamps.keys()].filter((id) => !sessionIds.has(id));
  if (removedSessionIds.length > 0) {
    const { error } = await supabase
      .from('backtest_sessions')
      .delete()
      .eq('user_id', userId)
      .in('id', removedSessionIds);
    throwIfError(error, 'backtest_sessions');
    removedSessionIds.forEach((id) => sync.sessionStamps.delete(id));
  }

  // Upsert changed trades, but only for sessions that exist in this snapshot.
  const tradeIds = new Set(trades.map((trade) => trade.id));
  const tradesToUpsert = [];
  const newTradeStamps = new Map();
  trades.forEach((trade) => {
    if (!sessionIds.has(trade.sessionId)) return;
    const stamp = JSON.stringify(trade);
    if (sync.tradeStamps.get(trade.id) !== stamp) tradesToUpsert.push(tradeToRow(userId, trade));
    newTradeStamps.set(trade.id, stamp);
  });

  if (tradesToUpsert.length > 0) {
    const { error } = await supabase.from('backtest_trades').upsert(tradesToUpsert, { onConflict: 'id' });
    throwIfError(error, 'backtest_trades');
    tradesToUpsert.forEach((row) => {
      sync.tradeStamps.set(row.id, newTradeStamps.get(row.id));
    });
  }

  // Delete trades removed on this device.
  const removedTradeIds = [...sync.tradeStamps.keys()].filter((id) => !tradeIds.has(id));
  if (removedTradeIds.length > 0) {
    const { error } = await supabase
      .from('backtest_trades')
      .delete()
      .eq('user_id', userId)
      .in('id', removedTradeIds);
    throwIfError(error, 'backtest_trades');
    removedTradeIds.forEach((id) => sync.tradeStamps.delete(id));
  }
}

async function runPendingSync() {
  if (sync.running) return sync.running;
  sync.running = (async () => {
    while (sync.pending) {
      const { userId, data } = sync.pending;
      sync.pending = null;
      try {
        await writeSnapshot(userId, data);
        notifySyncError(null);
      } catch (error) {
        notifySyncError(error);
        // If a newer snapshot arrived during the failed write, try that next.
        if (!sync.pending) break;
      }
    }
  })().finally(() => {
    sync.running = null;
  });
  return sync.running;
}

/** Queue a debounced cloud sync of the user's latest data snapshot. */
export function queueUserSync(userId, data) {
  if (!userId || !data) return;
  if (sync.userId !== userId) resetSyncState(userId);
  sync.pending = { userId, data };
  if (sync.timer) window.clearTimeout(sync.timer);
  sync.timer = window.setTimeout(() => {
    sync.timer = null;
    void runPendingSync();
  }, SYNC_DEBOUNCE_MS);
}

/** Send any pending snapshot now (used after trade closes, deletes, settings save). */
export async function flushUserSync() {
  if (sync.timer) {
    window.clearTimeout(sync.timer);
    sync.timer = null;
  }
  await runPendingSync();
}

/** Backwards-compatible helper: queue a snapshot for the user. */
export async function saveUserData(userId, data) {
  if (!userId || !data) return;
  queueUserSync(userId, data);
}

/* ----------------------------------------------------------- read / bootstrap */

async function insertDefaultSettings(user) {
  const fallbackName = String(user?.name || user?.email?.split('@')[0] || 'Trader').trim();
  const draft = normalizeSettings({
    ...DEFAULT_SETTINGS,
    displayName: fallbackName,
  });
  const { data, error } = await supabase
    .from('user_settings')
    .insert(settingsToRow(user.id, draft, fallbackName))
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      const refetched = await supabase.from('user_settings').select('*').eq('user_id', user.id).maybeSingle();
      throwIfError(refetched.error, 'user_settings');
      return refetched.data;
    }
    throw friendlyDbError(error, 'user_settings');
  }
  return data;
}

async function insertStarterSession(user, settings) {
  const fresh = createNewSession({
    settings,
    symbol: settings.preferredPairs[0] || 'EURUSD',
    timeframe: '15m',
  });
  const row = sessionToRow(user.id, fresh, fresh.startingBalance);
  const { data, error } = await supabase.from('backtest_sessions').insert(row).select('*').single();
  throwIfError(error, 'backtest_sessions');
  return data ? rowToSession(data) : fresh;
}

/**
 * Load everything owned by the signed-in user from Supabase.
 * Creates default settings and a starter session on first login.
 *
 * @param {{id:string, email?:string, name?:string}} user
 */
export async function fetchUserData(user) {
  const userId = typeof user === 'string' ? user : user?.id;
  if (!userId) return null;
  const authUser = typeof user === 'string' ? { id: user, email: '', name: '' } : user;

  resetSyncState(userId);
  sync.displayName = String(authUser.name || '').trim();

  const [settingsRes, sessionsRes, tradesRes] = await Promise.all([
    supabase.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
    supabase
      .from('backtest_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('backtest_trades')
      .select('*')
      .eq('user_id', userId)
      .order('traded_at', { ascending: true }),
  ]);

  throwIfError(settingsRes.error, 'user_settings');
  throwIfError(sessionsRes.error, 'backtest_sessions');
  throwIfError(tradesRes.error, 'backtest_trades');

  let settingsRow = settingsRes.data;
  if (!settingsRow) settingsRow = await insertDefaultSettings(authUser);

  const settings = rowToSettings(settingsRow);
  sync.displayName = settings.displayName || authUser.name || '';

  let sessions = (sessionsRes.data || []).map(rowToSession);
  const trades = (tradesRes.data || []).map(rowToTrade);

  // A fresh account (or one with no sessions) always gets an active session.
  if (!sessions.some((session) => session.status === 'active')) {
    const starter = await insertStarterSession(authUser, settings);
    sessions = [...sessions, starter];
  }

  const active = sessions.find((session) => session.status === 'active');
  const data = ensureActiveSession({
    settings,
    sessions,
    trades,
    activeSessionId: active?.id || null,
  });

  // Seed the diff maps with what is now in Postgres.
  sync.settingsStamp = JSON.stringify(data.settings);
  data.sessions.forEach((session) => sync.sessionStamps.set(session.id, JSON.stringify(session)));
  data.trades.forEach((trade) => sync.tradeStamps.set(trade.id, JSON.stringify(trade)));

  return data;
}

/** Quick connectivity/permission check used by diagnostics if needed later. */
export async function pingWorkspace(userId) {
  const { error } = await supabase.from('user_settings').select('user_id').eq('user_id', userId).limit(1);
  if (error) throw friendlyDbError(error, 'user_settings');
  return true;
}
