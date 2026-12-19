import { fmtNumber, roundPrice } from './format.js';

/**
 * Position sizing and trade math.
 * All monetary values are in USD. One "lot" has pipValuePerLot value per pip.
 */

export function calculateSetup({ direction, entry, stopLoss, takeProfit, riskPct, balance, meta }) {
  const empty = {
    valid: false,
    error: '',
    slPips: null,
    tpPips: null,
    rr: null,
    riskAmount: null,
    rewardAmount: null,
    lots: null,
    units: null,
    slDistance: null,
    tpDistance: null,
  };

  if (!Number.isFinite(entry) || !Number.isFinite(stopLoss) || !Number.isFinite(takeProfit)) {
    return { ...empty, error: 'Enter valid prices.' };
  }
  if (!(balance > 0) || !(riskPct > 0)) {
    return { ...empty, error: 'Balance and risk must be positive.' };
  }

  const slDistance = direction === 'long' ? entry - stopLoss : stopLoss - entry;
  const tpDistance = direction === 'long' ? takeProfit - entry : entry - takeProfit;

  if (slDistance <= 0) {
    return { ...empty, error: 'Stop loss must sit on the risk side of entry.' };
  }
  if (tpDistance <= 0) {
    return { ...empty, error: 'Take profit must sit on the reward side of entry.' };
  }

  const slPips = slDistance / meta.pipSize;
  const tpPips = tpDistance / meta.pipSize;
  const rr = tpPips / slPips;
  const riskAmount = (balance * riskPct) / 100;
  const lotsRaw = riskAmount / (slPips * meta.pipValuePerLot);
  const lotStep = 10 ** -meta.lotDecimals;
  let lots = Math.round(lotsRaw / lotStep) * lotStep;
  if (lots < lotStep) lots = lotStep;
  lots = Number(lots.toFixed(meta.lotDecimals));
  const actualRisk = slPips * meta.pipValuePerLot * lots;

  return {
    valid: true,
    error: '',
    slPips,
    tpPips,
    rr,
    riskAmount: actualRisk,
    rewardAmount: actualRisk * rr,
    lots,
    units: lots * meta.contractSize,
    slDistance,
    tpDistance,
  };
}

export function formatLots(lots, meta) {
  if (lots == null) return '—';
  return `${fmtNumber(lots, meta.lotDecimals)} lots`;
}

export function computePnl({ direction, entryPrice, exitPrice, lots, meta }) {
  const dir = direction === 'long' ? 1 : -1;
  const pipsMoved = ((exitPrice - entryPrice) / meta.pipSize) * dir;
  const pnl = pipsMoved * meta.pipValuePerLot * lots;
  return { pipsMoved, pnl };
}

/** Compute average true range (simple average of true ranges). */
export function computeATR(candles, endIndex, period = 14) {
  if (!candles?.length || endIndex < 0) return 0;
  const start = Math.max(1, endIndex - period + 1);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= endIndex; i += 1) {
    const current = candles[i];
    const previous = candles[i - 1];
    if (!current) continue;
    const range = previous
      ? Math.max(
          current.high - current.low,
          Math.abs(current.high - previous.close),
          Math.abs(current.low - previous.close),
        )
      : current.high - current.low;
    sum += range;
    count += 1;
  }
  if (count === 0) {
    const last = candles[endIndex];
    return Math.max(0, (last.high - last.low) * 0.8);
  }
  return sum / count;
}

/** Default 1.2x ATR stop and a 2R target. */
export function defaultBrackets({ direction, entry, candles, cursorIndex, meta }) {
  const atr = computeATR(candles, cursorIndex, 14);
  const last = candles[cursorIndex];
  const fallback = Math.max((last?.high ?? entry) - (last?.low ?? entry), entry * 0.002);
  const riskDistance = Math.max((atr || fallback) * 1.2, meta.tickSize * 30);
  const dir = direction === 'long' ? 1 : -1;
  return {
    stopLoss: roundPrice(entry - dir * riskDistance, meta),
    takeProfit: roundPrice(entry + dir * riskDistance * 2, meta),
  };
}

/** Build a complete open-position object from raw inputs. */
export function buildPosition({ direction, entryPrice, stopLoss, takeProfit, riskPct, balance, meta, entryTime }) {
  const entry = roundPrice(entryPrice, meta);
  const sl = roundPrice(stopLoss, meta);
  const tp = roundPrice(takeProfit, meta);
  const calc = calculateSetup({
    direction,
    entry,
    stopLoss: sl,
    takeProfit: tp,
    riskPct,
    balance,
    meta,
  });
  if (!calc.valid) return null;
  return {
    direction,
    entryPrice: entry,
    stopLoss: sl,
    takeProfit: tp,
    riskPct,
    slPips: calc.slPips,
    tpPips: calc.tpPips,
    rr: calc.rr,
    lots: calc.lots,
    units: calc.units,
    riskAmount: calc.riskAmount,
    rewardAmount: calc.rewardAmount,
    entryTime,
  };
}

