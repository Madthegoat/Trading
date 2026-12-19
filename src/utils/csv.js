import { fmtDate, fmtTime } from './format.js';

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function downloadCsv(filename, rows) {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function exportTradesToCsv(trades, sessions = [], filename = 'matt-backtest-trades.csv') {
  const sessionById = new Map((sessions || []).map((session) => [session.id, session]));
  const headers = [
    'Date',
    'Time',
    'Session Tag',
    'Pair',
    'Timeframe',
    'Direction',
    'Entry',
    'Exit',
    'Stop Loss',
    'Take Profit',
    'SL (pips)',
    'TP (pips)',
    'R:R',
    'Position Size (lots)',
    'Risk (USD)',
    'P&L (USD)',
    'P&L (%)',
    'R Multiple',
    'Outcome',
    'Exit Reason',
    'Session Notes',
  ];

  const rows = [...(trades || [])]
    .sort((a, b) => new Date(b.exitTime).getTime() - new Date(a.exitTime).getTime())
    .map((trade) => {
      const session = sessionById.get(trade.sessionId);
      return [
        fmtDate(trade.exitTime),
        fmtTime(trade.exitTime),
        trade.sessionTag || session?.tag || '',
        trade.symbol,
        trade.timeframe,
        trade.direction === 'long' ? 'Long' : 'Short',
        trade.entryPrice,
        trade.exitPrice,
        trade.stopLoss,
        trade.takeProfit,
        Number(trade.slPips).toFixed(2),
        Number(trade.tpPips).toFixed(2),
        Number(trade.rr).toFixed(2),
        trade.lots,
        Number(trade.riskAmount).toFixed(2),
        Number(trade.pnl).toFixed(2),
        Number(trade.pnlPct).toFixed(2),
        Number(trade.rMultiple).toFixed(2),
        trade.outcome,
        trade.exitReason,
        session?.notes || '',
      ];
    });

  downloadCsv(filename, [headers, ...rows]);
  return rows.length;
}

export function slugifyFilename(value) {
  return String(value || 'session')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'session';
}
