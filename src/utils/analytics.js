/** Analytics helpers shared by the Analytics and History tabs. */

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeAnalytics(tradesInput, baseline = 10000) {
  const sortedTrades = [...(tradesInput || [])].sort(
    (a, b) => new Date(a.exitTime).getTime() - new Date(b.exitTime).getTime(),
  );
  const startEquity = Number(baseline) > 0 ? Number(baseline) : 10000;

  if (sortedTrades.length === 0) {
    return {
      count: 0,
      sortedTrades: [],
      totalPnl: 0,
      netPnlPct: 0,
      wins: [],
      losses: [],
      breakeven: [],
      winRate: 0,
      grossProfit: 0,
      grossLoss: 0,
      profitFactor: 0,
      avgWin: 0,
      avgLoss: 0,
      avgRR: 0,
      avgRealizedR: 0,
      maxDrawdownAbs: 0,
      maxDrawdownPct: 0,
      peakEquity: startEquity,
      currentEquity: startEquity,
      currentDrawdown: 0,
      equity: [
        {
          index: 0,
          value: startEquity,
          cumulativePnl: 0,
          date: null,
          label: 'Starting capital',
          trade: null,
        },
      ],
    };
  }

  const wins = sortedTrades.filter((trade) => trade.outcome === 'win' || (trade.outcome == null && trade.pnl > 0.005));
  const losses = sortedTrades.filter((trade) => trade.outcome === 'loss' || (trade.outcome == null && trade.pnl < -0.005));
  const breakeven = sortedTrades.filter((trade) => !wins.includes(trade) && !losses.includes(trade));

  const totalPnl = sortedTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
  const grossProfit = wins.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
  const grossLoss = Math.abs(losses.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0));
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const avgRR = sortedTrades.reduce((sum, trade) => sum + (Number(trade.rr) || 0), 0) / sortedTrades.length;
  const avgRealizedR =
    sortedTrades.reduce((sum, trade) => sum + (Number(trade.rMultiple) || 0), 0) / sortedTrades.length;

  const equity = [
    {
      index: 0,
      value: startEquity,
      cumulativePnl: 0,
      date: sortedTrades[0].exitTime,
      label: 'Starting capital',
      trade: null,
    },
  ];

  let running = startEquity;
  let peak = startEquity;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;

  sortedTrades.forEach((trade, index) => {
    running += Number(trade.pnl) || 0;
    peak = Math.max(peak, running);
    const drawdownAbs = peak - running;
    const drawdownPct = peak > 0 ? (drawdownAbs / peak) * 100 : 0;
    if (drawdownAbs > maxDrawdownAbs) maxDrawdownAbs = drawdownAbs;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;
    equity.push({
      index: index + 1,
      value: running,
      cumulativePnl: running - startEquity,
      date: trade.exitTime,
      label: `Trade ${index + 1}`,
      trade,
    });
  });

  return {
    count: sortedTrades.length,
    sortedTrades,
    totalPnl,
    netPnlPct: startEquity > 0 ? (totalPnl / startEquity) * 100 : 0,
    wins,
    losses,
    breakeven,
    winRate: (wins.length / sortedTrades.length) * 100,
    grossProfit,
    grossLoss,
    profitFactor,
    avgWin: wins.length ? grossProfit / wins.length : 0,
    avgLoss: losses.length ? grossLoss / losses.length : 0,
    avgRR,
    avgRealizedR,
    maxDrawdownAbs,
    maxDrawdownPct,
    peakEquity: equity.reduce((max, point) => Math.max(max, point.value), startEquity),
    currentEquity: running,
    currentDrawdown: Math.max(0, peak - running),
    equity,
  };
}

function finalizeGroup(group) {
  const count = group.count;
  return {
    ...group,
    winRate: count > 0 ? (group.wins / count) * 100 : 0,
    winPct: count > 0 ? (group.wins / count) * 100 : 0,
    lossPct: count > 0 ? (group.losses / count) * 100 : 0,
    bePct: count > 0 ? (group.breakeven / count) * 100 : 0,
  };
}

function collectGroups(trades, keyFn) {
  const map = new Map();
  (trades || []).forEach((trade) => {
    const key = keyFn(trade);
    if (!map.has(key)) {
      map.set(key, { key, count: 0, wins: 0, losses: 0, breakeven: 0, pnl: 0 });
    }
    const group = map.get(key);
    group.count += 1;
    group.pnl += Number(trade.pnl) || 0;
    if (trade.outcome === 'win' || (trade.outcome == null && trade.pnl > 0.005)) group.wins += 1;
    else if (trade.outcome === 'loss' || (trade.outcome == null && trade.pnl < -0.005)) group.losses += 1;
    else group.breakeven += 1;
  });
  return [...map.values()].map(finalizeGroup);
}

export function groupByPair(trades) {
  return collectGroups(trades, (trade) => trade.symbol).sort((a, b) => b.pnl - a.pnl || b.count - a.count);
}

const WEEKDAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const JS_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function groupByWeekday(trades) {
  return collectGroups(trades, (trade) => JS_DAY_NAMES[new Date(trade.exitTime).getDay()]).sort(
    (a, b) => WEEKDAY_ORDER.indexOf(a.key) - WEEKDAY_ORDER.indexOf(b.key),
  );
}

export { WEEKDAY_ORDER };
