import { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  CircleDollarSign,
  Gauge,
  Target,
  TrendingDown,
} from 'lucide-react';
import EquityCurve from './EquityCurve.jsx';
import PnlCalendar from './PnlCalendar.jsx';
import Breakdown from './Breakdown.jsx';
import { computeAnalytics } from '../../utils/analytics.js';
import { fmtNumber, fmtPct, fmtSignedNumber, fmtSignedUsd, fmtUsd } from '../../utils/format.js';

export default function AnalyticsTab({ trades, baseline, onNavigate }) {
  const analytics = useMemo(() => computeAnalytics(trades, baseline), [trades, baseline]);

  if (analytics.count === 0) {
    return (
      <div className="page analytics-page">
        <div className="page-inner">
          <header className="page-head">
            <div>
              <span className="eyebrow">Performance</span>
              <h1>Analytics</h1>
              <p>See how your decisions compound across every session you close.</p>
            </div>
          </header>

          <div className="empty-state card">
            <span className="empty-icon">
              <BarChart3 size={26} />
            </span>
            <h2>Nothing to measure yet</h2>
            <p>
              Close your first paper trade in the Backtest Lab. Your equity curve, monthly P&amp;L calendar and
              pair breakdowns will appear here.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('lab')}>
              Open Backtest Lab <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pnlTone = analytics.totalPnl > 0.005 ? 'is-positive' : analytics.totalPnl < -0.005 ? 'is-negative' : '';
  const profitFactorLabel = Number.isFinite(analytics.profitFactor) ? fmtNumber(analytics.profitFactor, 2) : '∞';

  const kpis = [
    {
      label: 'Net P&L',
      icon: CircleDollarSign,
      value: fmtSignedUsd(analytics.totalPnl),
      sub: `${fmtPct(analytics.netPnlPct)} on ${fmtUsd(baseline)} capital`,
      tone: pnlTone,
    },
    {
      label: 'Win Rate',
      icon: Target,
      value: `${fmtNumber(analytics.winRate, 1)}%`,
      sub: `${analytics.wins.length}W · ${analytics.losses.length}L${
        analytics.breakeven.length ? ` · ${analytics.breakeven.length}BE` : ''
      }`,
      tone: '',
    },
    {
      label: 'Profit Factor',
      icon: Activity,
      value: profitFactorLabel,
      sub: `Wins ${fmtUsd(analytics.grossProfit)} · Losses ${fmtUsd(analytics.grossLoss)}`,
      tone: analytics.profitFactor >= 1 ? 'is-positive' : 'is-negative',
    },
    {
      label: 'Max Drawdown',
      icon: TrendingDown,
      value: `${fmtNumber(analytics.maxDrawdownPct, 2)}%`,
      sub: `Peak-to-trough · ${fmtUsd(analytics.maxDrawdownAbs)}`,
      tone: analytics.maxDrawdownPct > 0 ? 'is-negative' : '',
    },
    {
      label: 'Average R:R',
      icon: Gauge,
      value: `1 : ${fmtNumber(analytics.avgRR, 2)}`,
      sub: `Planned average · ${fmtSignedNumber(analytics.avgRealizedR, 2)}R realized`,
      tone: '',
    },
  ];

  return (
    <div className="page analytics-page">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <span className="eyebrow">Performance</span>
            <h1>Analytics</h1>
            <p>See how your decisions compound across every session you close.</p>
          </div>
          <div className="page-head-actions">
            <span className="pill pill-muted">
              <span className="status-dot" /> All sessions · {analytics.count} {analytics.count === 1 ? 'trade' : 'trades'}
            </span>
          </div>
        </header>

        <div className="kpi-grid">
          {kpis.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="kpi-card card">
                <div className="kpi-top">
                  <span className="kpi-label">{item.label}</span>
                  <span className="kpi-icon">
                    <Icon size={16} />
                  </span>
                </div>
                <div className={`kpi-value mono ${item.tone}`}>{item.value}</div>
                <div className="kpi-sub">{item.sub}</div>
              </div>
            );
          })}
        </div>

        <EquityCurve analytics={analytics} baseline={baseline} />

        <div className="analytics-two-col">
          <PnlCalendar trades={trades} />
          <Breakdown trades={trades} />
        </div>
      </div>
    </div>
  );
}
