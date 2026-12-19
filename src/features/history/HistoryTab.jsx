import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Download,
  History as HistoryIcon,
  PlayCircle,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  fmtDate,
  fmtDateTime,
  fmtNumber,
  fmtPct,
  fmtPips,
  fmtPrice,
  fmtSignedUsd,
  fmtTime,
  fmtUsd,
} from '../../utils/format.js';
import { getSymbolMeta } from '../../services/dataService.js';
import { exportTradesToCsv, slugifyFilename } from '../../utils/csv.js';

const EMPTY_TRADE_FILTERS = { query: '', pair: 'all', result: 'all', direction: 'all' };
const EMPTY_SESSION_FILTERS = { query: '', pair: 'all', status: 'all' };

const SNAPSHOT_BARS = [
  [84, 78, 70, 92],
  [78, 86, 74, 94],
  [86, 82, 76, 100],
  [82, 94, 80, 108],
  [94, 98, 88, 112],
  [98, 90, 86, 104],
  [90, 100, 88, 110],
  [100, 104, 94, 114],
  [104, 96, 92, 108],
  [96, 102, 90, 112],
  [102, 112, 100, 120],
  [112, 108, 102, 118],
  [108, 116, 104, 124],
  [116, 112, 108, 122],
  [112, 122, 110, 128],
  [122, 118, 112, 130],
];

