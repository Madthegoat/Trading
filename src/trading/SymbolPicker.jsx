import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { CATALOG_MAP, getSymbolMeta, normalizeSymbolInput, searchSymbolCatalog } from './market.js';

const KIND_ORDER = ['Forex', 'Metals', 'Crypto', 'Equity', 'Index'];
const KIND_LABELS = {
  Forex: 'Forex',
  Metals: 'Metals',
  Crypto: 'Crypto',
  Equity: 'Equities',
  Index: 'Indices',
};

export default function SymbolPicker({ open, onClose, currentSymbol, watchlist, customSymbols, onSelect, onToggleStar }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset the search only when the picker opens. Parent re-renders (quotes,
  // toasts) must not clear what the user is typing.
  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const results = useMemo(() => searchSymbolCatalog(query, customSymbols), [query, customSymbols]);

  const normalized = normalizeSymbolInput(query);
  const customSuggestion = useMemo(() => {
    if (!normalized) return null;
    if (results.some((item) => item.symbol === normalized)) return null;
    return getSymbolMeta(normalized);
  }, [normalized, results]);

  const groups = useMemo(() => {
    const byKind = new Map();
    results.forEach((item) => {
      const kind = KIND_ORDER.includes(item.kind) ? item.kind : 'Equity';
      if (!byKind.has(kind)) byKind.set(kind, []);
      byKind.get(kind).push(item);
    });
    const ordered = KIND_ORDER.filter((kind) => byKind.has(kind)).map((kind) => ({
      kind,
      label: KIND_LABELS[kind],
      items: byKind.get(kind),
    }));
    if (customSuggestion) {
      const inCatalog = CATALOG_MAP.has(customSuggestion.symbol);
      ordered.unshift({
        kind: 'Custom',
        label: inCatalog ? 'Suggested symbol' : 'Custom symbol',
        items: [customSuggestion],
        custom: true,
        catalogSuggestion: inCatalog,
      });
    }
    return ordered;
  }, [results, customSuggestion]);

  if (!open) return null;

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const first = customSuggestion || results[0];
    if (first) onSelect(first.symbol);
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal symbol-modal" role="dialog" aria-modal="true" aria-label="Symbol picker">
        <div className="modal-head">
          <div>
            <h2>Choose a market</h2>
            <p>Search Forex, metals, crypto, equities and indices. Type any other symbol to use it directly.</p>
          </div>
          <button type="button" className="modal-close" aria-label="Close symbol picker" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="symbol-search-wrap">
          <div className="search-box">
            <Search size={15} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search: EUR/USD, XAU, BTC, AAPL, custom pair…"
              aria-label="Search symbols"
              spellCheck="false"
              autoComplete="off"
            />
            {query ? (
              <button type="button" className="search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
                <X size={13} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="symbol-list" role="listbox" aria-label="Symbols">
          {groups.length === 0 ? (
            <div className="symbol-empty">No match. Type a full symbol such as EUR/USD or AAPL.</div>
          ) : null}
          {groups.map((group) => (
            <div key={group.kind}>
              <div className="symbol-group-label">{group.label}</div>
              {group.items.map((item) => {
                const starred = watchlist.includes(item.symbol);
                const active = currentSymbol === item.symbol;
                return (
                  <div
                    key={`${group.kind}:${item.symbol}`}
                    role="option"
                    aria-selected={active}
                    tabIndex={0}
                    className={`symbol-row${active ? ' is-active' : ''}${group.custom ? ' is-custom' : ''}`}
                    onClick={() => onSelect(item.symbol)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelect(item.symbol);
                      }
                    }}
                  >
                    <span className="symbol-row-main">
                      <span className="symbol-row-symbol">
                        {item.symbol}
                        {item.kind && item.kind !== 'Forex' && item.kind !== 'Metals' && item.kind !== 'Crypto' ? (
                          <span className="kind-tag">{item.kind}</span>
                        ) : null}
                        {group.custom ? <span className="kind-tag">{group.catalogSuggestion ? 'Match' : 'Custom'}</span> : null}
                      </span>
                      <span className="symbol-row-name">{item.name}</span>
                    </span>
                    {active ? <Check size={14} className="symbol-check" aria-hidden="true" /> : null}
                    <button
                      type="button"
                      className={`star-btn${starred ? ' is-starred' : ''}`}
                      aria-label={starred ? `Remove ${item.symbol} from watchlist` : `Add ${item.symbol} to watchlist`}
                      aria-pressed={starred}
                      title={starred ? 'In watchlist' : 'Add to watchlist'}
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleStar(item.symbol);
                      }}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      {starred ? <Star size={14} fill="currentColor" /> : <Plus size={15} />}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="modal-foot">
          <span>Press Enter to use the first result.</span>
          <span>{watchlist.length} in watchlist</span>
        </div>
      </div>
    </div>
  );
}
