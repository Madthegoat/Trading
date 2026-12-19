/**
 * Supabase backtest trade log.
 * Every row is tied to the signed-in user and protected by Row Level Security.
 */
import { supabase } from '../services/supabaseClient.js';
import { cleanDrawings } from './storage.js';

const sessionPromises = new Map();

function toIso(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toEpochSeconds(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return value < 1e12 ? value : Math.floor(value / 1000);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : Math.floor(date.getTime() / 1000);
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function friendlyDbError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /could not find the table|does not exist|schema cache/i.test(message)
  ) {
    return new Error(
      'Cloud storage is not ready. Run the SQL script in supabase/schema.sql in the Supabase SQL editor, then reload.',
    );
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return new Error('Supabase blocked this request. Check that you are logged in and that schema.sql was run.');
  }
  if (/failed to fetch|networkerror|network request failed/i.test(message)) {
    return new Error('Could not reach Supabase. Check your internet connection.');
  }
  return new Error(message || 'Supabase could not save the trade log.');
}

export function journalSessionId(userId) {
  return `journal_${userId}`;
}

/** Make sure the user has one journal session row for backtest trades. */
export function ensureJournalSession(user) {
  const userId = typeof user === 'string' ? user : user?.id;
  if (!userId) return Promise.reject(new Error('Not logged in.'));
  if (sessionPromises.has(userId)) return sessionPromises.get(userId);
  const promise = (async () => {
    const id = journalSessionId(userId);
    const existing = await supabase.from('backtest_sessions').select('id').eq('id', id).maybeSingle();
    if (existing.error) throw friendlyDbError(existing.error);
    if (!existing.data) {
      const inserted = await supabase.from('backtest_sessions').insert({
        id,
        user_id: userId,
        name: 'Backtest log',
        symbol: 'MULTI',
        timeframe: 'MULTI',
        starting_balance: 10000,
        current_balance: 10000,
        risk_percent: 1,
        notes: 'Backtest trade log',
        status: 'active',
      });
      if (inserted.error && inserted.error.code !== '23505') throw friendlyDbError(inserted.error);
    }
    return id;
  })();
  sessionPromises.set(userId, promise);
  promise.catch(() => sessionPromises.delete(userId));
  return promise;
}

function rowToTrade(row) {
  const pnl = Number(row.pnl_dollar) || 0;
  const outcome = row.outcome || (pnl > 0.005 ? 'win' : pnl < -0.005 ? 'loss' : 'breakeven');
  const exitIso = row.exit_time || row.traded_at || row.created_at || new Date().toISOString();
  return {
    id: row.id,
    kind: 'trade',
    sessionId: row.session_id,
    symbol: row.symbol || 'EUR/USD',
    timeframe: row.timeframe || '15m',
    mode: 'backtest',
    direction: row.direction === 'short' ? 'short' : 'long',
    entryPrice: Number(row.entry_price) || 0,
    exitPrice: Number(row.exit_price) || 0,
    stopLoss: numberOrNull(row.stop_loss),
    takeProfit: numberOrNull(row.take_profit),
    slPips: Number(row.sl_pips) || 0,
    tpPips: Number(row.tp_pips) || 0,
    rr: Number(row.rr_ratio) || 0,
    lots: Number(row.lots) || 0,
    units: Number(row.units) || 0,
    riskPct: Number(row.risk_percent) || 0,
    riskAmount: Number(row.risk_amount) || 0,
    pips: Number(row.pips_moved) || 0,
    pnl,
    pnlPct: Number(row.pnl_percent) || 0,
    rMultiple: Number(row.r_multiple) || 0,
    status: outcome,
    outcome,
    reason: row.exit_reason || 'Closed',
    entryTime: toEpochSeconds(row.entry_time),
    exitTime: toEpochSeconds(row.exit_time || row.traded_at),
    openedAt: row.entry_time || row.created_at || exitIso,
    closedAt: exitIso,
    createdAt: row.created_at || exitIso,
    cloud: true,
  };
}

