import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Crosshair,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import {
  fmtNumber,
  fmtPct,
  fmtPips,
  fmtPrice,
  fmtSignedUsd,
  fmtTime,
  fmtUsd,
} from '../utils/format.js';
import { INDICATOR_META, RR_PRESETS } from './config.js';
import { getSymbolMeta, pipsText } from './market.js';

function Swatch({ kind, color }) {
  if (kind === 'bars') {
    return (
      <span className="indicator-swatch swatch-bars" style={{ color }} aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    );
  }
  if (kind === 'dot') {
    return <span className="indicator-swatch swatch-dot" style={{ background: color }} aria-hidden="true" />;
  }
  return (
    <span
      className={`indicator-swatch swatch-line${kind === 'dashed' ? ' is-dashed' : ''}`}
      style={{ background: kind === 'dashed' ? undefined : color, color }}
      aria-hidden="true"
    />
  );
}

export default function RightSidebar({
  watchlist,
  quotes,
  activeSymbol,
  quotesError,
  quotesLoading,
  quotesUpdatedAt,
  onSelectSymbol,
  onRemoveFromWatchlist,
  onOpenPicker,
  onRetryQuotes,
  indicators,
  onToggleIndicator,
  symbolMeta,
  currentPrice,
  mode,
  balance,
  onBalanceChange,
  riskPct,
  onRiskPctChange,
  riskMode,
  onRiskModeChange,
  fixedRiskUsd,
  onFixedRiskUsdChange,
  rr,
  onRrChange,
  direction,
  onDirectionChange,
  slPips,
  onSlPipsChange,
  setup,
  setupLong,
  setupShort,
  positionTool,
  paperTrade,
  openPnl,
  onOpenTrade,
  onCloseTrade,
}) {
  const [filter, setFilter] = useState('all');
  const [customRr, setCustomRr] = useState('');
  const isPresetRr = RR_PRESETS.includes(Number(rr));

  useEffect(() => {
    setCustomRr('');
  }, [positionTool?.rr, positionTool?.entryPrice, positionTool?.stopLoss, positionTool?.direction]);

  const rows = useMemo(() => {
    const mapped = watchlist.map((symbol) => {
      const quote = quotes[symbol];
      const meta = getSymbolMeta(symbol);
      return { symbol, quote, meta, pct: Number.isFinite(quote?.percentChange) ? quote.percentChange : null };
    });
    if (filter === 'gainers') return mapped.filter((row) => row.pct != null && row.pct > 0).sort((a, b) => b.pct - a.pct);
    if (filter === 'losers') return mapped.filter((row) => row.pct != null && row.pct < 0).sort((a, b) => a.pct - b.pct);
    return mapped;
  }, [watchlist, quotes, filter]);

  const isLong = direction === 'long';
  const sideLabel = isLong ? 'LONG' : 'SHORT';

  return (
    <>
      {/* ---------------------------- Watchlist --------------------------- */}
      <section className="panel-section" aria-label="Watchlist">
        <div className="panel-head">
          <span className="panel-title">
            <Star size={13} strokeWidth={2} /> Watchlist
          </span>
          <span className="panel-head-right">
            <span className="panel-meta">
              {quotesLoading ? 'Updating…' : quotesUpdatedAt ? `Updated ${fmtTime(quotesUpdatedAt)}` : 'Daily change'}
            </span>
            <button type="button" className="panel-icon-btn" aria-label="Add symbol to watchlist" title="Add a symbol" onClick={onOpenPicker}>
              <Plus size={14} />
            </button>
          </span>
        </div>

        <div className="watch-filters" role="group" aria-label="Watchlist filter">
          {[
            { id: 'all', label: 'All' },
            { id: 'gainers', label: 'Gainers' },
            { id: 'losers', label: 'Losers' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              className={`watch-filter-btn${filter === item.id ? ' is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {quotesError ? (
          <div className="inline-error" role="alert">
            <span>{quotesError}</span>
            <button type="button" className="inline-retry" onClick={onRetryQuotes}>
              <RefreshCw size={11} /> Retry
            </button>
          </div>
        ) : null}

        <div className="watch-list">
          {rows.length === 0 ? (
            <div className="empty-note">
              {watchlist.length === 0
                ? 'Your watchlist is empty. Add symbols from the symbol picker.'
                : filter === 'gainers'
                  ? 'No gainers in the watchlist right now.'
                  : 'No losers in the watchlist right now.'}
            </div>
          ) : null}
          {rows.map(({ symbol, quote, meta, pct }) => {
            const active = symbol === activeSymbol;
            const hasQuote = quote && Number.isFinite(quote.price);
            const up = hasQuote && pct != null && pct >= 0;
            return (
              <div key={symbol} className={`watch-row${active ? ' is-active' : ''}`}>
                <button
                  type="button"
                  className="watch-pick"
                  aria-label={`Switch to ${symbol}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelectSymbol(symbol)}
                >
                  <span className="watch-main">
                    <span className="watch-symbol">{symbol}</span>
                    <span className="watch-name">{meta.name}</span>
                  </span>
                  <span className="watch-nums">
                    <span className="watch-price">{hasQuote ? fmtPrice(quote.price, meta) : quotesLoading ? '···' : '—'}</span>
                    <span className={`watch-change ${hasQuote && pct != null ? (up ? 'is-up' : 'is-down') : 'is-flat'}`}>
                      {hasQuote && pct != null ? fmtPct(pct) : '—'}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="watch-remove"
                  aria-label={`Remove ${symbol} from watchlist`}
                  title="Remove from watchlist"
                  onClick={() => onRemoveFromWatchlist(symbol)}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* --------------------------- Indicators --------------------------- */}
      <section className="panel-section" aria-label="Indicators">
        <div className="panel-head">
          <span className="panel-title">
            <SlidersHorizontal size={13} strokeWidth={2} /> Indicators
          </span>
          <span className="panel-meta">Overlays &amp; panes</span>
        </div>
        <div className="indicator-grid">
          {Object.entries(INDICATOR_META).map(([key, meta]) => {
            const on = Boolean(indicators[key]);
            return (
              <button
                key={key}
                type="button"
                className={`indicator-toggle${on ? ' is-active' : ''}`}
                aria-pressed={on}
                onClick={() => onToggleIndicator(key)}
              >
                <Swatch kind={meta.swatch} color={meta.color} />
                <span className="indicator-label">{meta.label}</span>
                <span className="indicator-on">{on ? 'ON' : ''}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* ------------------------ Setup / Order --------------------------- */}
      {mode === 'backtest' ? (
      <section className="panel-section" aria-label="Backtest execution panel">
        <div className="panel-head">
          <span className="panel-title">
            <Crosshair size={13} strokeWidth={2} /> Backtest Execution
          </span>
          <span className="panel-meta">Replay only</span>
        </div>

        {paperTrade ? (
          <div className="active-trade">
            <div className="active-trade-head">
              <span className="active-badge">
                <i /> Open paper trade
              </span>
              <span className={`side-tag side-${paperTrade.direction}`}>{paperTrade.direction === 'long' ? 'LONG' : 'SHORT'}</span>
            </div>
            <div className="active-trade-symbol">
              {paperTrade.symbol}
              <span>
                {paperTrade.timeframe} · {paperTrade.mode === 'backtest' ? 'Backtest' : 'Live'}
              </span>
            </div>
            <div className="active-trade-pnl">
              <span>Unrealized P&amp;L</span>
              <strong className={openPnl && openPnl.pnl < 0 ? 'is-neg' : ''}>
                {openPnl ? fmtSignedUsd(openPnl.pnl) : '—'}
              </strong>
              <em>
                {openPnl
                  ? `${openPnl.pips >= 0 ? '+' : ''}${fmtPips(openPnl.pips)} pips · ${openPnl.rMultiple >= 0 ? '+' : ''}${fmtNumber(openPnl.rMultiple, 2)}R`
                  : 'Waiting for price'}
              </em>
            </div>
            <div className="active-trade-grid">
              <div>
                <span>Entry</span>
                <b>{fmtPrice(paperTrade.entryPrice, symbolMeta)}</b>
              </div>
              <div>
                <span>Size</span>
                <b>{fmtNumber(paperTrade.lots, symbolMeta.lotDecimals)} lots</b>
              </div>
              <div>
                <span>Stop loss</span>
                <b>
                  {fmtPrice(paperTrade.stopLoss, symbolMeta)} <em>{fmtPips(paperTrade.slPips)}p</em>
                </b>
              </div>
              <div>
                <span>Take profit</span>
                <b>
                  {fmtPrice(paperTrade.takeProfit, symbolMeta)} <em>{fmtPips(paperTrade.tpPips)}p</em>
                </b>
              </div>
            </div>
            <div className="active-trade-actions">
              <button type="button" className="btn btn-block btn-sm" onClick={onCloseTrade}>
                Close trade at market
              </button>
              <div className="active-note">Step forward to test the trade. It closes at SL or TP automatically.</div>
            </div>
          </div>
        ) : null}

        <div className="setup-direction dir-toggle" role="group" aria-label="Trade direction">
          <button
            type="button"
            className={isLong ? 'is-active' : ''}
            aria-pressed={isLong}
            onClick={() => onDirectionChange('long')}
          >
            <ArrowUpRight size={13} /> Long
          </button>
          <button
            type="button"
            className={!isLong ? 'is-active' : ''}
            aria-pressed={!isLong}
            onClick={() => onDirectionChange('short')}
          >
            <ArrowDownRight size={13} /> Short
          </button>
        </div>

        <div className="setup-price-row">
          <span>Entry (at market)</span>
          <strong>{currentPrice != null && Number.isFinite(currentPrice) ? fmtPrice(currentPrice, symbolMeta) : '—'}</strong>
        </div>

        {positionTool ? (
          <div className="tool-setup-note">
            Using the selected {positionTool.direction === 'long' ? 'Long' : 'Short'} Position Tool · entry{' '}
            {fmtPrice(positionTool.entryPrice, symbolMeta)} · SL {fmtPrice(positionTool.stopLoss, symbolMeta)} · TP{' '}
            {fmtPrice(positionTool.takeProfit, symbolMeta)}
          </div>
        ) : null}

        <div className="setup-field setup-field-wide">
          <span>Risk-to-Reward ratio</span>
          <div className="rr-row">
            <div className="rr-presets" role="group" aria-label="Risk to reward presets">
              {RR_PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`rr-btn${Number(rr) === value ? ' is-active' : ''}`}
                  aria-pressed={Number(rr) === value}
                  onClick={() => {
                    onRrChange(value);
                    setCustomRr('');
                  }}
                >
                  1:{value}
                </button>
              ))}
            </div>
            <span className="input-wrap rr-custom">
              <input
                type="number"
                min="0.1"
                step="0.1"
                value={isPresetRr && customRr === '' ? '' : rr}
                placeholder="Custom"
                onFocus={(event) => event.target.select()}
                onChange={(event) => {
                  const raw = event.target.value;
                  setCustomRr(raw);
                  const next = Number(raw);
                  if (raw !== '' && Number.isFinite(next) && next > 0 && next <= 100) onRrChange(next);
                }}
                aria-label="Custom risk to reward ratio (reward per one risk)"
              />
              <em className="input-suffix">R</em>
            </span>
          </div>
        </div>

        <div className="setup-grid">
          <label className="setup-field">
            <span>Balance</span>
            <span className="input-wrap">
              <input
                type="number"
                min="1"
                step="100"
                value={balance}
                onFocus={(event) => event.target.select()}
                onChange={(event) => onBalanceChange(Number(event.target.value))}
                aria-label="Account balance in US dollars"
              />
              <em className="input-suffix">USD</em>
            </span>
          </label>
          <label className="setup-field">
            <span>Stop loss</span>
            <span className="input-wrap">
              <input
                type="number"
                min="0.1"
                step="1"
                value={slPips}
                onFocus={(event) => event.target.select()}
                onChange={(event) => onSlPipsChange(Number(event.target.value))}
                aria-label="Stop loss in pips"
              />
              <em className="input-suffix">pips</em>
            </span>
          </label>
        </div>

        <div className="risk-mode-block">
          <div className="risk-mode-head">
            <span>Risk per trade</span>
            <div className="risk-mode-toggle" role="group" aria-label="Risk mode">
              <button
                type="button"
                className={riskMode === 'pct' ? 'is-active' : ''}
                aria-pressed={riskMode === 'pct'}
                onClick={() => onRiskModeChange('pct')}
              >
                Percent
              </button>
              <button
                type="button"
                className={riskMode === 'usd' ? 'is-active' : ''}
                aria-pressed={riskMode === 'usd'}
                onClick={() => onRiskModeChange('usd')}
              >
                Fixed $
              </button>
            </div>
          </div>
          {riskMode === 'pct' ? (
            <label className="setup-field">
              <span className="sr-only">Risk percent per trade</span>
              <span className="input-wrap">
                <input
                  type="number"
                  min="0.1"
                  max="100"
                  step="0.1"
                  value={riskPct}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => onRiskPctChange(Number(event.target.value))}
                  aria-label="Risk percent per trade"
                />
                <em className="input-suffix">%</em>
              </span>
            </label>
          ) : (
            <label className="setup-field">
              <span className="sr-only">Fixed risk in US dollars</span>
              <span className="input-wrap">
                <input
                  type="number"
                  min="1"
                  step="10"
                  value={fixedRiskUsd}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => onFixedRiskUsdChange(Number(event.target.value))}
                  aria-label="Fixed risk in US dollars"
                />
                <em className="input-suffix">USD</em>
              </span>
            </label>
          )}
        </div>

        {setup.valid ? (
          <div className="calc-grid">
            <div className="calc-cell">
              <span>Risk : Reward</span>
              <strong>1 : {fmtNumber(setup.rr, 2)}</strong>
              <em>
                {pipsText(setup.slPips)} SL · {pipsText(setup.tpPips)} TP
              </em>
            </div>
            <div className="calc-cell">
              <span>Risk amount</span>
              <strong>-{fmtUsd(setup.riskAmount)}</strong>
              <em>P&amp;L at stop loss</em>
            </div>
            <div className="calc-cell">
              <span>Reward target</span>
              <strong>+{fmtUsd(setup.rewardAmount)}</strong>
              <em>P&amp;L at take profit</em>
            </div>
            <div className="calc-cell">
              <span>Position size</span>
              <strong>
                {fmtNumber(setup.lots, symbolMeta.lotDecimals)} lots
              </strong>
              <em>
                {fmtNumber(setup.units, setup.units >= 100 ? 0 : 2)} units · {sideLabel}
              </em>
            </div>
          </div>
        ) : (
          <div className="setup-error" role="alert">
            {setup.error}
          </div>
        )}

        {!paperTrade ? (
          <div className="setup-actions setup-actions-split">
            <button
              type="button"
              className={`btn btn-block${isLong ? ' btn-primary' : ''}`}
              disabled={!setupLong.valid}
              onClick={() => onOpenTrade('long')}
            >
              <ArrowUpRight size={15} /> Open Long
            </button>
            <button
              type="button"
              className={`btn btn-block${!isLong ? ' btn-primary' : ''}`}
              disabled={!setupShort.valid}
              onClick={() => onOpenTrade('short')}
            >
              <ArrowDownRight size={15} /> Open Short
            </button>
          </div>
        ) : null}
      </section>
      ) : null}

    </>
  );
}
