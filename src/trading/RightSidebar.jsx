import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Crosshair,
  History,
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
import { INDICATOR_META } from './config.js';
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
  direction,
  onDirectionChange,
  slPips,
  onSlPipsChange,
  tpPips,
  onTpPipsChange,
  setup,
  paperTrade,
  openPnl,
  onOpenTrade,
  onLogSetup,
  onCloseTrade,
  tradeLog,
}) {
  const [filter, setFilter] = useState('all');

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
      <section className="panel-section" aria-label="Trade setup and order panel">
        <div className="panel-head">
          <span className="panel-title">
            <Crosshair size={13} strokeWidth={2} /> Setup / Order
          </span>
          <span className="panel-meta">{mode === 'backtest' ? 'Replay execution' : 'Live paper'}</span>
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
              {mode === 'backtest' ? (
                <div className="active-note">Replay controls can step forward only while a trade is open.</div>
              ) : (
                <div className="active-note">The trade closes when price touches SL or TP.</div>
              )}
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
            <span>Risk per trade</span>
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
          <label className="setup-field">
            <span>Take profit</span>
            <span className="input-wrap">
              <input
                type="number"
                min="0.1"
                step="1"
                value={tpPips}
                onFocus={(event) => event.target.select()}
                onChange={(event) => onTpPipsChange(Number(event.target.value))}
                aria-label="Take profit in pips"
              />
              <em className="input-suffix">pips</em>
            </span>
          </label>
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
          <div className="setup-actions">
            <button type="button" className="btn btn-primary btn-block" disabled={!setup.valid} onClick={onOpenTrade}>
              {isLong ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
              Open {isLong ? 'Long' : 'Short'} Trade
            </button>
            <button type="button" className="btn btn-block btn-sm" disabled={!setup.valid} onClick={onLogSetup}>
              Log setup
            </button>
          </div>
        ) : null}
      </section>

      {/* ---------------------------- Trade log --------------------------- */}
      <section className="panel-section panel-section-last" aria-label="Trade log">
        <div className="panel-head">
          <span className="panel-title">
            <History size={13} strokeWidth={2} /> Trade Log
          </span>
          <span className="panel-meta">
            {tradeLog.length} {tradeLog.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {tradeLog.length === 0 ? (
          <div className="empty-note">No setups or trades yet. Open a paper trade or log a setup to see it here.</div>
        ) : (
          <div className="trade-log">
            {tradeLog.slice(0, 40).map((item) => {
              const itemMeta = getSymbolMeta(item.symbol);
              if (item.kind === 'setup') {
                return (
                  <div className="log-row" key={item.id}>
                    <div className="log-left">
                      <span className={`log-side side-${item.direction}`}>
                        {item.direction === 'long' ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                      </span>
                      <div className="log-text">
                        <div className="log-symbol">
                          {item.symbol}
                          <span className="log-tag">{item.mode === 'live' ? 'Live' : 'Replay'}</span>
                        </div>
                        <div className="log-sub">
                          Planned {item.direction} · entry {fmtPrice(item.entryPrice, itemMeta)} · {pipsText(item.slPips)} /{' '}
                          {pipsText(item.tpPips)}
                        </div>
                      </div>
                    </div>
                    <div className="log-right">
                      <span className="planned-badge">Plan</span>
                      <em>R:R 1:{fmtNumber(item.rr, 2)}</em>
                    </div>
                  </div>
                );
              }
              const pnl = Number(item.pnl) || 0;
              return (
                <div className="log-row" key={item.id}>
                  <div className="log-left">
                    <span className={`log-side side-${item.direction}`}>
                      {item.direction === 'long' ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                    </span>
                    <div className="log-text">
                      <div className="log-symbol">
                        {item.symbol}
                        <span className="log-tag">{item.mode === 'live' ? 'Live' : 'Replay'}</span>
                        {item.timeframe ? <span className="log-tag">{item.timeframe}</span> : null}
                      </div>
                      <div className="log-sub">
                        {item.reason || 'Closed'} · {fmtPrice(item.entryPrice, itemMeta)} → {fmtPrice(item.exitPrice, itemMeta)}
                      </div>
                    </div>
                  </div>
                  <div className="log-right">
                    <span className={`log-pnl${pnl < 0 ? ' is-neg' : ''}`}>{fmtSignedUsd(pnl)}</span>
                    <em>
                      {item.pips >= 0 ? '+' : ''}
                      {fmtPips(item.pips)} pips
                    </em>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="panel-foot-note">Paper trading only. All fills are simulated.</div>
      </section>
    </>
  );
}
