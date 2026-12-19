import { ArrowDownRight, ArrowUpRight, Lock, X } from 'lucide-react';
import {
  fmtNumber,
  fmtPct,
  fmtPips,
  fmtPrice,
  fmtSignedNumber,
  fmtSignedUsd,
  fmtUsd,
} from '../../utils/format.js';

const RISK_PRESETS = [0.25, 0.5, 1, 2];

export default function ExecutionPanel({
  session,
  meta,
  position,
  balance,
  openPnl,
  currentPrice,
  hasLiveKey = true,
  onRiskChange,
  onBuy,
  onSell,
  onClose,
  onNotesChange,
}) {
  const isOpen = Boolean(position);
  const unrealized = openPnl?.pnl ?? 0;
  const equity = balance + unrealized;
  const riskPct = session.riskPct;
  const pnlClass = unrealized >= 0 ? 'is-positive' : 'is-negative';

  return (
    <aside className="exec-panel card" aria-label="Paper execution panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Order ticket</span>
          <h2>Execution</h2>
        </div>
        <span className={`pill pill-small ${hasLiveKey ? 'pill-muted' : 'pill-outline'}`}>
          <span className="status-dot" /> {hasLiveKey ? 'Twelve Data · Live' : 'No API key'}
        </span>
      </div>

      <div className="balance-block">
        <div className="balance-top">
          <span className="eyebrow">Simulated balance</span>
          <span className="balance-account">{session.tag || 'Paper account'}</span>
        </div>
        <div className="balance-value mono">{fmtUsd(balance)}</div>
        <div className="balance-sub">
          <div>
            <span>Equity</span>
            <strong className="mono">{fmtUsd(equity)}</strong>
          </div>
          <div>
            <span>Open P&amp;L</span>
            <strong className={`mono ${pnlClass}`}>{isOpen ? fmtSignedUsd(unrealized) : '$0.00'}</strong>
          </div>
        </div>
      </div>

      <div className="panel-section risk-section">
        <div className="section-row">
          <label htmlFor="risk-range" className="eyebrow">
            Risk per trade
          </label>
          <span className="risk-value mono">{fmtNumber(riskPct, 2)}%</span>
        </div>
        <input
          id="risk-range"
          className="range"
          type="range"
          min="0.1"
          max="5"
          step="0.1"
          value={riskPct}
          onChange={(event) => onRiskChange(Number(event.target.value))}
          disabled={isOpen}
          style={{ '--fill': `${((Number(riskPct) - 0.1) / (5 - 0.1)) * 100}%` }}
        />
        <div className="risk-presets">
          {RISK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={`chip-btn ${Math.abs(Number(riskPct) - preset) < 0.001 ? 'is-active' : ''}`}
              onClick={() => onRiskChange(preset)}
              disabled={isOpen}
            >
              {preset}%
            </button>
          ))}
          <span className="risk-note">
            {isOpen ? (
              <>
                <Lock size={11} /> Locked while a trade is open
              </>
            ) : (
              'Applied to the next trade'
            )}
          </span>
        </div>
      </div>

      <div className="panel-section setup-section">
        <div className="section-row">
          <span className="eyebrow">Trade setup</span>
          {position ? (
            <span className={`direction-badge ${position.direction === 'long' ? 'is-long' : 'is-short'}`}>
              {position.direction === 'long' ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
              {position.direction === 'long' ? 'LONG' : 'SHORT'}
            </span>
          ) : (
            <span className="setup-idle">No open trade</span>
          )}
        </div>

        <div className="level-grid">
          <div className="level-cell">
            <span>Entry</span>
            <strong className="mono">
              {position ? fmtPrice(position.entryPrice, meta) : fmtPrice(currentPrice ?? NaN, meta)}
            </strong>
          </div>
          <div className="level-cell">
            <span>Stop loss</span>
            <strong className="mono">{position ? fmtPrice(position.stopLoss, meta) : '—'}</strong>
          </div>
          <div className="level-cell">
            <span>Take profit</span>
            <strong className="mono">{position ? fmtPrice(position.takeProfit, meta) : '—'}</strong>
          </div>
        </div>

        <div className="metric-list">
          <div className="metric-row">
            <span>Stop loss (pips)</span>
            <strong className="mono">{position ? fmtPips(position.slPips) : '—'}</strong>
          </div>
          <div className="metric-row">
            <span>Take profit (pips)</span>
            <strong className="mono">{position ? fmtPips(position.tpPips) : '—'}</strong>
          </div>
          <div className="metric-row">
            <span>Risk : Reward</span>
            <strong className="mono">{position ? `1 : ${fmtNumber(position.rr, 2)}` : '—'}</strong>
          </div>
          <div className="metric-row metric-row-tall">
            <span>Position size</span>
            <span className="metric-stack">
              <strong className="mono">{position ? `${fmtNumber(position.lots, meta.lotDecimals)} lots` : '—'}</strong>
              {position && (
                <small className="mono">
                  {fmtNumber(position.units, position.units >= 100 ? 0 : 2)} units
                </small>
              )}
            </span>
          </div>
          <div className="metric-row">
            <span>Risk amount</span>
            <strong className="mono">{position ? fmtUsd(position.riskAmount) : '—'}</strong>
          </div>
          <div className="metric-row">
            <span>Reward target</span>
            <strong className="mono is-positive">{position ? fmtUsd(position.rewardAmount) : '—'}</strong>
          </div>
        </div>

        {position ? (
          <div className="open-strip">
            <div>
              <span>Unrealized P&amp;L</span>
              <strong className={`mono ${pnlClass}`}>{fmtSignedUsd(unrealized)}</strong>
            </div>
            <div>
              <span>Open R</span>
              <strong className="mono">{fmtSignedNumber(openPnl?.rMultiple ?? 0, 2)}R</strong>
            </div>
            <div>
              <span>Return</span>
              <strong className="mono">{fmtPct(balance > 0 ? (unrealized / balance) * 100 : 0)}</strong>
            </div>
          </div>
        ) : (
          <p className="setup-helper">
            Pick <strong>Long</strong> or <strong>Short</strong>, then click the chart to place a trade. A
            default 1.2× ATR stop and 2R target are added. Drag any line to adjust it.
          </p>
        )}
        {position && <p className="setup-helper">Drag the ENTRY, TP or SL lines on the chart. Size recalculates to keep risk fixed.</p>}
      </div>

      <div className="trade-actions">
        <div className="trade-actions-row">
          <button type="button" className="btn btn-buy" onClick={onBuy} disabled={isOpen || currentPrice == null}>
            <ArrowUpRight size={17} /> Buy
          </button>
          <button type="button" className="btn btn-sell" onClick={onSell} disabled={isOpen || currentPrice == null}>
            <ArrowDownRight size={17} /> Sell
          </button>
        </div>
        <button type="button" className="btn btn-close-trade" onClick={onClose} disabled={!isOpen}>
          <X size={16} /> Close trade
        </button>
      </div>

      <div className="notes-block">
        <div className="section-row">
          <label htmlFor="session-notes" className="eyebrow">
            Session notes
          </label>
          <span className="notes-count mono">{(session.notes || '').length}/1200</span>
        </div>
        <textarea
          id="session-notes"
          className="notes-area"
          rows={3}
          maxLength={1200}
          value={session.notes || ''}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder="What is the thesis? How was the execution? What will you repeat?"
        />
      </div>
    </aside>
  );
}