function DirectionBadge({ direction, subtle = false }) {
  const isLong = direction === 'long';
  return (
    <span className={`direction-badge ${isLong ? 'is-long' : 'is-short'} ${subtle ? 'is-subtle' : ''}`}>
      {isLong ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {isLong ? 'Long' : 'Short'}
    </span>
  );
}

function OutcomeBadge({ outcome, exitReason }) {
  const key = outcome === 'win' ? 'win' : outcome === 'loss' ? 'loss' : 'flat';
  const label =
    key === 'win'
      ? exitReason === 'take_profit'
        ? 'Take profit'
        : 'Win'
      : key === 'loss'
        ? exitReason === 'stop_loss'
          ? 'Stop loss'
          : 'Loss'
        : 'Breakeven';
  return <span className={`outcome-badge is-${key}`}>{label}</span>;
}

function pnlClass(value) {
  if (value > 0.005) return 'is-positive';
  if (value < -0.005) return 'is-negative';
  return '';
}

function holdingTime(trade) {
  const ms = new Date(trade.exitTime).getTime() - new Date(trade.entryTime).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function TradeDrawer({ trade, sessions, onClose, onDelete }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const meta = getSymbolMeta(trade.symbol);
  const session = sessions.find((item) => item.id === trade.sessionId);
  const tone = pnlClass(trade.pnl);
  const isLong = trade.direction === 'long';
  const yEntry = 88;
  const yTp = isLong ? 42 : 134;
  const ySl = isLong ? 134 : 42;

  const metrics = [
    { label: 'Entry', value: fmtPrice(trade.entryPrice, meta) },
    { label: 'Exit', value: fmtPrice(trade.exitPrice, meta) },
    { label: 'Stop loss', value: fmtPrice(trade.stopLoss, meta) },
    { label: 'Take profit', value: fmtPrice(trade.takeProfit, meta) },
    { label: 'Stop loss (pips)', value: fmtPips(trade.slPips) },
    { label: 'Take profit (pips)', value: fmtPips(trade.tpPips) },
    { label: 'Risk : Reward', value: `1 : ${fmtNumber(trade.rr, 2)}` },
    { label: 'R multiple', value: `${trade.rMultiple >= 0 ? '+' : ''}${fmtNumber(trade.rMultiple, 2)}R` },
    { label: 'Position size', value: `${fmtNumber(trade.lots, meta.lotDecimals)} lots` },
    { label: 'Risk amount', value: fmtUsd(trade.riskAmount) },
    { label: 'Holding time', value: holdingTime(trade) },
    { label: 'Exit reason', value: trade.exitReason === 'take_profit' ? 'Take profit' : trade.exitReason === 'stop_loss' ? 'Stop loss' : 'Manual close' },
  ];

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="trade-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-drawer-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="drawer-head">
          <div>
            <span className="eyebrow">Trade detail</span>
            <h2 id="trade-drawer-title" className="mono">
              {trade.symbol} · {isLong ? 'Long' : 'Short'}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close trade detail" title="Close">
            <X size={18} />
          </button>
        </header>

        <div className="drawer-body">
          <div className="drawer-hero">
            <div className="drawer-hero-top">
              <DirectionBadge direction={trade.direction} />
              <OutcomeBadge outcome={trade.outcome} exitReason={trade.exitReason} />
              <span className="drawer-timeframe mono">{trade.timeframe}</span>
              <span className="drawer-hero-spacer" />
              <span className="drawer-date">{fmtDateTime(trade.exitTime)}</span>
            </div>
            <div className="drawer-pnl-row">
              <div>
                <span className="eyebrow">Net P&amp;L</span>
                <strong className={`drawer-pnl mono ${tone}`}>{fmtSignedUsd(trade.pnl)}</strong>
              </div>
              <div className="drawer-pnl-side">
                <span className="drawer-pct mono">{fmtPct(trade.pnlPct)}</span>
                <span className="drawer-pips mono">
                  {trade.pipsMoved >= 0 ? '+' : ''}
                  {fmtPips(trade.pipsMoved)} pips
                </span>
              </div>
            </div>
            <div className="drawer-tags">
              <span className="tag-pill">{trade.sessionTag || session?.tag || 'Untagged session'}</span>
              <span className="tag-pill tag-pill-muted">Closed {fmtDate(trade.exitTime)} at {fmtTime(trade.exitTime)}</span>
            </div>
          </div>

          <section className="drawer-section">
            <h3>Trade metrics</h3>
            <div className="drawer-metrics">
              {metrics.map((item) => (
                <div key={item.label} className="drawer-metric">
                  <span>{item.label}</span>
                  <strong className="mono">{item.value}</strong>
                </div>
              ))}
            </div>
          </section>

          <section className="drawer-section">
            <h3>Session notes</h3>
            {session?.notes?.trim() ? (
              <blockquote className="drawer-note">{session.notes}</blockquote>
            ) : (
              <p className="drawer-muted">No notes were saved for this session.</p>
            )}
          </section>

          <section className="drawer-section">
            <h3>Setup snapshot</h3>
            <div className="snapshot-box">
              <span className="snapshot-placeholder-tag">Snapshot placeholder</span>
              <svg viewBox="0 0 480 176" className="snapshot-svg" role="img" aria-label="Schematic of the trade setup with entry, stop loss and take profit levels">
                <defs>
                  <pattern id="snapshotSl" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <line x1="0" y1="0" x2="0" y2="7" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="1" />
                  </pattern>
                </defs>
                {[34, 70, 106, 142].map((y) => (
                  <line key={y} x1="30" x2="450" y1={y} y2={y} stroke="#ffffff" strokeOpacity="0.055" />
                ))}
                {[104, 200, 296, 392].map((x) => (
                  <line key={x} x1={x} x2={x} y1="18" y2="162" stroke="#ffffff" strokeOpacity="0.04" />
                ))}
                <rect x="34" y={Math.min(yEntry, yTp)} width="416" height={Math.abs(yTp - yEntry)} fill="#ffffff" fillOpacity="0.055" />
                <rect x="34" y={Math.min(yEntry, ySl)} width="416" height={Math.abs(ySl - yEntry)} fill="url(#snapshotSl)" />
                <line x1="34" x2="450" y1={yTp} y2={yTp} stroke="#c9c9c9" strokeWidth="1.2" strokeDasharray="5 4" />
                <line x1="34" x2="450" y1={yEntry} y2={yEntry} stroke="#ffffff" strokeWidth="1.4" />
                <line x1="34" x2="450" y1={ySl} y2={ySl} stroke="#8b8b8b" strokeWidth="1.2" strokeDasharray="5 4" />
                <circle cx="139" cy={yEntry} r="3" fill="#ffffff" />
                {SNAPSHOT_BARS.map(([open, close, high, low], index) => {
                  const x = 52 + index * 24;
                  const up = close <= open;
                  return (
                    <g key={index} opacity={0.92}>
                      <line x1={x} x2={x} y1={high} y2={low} stroke={up ? '#e8e8e8' : '#5a5a5a'} strokeWidth="1.2" />
                      <rect x={x - 4.5} y={Math.min(open, close)} width="9" height={Math.max(1.5, Math.abs(close - open))} rx="1" fill={up ? '#f2f2f2' : '#3b3b3b'} stroke={up ? 'none' : '#5c5c5c'} strokeWidth="0.8" />
                    </g>
                  );
                })}
                <g fontFamily="JetBrains Mono Variable, monospace" fontSize="9" fontWeight="600">
                  <rect x="36" y={yTp - 20} width="86" height="16" rx="4" fill="#0e0e0e" stroke="#424242" />
                  <text x="44" y={yTp - 9} fill="#dedede">TP {fmtPrice(trade.takeProfit, meta)}</text>
                  <rect x="36" y={yEntry - 20} width="96" height="16" rx="4" fill="#ffffff" />
                  <text x="44" y={yEntry - 9} fill="#000000">ENTRY {fmtPrice(trade.entryPrice, meta)}</text>
                  <rect x="36" y={ySl - 20} width="86" height="16" rx="4" fill="#0e0e0e" stroke="#303030" />
                  <text x="44" y={ySl - 9} fill="#9d9d9d">SL {fmtPrice(trade.stopLoss, meta)}</text>
                </g>
              </svg>
              <p>
                Chart snapshots are not captured in this build. This panel is ready for a stored image URL when
                file storage is connected.
              </p>
            </div>
          </section>
        </div>

        <footer className="drawer-foot">
          <button type="button" className="btn btn-danger-ghost" onClick={() => onDelete(trade)}>
            <Trash2 size={15} /> Delete trade
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </footer>
      </aside>
    </div>
  );
}

function EmptyState({ onNavigate }) {
  return (
    <div className="empty-state card">
      <span className="empty-icon">
        <HistoryIcon size={26} />
      </span>
      <h2>Your trade journal starts here</h2>
      <p>
        No sessions or trades yet. Open the Backtest Lab, replay a market and close a paper trade. It will show
        up here with full metrics and notes.
      </p>
      <button type="button" className="btn btn-primary" onClick={() => onNavigate('lab')}>
        Open Backtest Lab <ArrowRight size={16} />
      </button>
    </div>
  );
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <div className="filter-select">
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown size={13} className="filter-chevron" />
    </div>
  );
}