function tradeToRow(userId, sessionId, trade) {
  const pnl = Number(trade.pnl) || 0;
  const outcome = trade.outcome || (pnl > 0.005 ? 'win' : pnl < -0.005 ? 'loss' : 'breakeven');
  const exitIso = toIso(trade.closedAt || trade.exitTime || Date.now());
  return {
    id: trade.id,
    user_id: userId,
    session_id: sessionId,
    symbol: trade.symbol,
    direction: trade.direction === 'short' ? 'short' : 'long',
    entry_price: Number(trade.entryPrice) || 0,
    exit_price: Number(trade.exitPrice) || 0,
    sl_pips: Number(trade.slPips) || 0,
    tp_pips: Number(trade.tpPips) || 0,
    rr_ratio: Number(trade.rr) || 0,
    pnl_dollar: pnl,
    pnl_percent: Number(trade.pnlPct) || 0,
    status: 'closed',
    notes: '',
    traded_at: exitIso || new Date().toISOString(),
    timeframe: trade.timeframe || '15m',
    session_tag: 'Backtest log',
    stop_loss: numberOrNull(trade.stopLoss),
    take_profit: numberOrNull(trade.takeProfit),
    lots: numberOrNull(trade.lots),
    units: numberOrNull(trade.units),
    risk_percent: numberOrNull(trade.riskPct),
    risk_amount: numberOrNull(trade.riskAmount),
    pips_moved: numberOrNull(trade.pips),
    r_multiple: numberOrNull(trade.rMultiple),
    outcome,
    exit_reason: trade.reason || null,
    entry_time: toIso(trade.entryTime),
    exit_time: toIso(trade.exitTime) || exitIso,
    snapshot: null,
    created_at: toIso(trade.createdAt) || new Date().toISOString(),
  };
}

export async function fetchBacktestTrades(userId) {
  if (!userId) return [];
  const { data, error } = await supabase
    .from('backtest_trades')
    .select('*')
    .eq('user_id', userId)
    .order('traded_at', { ascending: false })
    .limit(500);
  if (error) throw friendlyDbError(error);
  return (data || []).map(rowToTrade);
}

export async function saveBacktestTrade(user, trade) {
  const userId = typeof user === 'string' ? user : user?.id;
  if (!userId || !trade?.id) return;
  const sessionId = await ensureJournalSession(userId);
  const { error } = await supabase
    .from('backtest_trades')
    .upsert(tradeToRow(userId, sessionId, trade), { onConflict: 'id' });
  if (error) throw friendlyDbError(error);
}

export async function deleteBacktestTrade(userId, tradeId) {
  if (!userId || !tradeId) return;
  const { error } = await supabase.from('backtest_trades').delete().eq('user_id', userId).eq('id', tradeId);
  if (error) throw friendlyDbError(error);
}

export async function clearBacktestTrades(userId) {
  if (!userId) return;
  const { error } = await supabase.from('backtest_trades').delete().eq('user_id', userId);
  if (error) throw friendlyDbError(error);
}

/* --------------------------- Chart drawings -------------------------- */

/** Load the saved drawing list for one symbol and signed-in user. */
export async function fetchSymbolDrawings(userId, symbol) {
  if (!userId || !symbol) return [];
  const { data, error } = await supabase
    .from('chart_drawings')
    .select('drawings')
    .eq('user_id', userId)
    .eq('symbol', symbol)
    .maybeSingle();
  if (error) throw friendlyDbError(error);
  return cleanDrawings(Array.isArray(data?.drawings) ? data.drawings : []);
}

/** Save the shared symbol drawing list for the signed-in user. */
export async function saveSymbolDrawings(user, symbol, drawings) {
  const userId = typeof user === 'string' ? user : user?.id;
  if (!userId || !symbol) return;
  const { error } = await supabase.from('chart_drawings').upsert(
    {
      user_id: userId,
      symbol,
      drawings: cleanDrawings(drawings),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,symbol' },
  );
  if (error) throw friendlyDbError(error);
}
