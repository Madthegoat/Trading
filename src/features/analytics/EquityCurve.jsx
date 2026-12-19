import { useMemo, useState } from 'react';
import { fmtDate, fmtNumber, fmtSignedUsd, fmtUsd } from '../../utils/format.js';

const W = 900;
const H = 300;
const M = { top: 22, right: 22, bottom: 36, left: 64 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function niceStep(range, target) {
  if (!(range > 0)) return 1;
  const raw = range / Math.max(1, target);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  let nice;
  if (normalized <= 1) nice = 1;
  else if (normalized <= 2) nice = 2;
  else if (normalized <= 2.5) nice = 2.5;
  else if (normalized <= 5) nice = 5;
  else nice = 10;
  return nice * magnitude;
}

function axisMoney(value) {
  return `$${Math.round(value).toLocaleString('en-US')}`;
}

function xAxisLabel(timestamp, spanDays) {
  const date = new Date(timestamp);
  if (spanDays > 320) return `${MONTHS[date.getMonth()]} '${String(date.getFullYear()).slice(2)}`;
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export default function EquityCurve({ analytics, baseline }) {
  const [hoverIndex, setHoverIndex] = useState(null);
  const { equity } = analytics;

  const chart = useMemo(() => {
    const values = equity.map((point) => point.value);
    const dataMin = Math.min(...values, baseline);
    const dataMax = Math.max(...values, baseline);
    const step = niceStep((dataMax - dataMin) * 1.15 || baseline * 0.05, 4);
    const yMin = Math.floor((dataMin - step * 0.35) / step) * step;
    const yMax = Math.ceil((dataMax + step * 0.35) / step) * step;
    const yTicks = [];
    for (let value = yMin; value <= yMax + step * 0.01; value += step) {
      yTicks.push(Number(value.toFixed(6)));
    }

    const count = equity.length;
    const xFor = (index) => M.left + (count <= 1 ? 0.5 : index / (count - 1)) * PLOT_W;
    const yFor = (value) => M.top + ((yMax - value) / (yMax - yMin)) * PLOT_H;

    const points = equity.map((point, index) => ({
      ...point,
      x: xFor(index),
      y: yFor(point.value),
    }));

    const linePath = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
    const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(2)},${(M.top + PLOT_H).toFixed(2)} L${points[0].x.toFixed(2)},${(M.top + PLOT_H).toFixed(2)} Z`;

    const firstMs = new Date(equity[0].date).getTime();
    const lastMs = new Date(equity[count - 1].date).getTime();
    const spanDays = Math.max(0, (lastMs - firstMs) / 86400000);
    const tickCount = Math.min(5, count);
    const tickIndexes = [];
    for (let i = 0; i < tickCount; i += 1) {
      const index = tickCount === 1 ? 0 : Math.round((i * (count - 1)) / (tickCount - 1));
      if (!tickIndexes.includes(index)) tickIndexes.push(index);
    }
    const xTicks = tickIndexes.map((index) => ({
      index,
      x: xFor(index),
      label: xAxisLabel(equity[index].date, spanDays),
      anchor: index === 0 ? 'start' : index === count - 1 ? 'end' : 'middle',
    }));

    return { points, linePath, areaPath, yTicks, yFor, xTicks, yMin, yMax };
  }, [equity, baseline]);

  const hoverPoint = hoverIndex != null ? chart.points[hoverIndex] : null;

  const handleMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const viewX = ((event.clientX - rect.left) / rect.width) * W;
    const ratio = Math.min(1, Math.max(0, (viewX - M.left) / PLOT_W));
    setHoverIndex(Math.round(ratio * (chart.points.length - 1)));
  };

  return (
    <section className="card equity-card" aria-label="Equity curve">
      <div className="card-head">
        <div>
          <span className="eyebrow">Growth of capital</span>
          <h2>Equity curve</h2>
        </div>
        <div className="card-head-meta">
          <span>Starting capital</span>
          <strong className="mono">{fmtUsd(baseline)}</strong>
        </div>
      </div>

      <div className="equity-chart-wrap">
        <svg
          className="equity-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Equity curve from ${fmtUsd(chart.points[0].value)} to ${fmtUsd(chart.points[chart.points.length - 1].value)} across ${analytics.count} trades`}
          onPointerMove={handleMove}
          onPointerLeave={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="65%" stopColor="#ffffff" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          {chart.yTicks.map((value) => {
            const y = Math.round(chart.yFor(value)) + 0.5;
            return (
              <g key={value}>
                <line x1={M.left} x2={M.left + PLOT_W} y1={y} y2={y} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                <text x={M.left - 12} y={y} fill="rgba(255,255,255,0.42)" fontSize="10.5" fontFamily="JetBrains Mono Variable, monospace" textAnchor="end" dominantBaseline="middle">
                  {axisMoney(value)}
                </text>
              </g>
            );
          })}

          <line
            x1={M.left}
            x2={M.left + PLOT_W}
            y1={chart.yFor(baseline)}
            y2={chart.yFor(baseline)}
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="1"
            strokeDasharray="3 5"
          />

          {chart.xTicks.map((tick) => (
            <g key={tick.index}>
              <line x1={tick.x} x2={tick.x} y1={M.top + PLOT_H} y2={M.top + PLOT_H + 5} stroke="rgba(255,255,255,0.2)" strokeWidth="1" />
              <text
                x={tick.x}
                y={M.top + PLOT_H + 22}
                fill="rgba(255,255,255,0.42)"
                fontSize="10.5"
                fontFamily="JetBrains Mono Variable, monospace"
                textAnchor={tick.anchor}
              >
                {tick.label}
              </text>
            </g>
          ))}

          <path d={chart.areaPath} fill="url(#equityFill)" />
          <path
            d={chart.linePath}
            fill="none"
            stroke="#ffffff"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ filter: 'drop-shadow(0 0 6px rgba(255,255,255,0.38))' }}
          />

          <circle cx={chart.points[chart.points.length - 1].x} cy={chart.points[chart.points.length - 1].y} r="3.4" fill="#ffffff" style={{ filter: 'drop-shadow(0 0 6px rgba(255,255,255,0.85))' }} />

          {hoverPoint && (
            <g>
              <line x1={hoverPoint.x} x2={hoverPoint.x} y1={M.top} y2={M.top + PLOT_H} stroke="rgba(255,255,255,0.3)" strokeWidth="1" strokeDasharray="3 4" />
              <line x1={M.left} x2={M.left + PLOT_W} y1={hoverPoint.y} y2={hoverPoint.y} stroke="rgba(255,255,255,0.16)" strokeWidth="1" strokeDasharray="3 4" />
              <circle cx={hoverPoint.x} cy={hoverPoint.y} r="5.5" fill="#000000" stroke="#ffffff" strokeWidth="2" style={{ filter: 'drop-shadow(0 0 7px rgba(255,255,255,0.7))' }} />
            </g>
          )}

          <rect x={M.left} y={M.top} width={PLOT_W} height={PLOT_H} fill="transparent" />
        </svg>

        {hoverPoint && (
          <div
            className={`equity-tooltip ${hoverIndex > chart.points.length * 0.64 ? 'align-right' : ''}`}
            style={{ left: `${(hoverPoint.x / W) * 100}%`, top: `${(hoverPoint.y / H) * 100}%` }}
          >
            <span className="tooltip-date mono">{fmtDate(hoverPoint.date)}</span>
            <strong className="mono">{fmtUsd(hoverPoint.value)}</strong>
            <span className="tooltip-sub">
              {hoverPoint.trade
                ? `${hoverPoint.label} · ${hoverPoint.trade.symbol} ${hoverPoint.trade.direction === 'long' ? 'Long' : 'Short'} · ${fmtSignedUsd(hoverPoint.cumulativePnl)} total`
                : 'Starting capital'}
            </span>
          </div>
        )}
      </div>

      <div className="equity-stats">
        <div>
          <span>Starting capital</span>
          <strong className="mono">{fmtUsd(baseline)}</strong>
        </div>
        <div>
          <span>Peak equity</span>
          <strong className="mono">{fmtUsd(analytics.peakEquity)}</strong>
        </div>
        <div>
          <span>Current equity</span>
          <strong className="mono">{fmtUsd(analytics.currentEquity)}</strong>
        </div>
        <div>
          <span>Max drawdown</span>
          <strong className="mono is-negative">-{fmtNumber(analytics.maxDrawdownPct, 2)}%</strong>
        </div>
      </div>
    </section>
  );
}
