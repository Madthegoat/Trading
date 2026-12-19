import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { localDateKey } from '../../utils/analytics.js';
import { fmtNumber, fmtSignedUsd, fmtUsd } from '../../utils/format.js';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function shortPnl(value) {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString('en-US');
  if (rounded > 0) return `+$${abs}`;
  if (rounded < 0) return `-$${abs}`;
  return '$0';
}

function tradeLabel(count) {
  return `${count} ${count === 1 ? 'trade' : 'trades'}`;
}

export default function PnlCalendar({ trades }) {
  const latestTrade = useMemo(() => {
    if (!trades?.length) return new Date();
    let best = trades[0];
    trades.forEach((trade) => {
      if (new Date(trade.exitTime).getTime() > new Date(best.exitTime).getTime()) best = trade;
    });
    return new Date(best.exitTime);
  }, [trades]);

  const [monthCursor, setMonthCursor] = useState(() => new Date(latestTrade.getFullYear(), latestTrade.getMonth(), 1));
  const today = new Date();

  const daily = useMemo(() => {
    const map = new Map();
    (trades || []).forEach((trade) => {
      const key = localDateKey(trade.exitTime);
      if (!map.has(key)) map.set(key, { pnl: 0, count: 0, wins: 0, losses: 0 });
      const entry = map.get(key);
      entry.pnl += Number(trade.pnl) || 0;
      entry.count += 1;
      if (trade.outcome === 'win' || (trade.outcome == null && trade.pnl > 0.005)) entry.wins += 1;
      else if (trade.outcome === 'loss' || (trade.outcome == null && trade.pnl < -0.005)) entry.losses += 1;
    });
    return map;
  }, [trades]);

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

  const cells = [];
  for (let i = 0; i < totalCells; i += 1) {
    const day = i - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) {
      cells.push(null);
      continue;
    }
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    cells.push({ day, key, data: daily.get(key) || null });
  }

  let monthTotal = 0;
  let monthCount = 0;
  let maxAbs = 1;
  cells.forEach((cell) => {
    if (!cell?.data) return;
    monthTotal += cell.data.pnl;
    monthCount += cell.data.count;
    maxAbs = Math.max(maxAbs, Math.abs(cell.data.pnl));
  });

  const latestKey = `${latestTrade.getFullYear()}-${latestTrade.getMonth()}`;
  const cursorKey = `${year}-${month}`;
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();

  const moveMonth = (delta) => setMonthCursor(new Date(year, month + delta, 1));

  return (
    <section className="card calendar-card" aria-label="Monthly profit and loss calendar">
      <div className="card-head calendar-head">
        <div>
          <span className="eyebrow">Daily performance</span>
          <h2>Monthly P&amp;L calendar</h2>
        </div>
        <div className="calendar-nav">
          <button type="button" className="icon-btn" onClick={() => moveMonth(-1)} aria-label="Previous month" title="Previous month">
            <ChevronLeft size={16} />
          </button>
          <strong className="calendar-month">{MONTHS[month]} {year}</strong>
          <button type="button" className="icon-btn" onClick={() => moveMonth(1)} aria-label="Next month" title="Next month">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="calendar-summary">
        <div>
          <span>Month P&amp;L</span>
          <strong className={`mono ${monthTotal > 0 ? 'is-positive' : monthTotal < 0 ? 'is-negative' : ''}`}>
            {monthCount > 0 ? fmtSignedUsd(monthTotal) : '$0.00'}
          </strong>
        </div>
        <div>
          <span>Trades closed</span>
          <strong className="mono">{monthCount}</strong>
        </div>
        <div>
          <span>Trading days</span>
          <strong className="mono">{cells.filter((cell) => cell?.data).length}</strong>
        </div>
        {cursorKey !== latestKey && (
          <button
            type="button"
            className="btn btn-ghost btn-xs calendar-latest-btn"
            onClick={() => setMonthCursor(new Date(latestTrade.getFullYear(), latestTrade.getMonth(), 1))}
          >
            Latest activity
          </button>
        )}
      </div>

      <div className="calendar-scroll">
        <div className="calendar-inner">
          <div className="calendar-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => (
              <span key={day}>{day}</span>
            ))}
          </div>

          <div className="calendar-grid">
            {cells.map((cell, index) => {
              if (!cell) return <div key={`blank-${index}`} className="cal-cell is-blank" aria-hidden="true" />;

              const isToday = isCurrentMonth && cell.day === today.getDate();
              if (!cell.data) {
                return (
                  <div key={cell.key} className={`cal-cell is-empty ${isToday ? 'is-today' : ''}`} data-date={cell.key}>
                    <span className="cal-day-num">{cell.day}</span>
                  </div>
                );
              }

              const { pnl, count, wins, losses } = cell.data;
              const isWin = pnl > 0.005;
              const isLoss = pnl < -0.005;
              const strength = Math.min(1, Math.max(0.2, Math.abs(pnl) / maxAbs));

              let style;
              let tone;
              if (isWin) {
                const alpha = 0.12 + strength * 0.88;
                style = {
                  background: `rgba(255,255,255,${alpha.toFixed(3)})`,
                  color: alpha > 0.55 ? '#000000' : '#ffffff',
                  borderColor: 'transparent',
                };
                tone = 'is-win';
              } else if (isLoss) {
                const line = (0.11 + strength * 0.24).toFixed(3);
                const edge = (0.1 + strength * 0.24).toFixed(3);
                style = {
                  background: `repeating-linear-gradient(135deg, rgba(255,255,255,${line}) 0px, rgba(255,255,255,${line}) 1.5px, rgba(255,255,255,0.025) 1.5px, rgba(255,255,255,0.025) 7px), #0b0b0b`,
                  borderColor: `rgba(255,255,255,${edge})`,
                  color: '#f1f1f1',
                };
                tone = 'is-loss';
              } else {
                style = { background: '#1a1a1a', borderColor: '#343434', color: '#e5e5e5' };
                tone = 'is-flat';
              }

              const title = `${cell.day} ${MONTHS[month]} ${year} · ${fmtSignedUsd(pnl)} · ${tradeLabel(count)} (${wins}W / ${losses}L)`;

              return (
                <div
                  key={cell.key}
                  className={`cal-cell has-trades ${tone} ${isToday ? 'is-today' : ''}`}
                  style={style}
                  data-date={cell.key}
                  title={title}
                >
                  <span className="cal-day-num">{cell.day}</span>
                  <span className="cal-day-pnl mono">{shortPnl(pnl)}</span>
                  <span className="cal-day-count">{tradeLabel(count)}</span>
                </div>
              );
            })}
          </div>

          {monthCount === 0 && (
            <p className="calendar-empty-note">No trades closed in {MONTHS[month]} {year}. Use the arrows to review another month.</p>
          )}
        </div>
      </div>

      <div className="calendar-legend" aria-label="Calendar legend">
        <span className="legend-item">
          <i className="swatch swatch-win" /> Winners
        </span>
        <span className="legend-item">
          <i className="swatch swatch-loss" /> Losers
        </span>
        <span className="legend-item">
          <i className="swatch swatch-flat" /> Breakeven
        </span>
        <span className="legend-item legend-scale">
          Intensity = day P&amp;L
          <i className="swatch-scale" />
        </span>
      </div>
    </section>
  );
}
