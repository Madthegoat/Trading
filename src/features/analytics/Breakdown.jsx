import { useMemo } from 'react';
import { groupByPair, groupByWeekday } from '../../utils/analytics.js';
import { fmtNumber, fmtSignedUsd } from '../../utils/format.js';

function BreakdownRow({ group }) {
  const pnlClass = group.pnl > 0.005 ? 'is-positive' : group.pnl < -0.005 ? 'is-negative' : '';
  const label = `${group.key}: ${group.wins} wins, ${group.losses} losses${
    group.breakeven ? `, ${group.breakeven} breakeven` : ''
  }, ${fmtNumber(group.winRate, 0)} percent win rate, net ${fmtSignedUsd(group.pnl)}`;

  return (
    <div className="bd-row">
      <div className="bd-row-top">
        <span className="bd-name mono">{group.key}</span>
        <span className={`bd-pnl mono ${pnlClass}`}>{fmtSignedUsd(group.pnl)}</span>
      </div>
      <div className="bd-bar" role="img" aria-label={label}>
        {group.winPct > 0 && <span className="bd-seg bd-win" style={{ width: `${group.winPct}%` }} />}
        {group.bePct > 0 && <span className="bd-seg bd-be" style={{ width: `${group.bePct}%` }} />}
        {group.lossPct > 0 && <span className="bd-seg bd-loss" style={{ width: `${group.lossPct}%` }} />}
      </div>
      <div className="bd-row-sub">
        <span>
          {group.wins}W · {group.losses}L{group.breakeven ? ` · ${group.breakeven}BE` : ''}
        </span>
        <span>
          {fmtNumber(group.winRate, 0)}% win · {group.count} {group.count === 1 ? 'trade' : 'trades'}
        </span>
      </div>
    </div>
  );
}

export default function Breakdown({ trades }) {
  const pairs = useMemo(() => groupByPair(trades), [trades]);
  const weekdays = useMemo(() => groupByWeekday(trades), [trades]);

  return (
    <section className="card breakdown-card" aria-label="Win and loss breakdown">
      <div className="card-head">
        <div>
          <span className="eyebrow">Where the edge lives</span>
          <h2>Win / Loss breakdown</h2>
        </div>
        <div className="bd-legend">
          <span className="legend-item"><i className="swatch swatch-solid" /> Win</span>
          <span className="legend-item"><i className="swatch swatch-hatch" /> Loss</span>
        </div>
      </div>

      <div className="breakdown-section">
        <div className="bd-section-head">
          <h3>By pair</h3>
          <span>{pairs.length} markets</span>
        </div>
        <div className="bd-list">
          {pairs.map((group) => (
            <BreakdownRow key={group.key} group={group} />
          ))}
        </div>
      </div>

      <div className="breakdown-section">
        <div className="bd-section-head">
          <h3>By day of week</h3>
          <span>Exit day</span>
        </div>
        <div className="bd-list">
          {weekdays.map((group) => (
            <BreakdownRow key={group.key} group={group} />
          ))}
        </div>
      </div>
    </section>
  );
}