export default function HistoryTab({
  sessions,
  trades,
  activeSessionId,
  onResumeSession,
  onDeleteSession,
  onDeleteTrade,
  onAskConfirm,
  onNavigate,
  onToast,
}) {
  const [view, setView] = useState('trades');
  const [tradeFilters, setTradeFilters] = useState(EMPTY_TRADE_FILTERS);
  const [sessionFilters, setSessionFilters] = useState(EMPTY_SESSION_FILTERS);
  const [selectedTradeId, setSelectedTradeId] = useState(null);

  const sessionStats = useMemo(() => {
    const map = new Map();
    sessions.forEach((session) => {
      const list = trades.filter((trade) => trade.sessionId === session.id);
      const wins = list.filter((trade) => trade.outcome === 'win').length;
      const net = list.reduce((sum, trade) => sum + trade.pnl, 0);
      const symbols = [...new Set(list.map((trade) => trade.symbol))];
      map.set(session.id, {
        count: list.length,
        wins,
        losses: list.filter((trade) => trade.outcome === 'loss').length,
        net,
        pnlPct: session.startingBalance > 0 ? (net / session.startingBalance) * 100 : 0,
        winRate: list.length ? (wins / list.length) * 100 : 0,
        balance: session.startingBalance + net,
        symbols,
      });
    });
    return map;
  }, [sessions, trades]);

  const overview = useMemo(() => {
    const wins = trades.filter((trade) => trade.outcome === 'win').length;
    const net = trades.reduce((sum, trade) => sum + trade.pnl, 0);
    return {
      total: trades.length,
      wins,
      winRate: trades.length ? (wins / trades.length) * 100 : 0,
      net,
      sessions: sessions.length,
    };
  }, [trades, sessions]);

  const tradePairs = useMemo(
    () => [...new Set(trades.map((trade) => trade.symbol))].sort(),
    [trades],
  );

  const filteredTrades = useMemo(() => {
    const query = tradeFilters.query.trim().toLowerCase();
    return trades
      .filter((trade) => {
        if (query) {
          const haystack = `${trade.symbol} ${trade.sessionTag} ${trade.direction} ${trade.exitReason}`.toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        if (tradeFilters.pair !== 'all' && trade.symbol !== tradeFilters.pair) return false;
        if (tradeFilters.result !== 'all' && trade.outcome !== tradeFilters.result) return false;
        if (tradeFilters.direction !== 'all' && trade.direction !== tradeFilters.direction) return false;
        return true;
      })
      .sort((a, b) => new Date(b.exitTime).getTime() - new Date(a.exitTime).getTime());
  }, [trades, tradeFilters]);

  const filteredSessions = useMemo(() => {
    const query = sessionFilters.query.trim().toLowerCase();
    return sessions
      .filter((session) => {
        if (query) {
          const haystack = `${session.tag} ${session.symbol} ${session.timeframe} ${session.notes || ''}`.toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        if (sessionFilters.pair !== 'all' && session.symbol !== sessionFilters.pair) return false;
        if (sessionFilters.status !== 'all' && session.status !== sessionFilters.status) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.id === activeSessionId) return -1;
        if (b.id === activeSessionId) return 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [sessions, sessionFilters, activeSessionId]);

  const selectedTrade = selectedTradeId ? trades.find((trade) => trade.id === selectedTradeId) || null : null;

  const tradeFiltersActive =
    tradeFilters.query.trim() !== '' ||
    tradeFilters.pair !== 'all' ||
    tradeFilters.result !== 'all' ||
    tradeFilters.direction !== 'all';
  const sessionFiltersActive =
    sessionFilters.query.trim() !== '' || sessionFilters.pair !== 'all' || sessionFilters.status !== 'all';

  const clearTradeFilters = () => setTradeFilters(EMPTY_TRADE_FILTERS);
  const clearSessionFilters = () => setSessionFilters(EMPTY_SESSION_FILTERS);

  const handleExport = () => {
    const rows = view === 'trades' ? filteredTrades : trades;
    if (rows.length === 0) {
      onToast('There are no trades to export for this view.', 'info');
      return;
    }
    exportTradesToCsv(
      rows,
      sessions,
      view === 'trades' ? 'matt-backtest-trades.csv' : 'matt-backtest-all-trades.csv',
    );
    onToast(`Exported ${rows.length} ${rows.length === 1 ? 'trade' : 'trades'} to CSV.`, 'success');
  };

  const handleExportSession = (session) => {
    const rows = trades.filter((trade) => trade.sessionId === session.id);
    if (rows.length === 0) {
      onToast('This session has no closed trades to export yet.', 'info');
      return;
    }
    exportTradesToCsv(rows, sessions, `matt-backtest-${slugifyFilename(session.tag)}.csv`);
    onToast(`Exported ${rows.length} ${rows.length === 1 ? 'trade' : 'trades'} from ${session.tag}.`, 'success');
  };

  const askDeleteSession = (session) => {
    const stats = sessionStats.get(session.id);
    const count = stats?.count || 0;
    onAskConfirm({
      title: 'Delete this session?',
      message: `“${session.tag}” and its ${count} ${count === 1 ? 'trade' : 'trades'} will be removed from your history. This cannot be undone.`,
      confirmLabel: 'Delete session',
      onConfirm: () => onDeleteSession(session.id),
    });
  };

  const askDeleteTrade = (trade) => {
    onAskConfirm({
      title: 'Delete this trade?',
      message: `The ${trade.symbol} ${trade.direction} from ${fmtDate(trade.exitTime)} will be removed. Session balance and analytics will update to match.`,
      confirmLabel: 'Delete trade',
      onConfirm: () => {
        onDeleteTrade(trade.id);
        setSelectedTradeId(null);
      },
    });
  };

  const exportDisabled = view === 'trades' ? filteredTrades.length === 0 : trades.length === 0;

  return (
    <div className="page history-page">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <span className="eyebrow">Journal</span>
            <h1>History</h1>
            <p>Every replay session and closed trade, with the numbers behind each decision.</p>
          </div>
        </header>

        <div className="summary-strip">
          <div className="summary-item card">
            <span>Closed trades</span>
            <strong className="mono">{fmtNumber(overview.total, 0)}</strong>
          </div>
          <div className="summary-item card">
            <span>Net P&amp;L</span>
            <strong className={`mono ${pnlClass(overview.net)}`}>{fmtSignedUsd(overview.net)}</strong>
          </div>
          <div className="summary-item card">
            <span>Win rate</span>
            <strong className="mono">{fmtNumber(overview.winRate, 1)}%</strong>
          </div>
          <div className="summary-item card">
            <span>Sessions</span>
            <strong className="mono">{fmtNumber(overview.sessions, 0)}</strong>
          </div>
        </div>

        <div className="history-toolbar">
          <div className="view-tabs" role="tablist" aria-label="History view">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'trades'}
              className={`view-tab ${view === 'trades' ? 'is-active' : ''}`}
              onClick={() => setView('trades')}
            >
              Trades <span className="count-pill mono">{trades.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'sessions'}
              className={`view-tab ${view === 'sessions' ? 'is-active' : ''}`}
              onClick={() => setView('sessions')}
            >
              Sessions <span className="count-pill mono">{sessions.length}</span>
            </button>
          </div>
          <button type="button" className="btn btn-secondary" onClick={handleExport} disabled={exportDisabled}>
            <Download size={16} /> Export CSV
          </button>
        </div>

        {view === 'trades' && trades.length === 0 && <EmptyState onNavigate={onNavigate} />}

        {view === 'trades' && trades.length > 0 && (
          <>
            <div className="filters-bar card">
              <div className="search-shell">
                <Search size={15} className="search-icon" />
                <input
                  type="search"
                  value={tradeFilters.query}
                  onChange={(event) => setTradeFilters((prev) => ({ ...prev, query: event.target.value }))}
                  placeholder="Search pair, session or exit reason…"
                  aria-label="Search trades"
                />
              </div>
              <FilterSelect
                label="Filter trades by pair"
                value={tradeFilters.pair}
                onChange={(value) => setTradeFilters((prev) => ({ ...prev, pair: value }))}
                options={[
                  { value: 'all', label: 'All pairs' },
                  ...tradePairs.map((pair) => ({ value: pair, label: pair })),
                ]}
              />
              <FilterSelect
                label="Filter trades by result"
                value={tradeFilters.result}
                onChange={(value) => setTradeFilters((prev) => ({ ...prev, result: value }))}
                options={[
                  { value: 'all', label: 'All results' },
                  { value: 'win', label: 'Wins' },
                  { value: 'loss', label: 'Losses' },
                  { value: 'breakeven', label: 'Breakeven' },
                ]}
              />
              <FilterSelect
                label="Filter trades by direction"
                value={tradeFilters.direction}
                onChange={(value) => setTradeFilters((prev) => ({ ...prev, direction: value }))}
                options={[
                  { value: 'all', label: 'Long & Short' },
                  { value: 'long', label: 'Long' },
                  { value: 'short', label: 'Short' },
                ]}
              />
              {tradeFiltersActive && (
                <button type="button" className="btn btn-ghost btn-xs filter-clear" onClick={clearTradeFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
              <span className="filter-count">
                Showing <strong className="mono">{filteredTrades.length}</strong> of{' '}
                <strong className="mono">{trades.length}</strong> trades
              </span>
            </div>

            <div className="table-card card">
              {filteredTrades.length === 0 ? (
                <div className="inline-empty">
                  <span className="empty-icon empty-icon-sm">
                    <Search size={20} />
                  </span>
                  <strong>No trades match these filters</strong>
                  <span>Try a different pair, result or search term.</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={clearTradeFilters}>
                    <RotateCcw size={14} /> Clear filters
                  </button>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table trades-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Pair</th>
                        <th>Direction</th>
                        <th className="num">Entry</th>
                        <th className="num">Exit</th>
                        <th className="num">SL / TP (pips)</th>
                        <th className="num">R:R</th>
                        <th className="num">P&amp;L ($ and %)</th>
                        <th>Session tag</th>
                        <th aria-label="Open details" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTrades.map((trade) => {
                        const tradeMeta = getSymbolMeta(trade.symbol);
                        return (
                          <tr
                            key={trade.id}
                            className="clickable-row"
                            tabIndex={0}
                            onClick={() => setSelectedTradeId(trade.id)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                setSelectedTradeId(trade.id);
                              }
                            }}
                            aria-label={`Open details for ${trade.symbol} ${trade.direction} trade on ${fmtDate(trade.exitTime)}`}
                          >
                            <td>
                              <div className="cell-stack">
                                <strong className="cell-date">{fmtDate(trade.exitTime)}</strong>
                                <span className="mono cell-muted">{fmtTime(trade.exitTime)}</span>
                              </div>
                            </td>
                            <td>
                              <div className="cell-stack">
                                <strong className="mono">{trade.symbol}</strong>
                                <span className="cell-muted">{tradeMeta.kind} · {trade.timeframe}</span>
                              </div>
                            </td>
                            <td>
                              <DirectionBadge direction={trade.direction} subtle />
                            </td>
                            <td className="num mono">{fmtPrice(trade.entryPrice, tradeMeta)}</td>
                            <td className="num mono">{fmtPrice(trade.exitPrice, tradeMeta)}</td>
                            <td className="num mono">
                              <span className="cell-muted">{fmtPips(trade.slPips)}</span>
                              <span className="slash">/</span>
                              <span>{fmtPips(trade.tpPips)}</span>
                            </td>
                            <td className="num mono">1 : {fmtNumber(trade.rr, 2)}</td>
                            <td className="num">
                              <div className="cell-stack cell-stack-end">
                                <strong className={`mono ${pnlClass(trade.pnl)}`}>{fmtSignedUsd(trade.pnl)}</strong>
                                <span className={`mono cell-muted ${pnlClass(trade.pnl)}`}>{fmtPct(trade.pnlPct)}</span>
                              </div>
                            </td>
                            <td>
                              <span className="session-tag-pill" title={trade.sessionTag}>
                                {trade.sessionTag || 'Untagged'}
                              </span>
                            </td>
                            <td className="row-chevron">
                              <ChevronRight size={15} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {view === 'sessions' && sessions.length === 0 && <EmptyState onNavigate={onNavigate} />}

        {view === 'sessions' && sessions.length > 0 && (
          <>
            <div className="filters-bar card">
              <div className="search-shell">
                <Search size={15} className="search-icon" />
                <input
                  type="search"
                  value={sessionFilters.query}
                  onChange={(event) => setSessionFilters((prev) => ({ ...prev, query: event.target.value }))}
                  placeholder="Search session tag, pair or notes…"
                  aria-label="Search sessions"
                />
              </div>
              <FilterSelect
                label="Filter sessions by pair"
                value={sessionFilters.pair}
                onChange={(value) => setSessionFilters((prev) => ({ ...prev, pair: value }))}
                options={[
                  { value: 'all', label: 'All pairs' },
                  ...[...new Set(sessions.map((session) => session.symbol))].sort().map((pair) => ({ value: pair, label: pair })),
                ]}
              />
              <FilterSelect
                label="Filter sessions by status"
                value={sessionFilters.status}
                onChange={(value) => setSessionFilters((prev) => ({ ...prev, status: value }))}
                options={[
                  { value: 'all', label: 'All statuses' },
                  { value: 'active', label: 'Active' },
                  { value: 'completed', label: 'Completed' },
                ]}
              />
              {sessionFiltersActive && (
                <button type="button" className="btn btn-ghost btn-xs filter-clear" onClick={clearSessionFilters}>
                  <RotateCcw size={13} /> Clear
                </button>
              )}
              <span className="filter-count">
                Showing <strong className="mono">{filteredSessions.length}</strong> of{' '}
                <strong className="mono">{sessions.length}</strong> sessions
              </span>
            </div>

            <div className="table-card card">
              {filteredSessions.length === 0 ? (
                <div className="inline-empty">
                  <span className="empty-icon empty-icon-sm">
                    <Search size={20} />
                  </span>
                  <strong>No sessions match these filters</strong>
                  <span>Try another status, pair or search term.</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={clearSessionFilters}>
                    <RotateCcw size={14} /> Clear filters
                  </button>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table sessions-table">
                    <thead>
                      <tr>
                        <th>Session</th>
                        <th>Last activity</th>
                        <th>Instrument</th>
                        <th className="num">Trades</th>
                        <th className="num">Win rate</th>
                        <th className="num">Net P&amp;L</th>
                        <th>Status</th>
                        <th className="actions-col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSessions.map((session) => {
                        const stats = sessionStats.get(session.id) || {
                          count: 0,
                          net: 0,
                          pnlPct: 0,
                          winRate: 0,
                          balance: session.startingBalance,
                          symbols: [],
                        };
                        const isActive = session.id === activeSessionId;
                        const extraSymbols = stats.symbols.filter((item) => item !== session.symbol);
                        return (
                          <tr key={session.id} className={isActive ? 'is-current-session' : ''}>
                            <td>
                              <div className="cell-stack session-cell">
                                <strong className="session-cell-tag">{session.tag}</strong>
                                <span className="cell-muted session-notes-preview">
                                  {session.notes?.trim() || 'No session notes'}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div className="cell-stack">
                                <strong className="cell-date">{fmtDate(session.updatedAt)}</strong>
                                <span className="mono cell-muted">{fmtTime(session.updatedAt)}</span>
                              </div>
                            </td>
                            <td>
                              <div className="cell-stack">
                                <strong className="mono">{session.symbol} · {session.timeframe}</strong>
                                <span className="cell-muted">
                                  {extraSymbols.length > 0 ? `+${extraSymbols.length} more market${extraSymbols.length > 1 ? 's' : ''}` : `Started ${fmtUsd(session.startingBalance)}`}
                                </span>
                              </div>
                            </td>
                            <td className="num mono">{stats.count}</td>
                            <td className="num mono">{stats.count ? `${fmtNumber(stats.winRate, 1)}%` : '—'}</td>
                            <td className="num">
                              <div className="cell-stack cell-stack-end">
                                <strong className={`mono ${pnlClass(stats.net)}`}>{fmtSignedUsd(stats.net)}</strong>
                                <span className={`mono cell-muted ${pnlClass(stats.net)}`}>{stats.count ? fmtPct(stats.pnlPct) : '—'}</span>
                              </div>
                            </td>
                            <td>
                              <span className={`status-pill ${isActive ? 'is-active' : 'is-completed'}`}>
                                <span className="status-dot" /> {isActive ? 'Active' : 'Completed'}
                              </span>
                            </td>
                            <td className="actions-col">
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() => onResumeSession(session.id)}
                                  title={isActive ? 'Open this session in the lab' : 'Resume this session in the lab'}
                                >
                                  {isActive ? <PlayCircle size={14} /> : <RotateCcw size={14} />}
                                  {isActive ? 'Open' : 'Resume'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() => handleExportSession(session)}
                                  title="Export this session's trades to CSV"
                                >
                                  <Download size={14} /> Export
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs btn-icon-danger"
                                  onClick={() => askDeleteSession(session)}
                                  title="Delete this session"
                                >
                                  <Trash2 size={14} /> Delete
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {selectedTrade && (
        <TradeDrawer
          trade={selectedTrade}
          sessions={sessions}
          onClose={() => setSelectedTradeId(null)}
          onDelete={askDeleteTrade}
        />
      )}
    </div>
  );
}
