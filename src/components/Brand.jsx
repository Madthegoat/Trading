export function BrandMark({ size = 34 }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 64 64" width={size} height={size}>
        <rect width="64" height="64" rx="15" fill="#ffffff" />
        <path
          d="M15 46V20l10.5 12.5L31 24.5l5.5 8L47 20v26"
          fill="none"
          stroke="#000000"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="15" cy="46" r="3.2" fill="#000000" />
        <circle cx="47" cy="46" r="3.2" fill="#000000" />
      </svg>
    </span>
  );
}

export default function Brand({ compact = false, size = 34 }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <BrandMark size={size} />
      {!compact && (
        <div className="brand-copy">
          <span className="brand-name">Matt Backtest</span>
          <span className="brand-sub">Replay · Test · Refine</span>
        </div>
      )}
    </div>
  );
}