/** Recalculate size, R:R and risk after a user drags a level. */
export function recalcPosition(position, { balance, riskPct, meta }) {
  if (!position) return null;
  return buildPosition({
    direction: position.direction,
    entryPrice: position.entryPrice,
    stopLoss: position.stopLoss,
    takeProfit: position.takeProfit,
    riskPct,
    balance,
    meta,
    entryTime: position.entryTime,
  });
}

/**
 * Keep Entry between SL and TP when a level is dragged.
 * Long:  SL < Entry < TP
 * Short: TP < Entry < SL
 */
export function clampDraggedLevel(position, level, rawPrice, meta) {
  const tick = meta.tickSize;
  const gap = tick * 2;
  const p = roundPrice(Math.max(tick * 5, rawPrice), meta);
  const next = { ...position };
  const { direction, entryPrice, stopLoss, takeProfit } = position;

  if (level === 'entry') {
    if (direction === 'long') {
      next.entryPrice = roundPrice(Math.min(Math.max(p, stopLoss + gap), takeProfit - gap), meta);
    } else {
      next.entryPrice = roundPrice(Math.min(Math.max(p, takeProfit + gap), stopLoss - gap), meta);
    }
  } else if (level === 'stopLoss') {
    if (direction === 'long') {
      next.stopLoss = roundPrice(Math.min(p, entryPrice - gap), meta);
    } else {
      next.stopLoss = roundPrice(Math.max(p, entryPrice + gap), meta);
    }
  } else if (level === 'takeProfit') {
    if (direction === 'long') {
      next.takeProfit = roundPrice(Math.max(p, entryPrice + gap), meta);
    } else {
      next.takeProfit = roundPrice(Math.min(p, entryPrice - gap), meta);
    }
  }
  return next;
}

/**
 * Check whether a position's SL or TP was touched by a candle.
 * If both levels are touched in the same candle, the stop is assumed to
 * fill first (conservative backtesting assumption).
 */
export function evaluatePositionOnCandle(position, candle) {
  const long = position.direction === 'long';
  const { stopLoss, takeProfit } = position;

  if (long) {
    if (candle.open <= stopLoss) return { exitPrice: candle.open, reason: 'stop_loss' };
    if (candle.open >= takeProfit) return { exitPrice: candle.open, reason: 'take_profit' };
    const hitSl = candle.low <= stopLoss;
    const hitTp = candle.high >= takeProfit;
    if (hitSl) return { exitPrice: stopLoss, reason: 'stop_loss' };
    if (hitTp) return { exitPrice: takeProfit, reason: 'take_profit' };
  } else {
    if (candle.open >= stopLoss) return { exitPrice: candle.open, reason: 'stop_loss' };
    if (candle.open <= takeProfit) return { exitPrice: candle.open, reason: 'take_profit' };
    const hitSl = candle.high >= stopLoss;
    const hitTp = candle.low <= takeProfit;
    if (hitSl) return { exitPrice: stopLoss, reason: 'stop_loss' };
    if (hitTp) return { exitPrice: takeProfit, reason: 'take_profit' };
  }
  return null;
}

export function sumTradePnl(trades) {
  return (trades || []).reduce((total, trade) => total + (Number(trade.pnl) || 0), 0);
}

export function getSessionBalance(session, trades) {
  return (Number(session?.startingBalance) || 0) + sumTradePnl(trades);
}

export function getOpenPnl(position, currentPrice, meta) {
  if (!position || currentPrice == null) return { pnl: 0, pips: 0, rMultiple: 0 };
  const { pnl, pipsMoved } = computePnl({
    direction: position.direction,
    entryPrice: position.entryPrice,
    exitPrice: currentPrice,
    lots: position.lots,
    meta,
  });
  return {
    pnl,
    pips: pipsMoved,
    rMultiple: position.riskAmount > 0 ? pnl / position.riskAmount : 0,
  };
}

/** Create a completed trade record from a closing fill. */
export function buildClosedTrade({ session, position, exitPrice, exitTime, reason, balanceBefore, meta }) {
  const { pipsMoved, pnl } = computePnl({
    direction: position.direction,
    entryPrice: position.entryPrice,
    exitPrice,
    lots: position.lots,
    meta,
  });
  const roundedPnl = Math.round(pnl * 100) / 100;
  const outcome = roundedPnl > 0.005 ? 'win' : roundedPnl < -0.005 ? 'loss' : 'breakeven';
  return {
    id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    sessionId: session.id,
    sessionTag: session.tag,
    symbol: session.symbol,
    timeframe: session.timeframe,
    direction: position.direction,
    entryPrice: position.entryPrice,
    exitPrice,
    stopLoss: position.stopLoss,
    takeProfit: position.takeProfit,
    slPips: position.slPips,
    tpPips: position.tpPips,
    rr: position.rr,
    lots: position.lots,
    units: position.units,
    riskPct: position.riskPct,
    riskAmount: position.riskAmount,
    pipsMoved,
    pnl: roundedPnl,
    pnlPct: balanceBefore > 0 ? (roundedPnl / balanceBefore) * 100 : 0,
    rMultiple: position.riskAmount > 0 ? roundedPnl / position.riskAmount : 0,
    outcome,
    exitReason: reason,
    entryTime: position.entryTime,
    exitTime,
    createdAt: new Date().toISOString(),
    snapshot: null,
  };
}
