import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, History, Trash2, X } from 'lucide-react';
import { fmtDateTime, fmtNumber, fmtPct, fmtPips, fmtPrice, fmtSignedUsd } from '../utils/format.js';
import { getSymbolMeta } from './market.js';

function statusOf(trade) {
  if (trade.open) return 'open';
  if (trade.outcome === 'win' || trade.outcome === 'loss' || trade.outcome === 'breakeven') return trade.outcome;
  const pnl = Number(trade.pnl) || 0;
  if (pnl > 0.005) return 'win';
  if (pnl < -0.005) return 'loss';
  return 'breakeven';
}

function StatusBadge({ status }) {
  return <span className={`log-status log-status-${status}`}>{status === 'breakeven' ? 'Flat' : status}</span>;
}

export default function BacktestTradeLog({
  open,
  onClose,
  trades,
  openTrade,
  onDeleteTrade,
  onResetSession,
  cloudState,
}) {
  const [confirmReset, setConfirmReset] = useState(false);

  const closed = useMemo(
    () => (trades || []).filter((item) => item && item.kind !== 'setup' && item.mode !== 'live'),
    [trades],
  );

  const openRow = useMemo(() => {
    if (!openTrade || !openTrade.open) return null;
    if (openTrade.mode && openTrade.mode !== 'backtest') return null;
    return openTrade;
  }, [openTrade]);

  const rows = useMemo(() => (openRow ? [openRow, ...closed] : closed), [openRow, closed]);

  const summary = useMemo(() => {
    const closedOnly = closed;
    const total = closedOnly.length + (openRow ? 1 : 0);
    const wins = closedOnly.filter((item) => statusOf(item) === 'win');
    const losses = closedOnly.filter((item) => statusOf(item) === 'loss');
    const grossProfit = wins.reduce((sum, item) => sum + (Number(item.pnl) || 0), 0);
    const grossLoss = Math.abs(losses.reduce((sum, item) => sum + (Number(item.pnl) || 0), 0));
    const net = closedOnly.reduce((sum, item) => sum + (Number(item.pnl) || 0), 0);
    const decided = wins.length + losses.length;
    const winRate = decided > 0 ? (wins.length / decided) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    const avgRr = closedOnly.length > 0 ? closedOnly.reduce((sum, item) => sum + (Number(item.rr) || 0), 0) / closedOnly.length : 0;
    return { total, winRate, profitFactor, avgRr, net, decided };
  }, [closed, openRow]);

  if (!open) return null;

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setConfirmReset(false);
    onResetSession?.();
  };

  return (
    <section className="log-drawer" aria-label="Backtesting trade log">
      <div className="log-drawer-head">
        <div className="log-drawer-title">
          <History size={14} />
          <h2>Backtesting Trade Log</h2>
          <span className={`log-cloud log-cloud-${cloudState || 'local'}`}>
            {cloudState === 'synced' ? 'Synced to your account' : cloudState === 'error' ? 'Saved on this browser' : 'Saved on this browser'}
          </span>
        </div>
        <div className="log-drawer-actions">
          <button
            type="button"
            className={`log-reset-btn${confirmReset ? ' is-confirm' : ''}`}
            onClick={handleReset}
            disabled={closed.length === 0}
            title="Delete all closed backtest trades"
          >
            <Trash2 size={12} /> {confirmReset ? 'Confirm reset' : 'Reset session'}
          </button>
          <button type="button" className="panel-icon-btn" aria-label="Close trade log" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="log-summary">
        <div className="log-summary-cell">
          <span>Total trades</span>
          <strong>{summary.total}</strong>
        </div>
        <div className="log-summary-cell">
          <span>Win rate</span>
          <strong>{summary.decided > 0 ? `${fmtNumber(summary.winRate, 1)}%` : '—'}</strong>
        </div>
        <div className="log-summary-cell">
          <span>Profit factor</span>
          <strong>
            {summary.profitFactor === Infinity ? '∞' : summary.profitFactor > 0 ? fmtNumber(summary.profitFactor, 2) : '—'}
          </strong>
        </div>
        <div className="log-summary-cell">
          <span>Average R:R</span>
          <strong>{summary.avgRr > 0 ? `1:${fmtNumber(summary.avgRr, 2)}` : '—'}</strong>
        </div>
        <div className="log-summary-cell log-summary-net">
          <span>Total net P&amp;L</span>
          <strong className={summary.net < 0 ? 'is-neg' : ''}>{fmtSignedUsd(summary.net)}</strong>
        </div>
      </div>

      <div className="log-table-wrap">
        {rows.length === 0 ? (
          <div className="log-empty">
            No backtest trades yet. Place a trade from the Setup panel or from a Position Tool to fill the log.
          </div>
        ) : (
          <table className="log-table">
            <thead>
              <tr>
                <th>Pair</th>
                <th>Side</th>
                <th>Entry / Exit</th>
                <th>SL / TP</th>
                <th>Pips</th>
                <th>R:R</th>
                <th>Net P&amp;L</th>
                <th>Status</th>
                <th>Time</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const meta = getSymbolMeta(item.symbol);
                const status = statusOf(item);
                const pnl = Number(item.pnl) || 0;
                const isOpen = status === 'open';
                return (
                  <tr key={item.id} className={isOpen ? 'is-open-row' : ''}>
                    <td>
                      <span className="log-pair">{item.symbol}</span>
                      <em className="log-tf">{item.timeframe || '—'}</em>
                    </td>
                    <td>
                      <span className={`log-dir log-dir-${item.direction}`}>
                        {item.direction === 'long' ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}
                        {item.direction === 'long' ? 'Long' : 'Short'}
                      </span>
                    </td>
                    <td className="mono">
                      {fmtPrice(item.entryPrice, meta)}
                      <em>{isOpen ? ' → open' : ` → ${fmtPrice(item.exitPrice, meta)}`}</em>
                    </td>
                    <td className="mono">
                      {fmtPrice(item.stopLoss, meta)}
                      <em> / {fmtPrice(item.takeProfit, meta)}</em>
                    </td>
                    <td className={`mono${(Number(item.pips) || 0) < 0 ? ' is-neg' : ''}`}>
                      {(Number(item.pips) || 0) >= 0 ? '+' : ''}
                      {fmtPips(item.pips)}
                    </td>
                    <td className="mono">1:{fmtNumber(item.rr, 2)}</td>
                    <td>
                      <span className={`log-pnl${pnl < 0 ? ' is-neg' : ''}`}>{fmtSignedUsd(pnl)}</span>
                      <em className="mono">{fmtPct(Number(item.pnlPct) || 0)}</em>
                    </td>
                    <td>
                      <StatusBadge status={status} />
                    </td>
                    <td className="mono log-time">{fmtDateTime(item.closedAt || item.openedAt)}</td>
                    <td>
                      {isOpen ? null : (
                        <button
                          type="button"
                          className="log-delete-btn"
                          aria-label={`Delete ${item.symbol} trade`}
                          title="Delete row"
                          onClick={() => onDeleteTrade?.(item.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
