import { useEffect, useRef, useState } from 'react';
import { Database, FileText, Loader2, Trash2, Upload, X } from 'lucide-react';
import { fmtDate, fmtDateTime, fmtNumber } from '../utils/format.js';
import { deleteCsvDataset, formatBaseInterval, parseCsvText, saveCsvDataset } from './csvEngine.js';

export default function CsvImportModal({ open, onClose, symbol, meta, onImported, onCleared }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return undefined;
    setBusy(false);
    setError('');
    setDragActive(false);
    const onKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, symbol]);

  if (!open) return null;

  const handleFile = async (file) => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const text = await file.text();
      const parsed = parseCsvText(text);
      const saved = await saveCsvDataset(symbol, parsed, file.name);
      setBusy(false);
      onImported?.(saved);
    } catch (err) {
      setBusy(false);
      setError(err?.message || 'Could not read this CSV file.');
    }
  };

  const handleClear = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteCsvDataset(symbol);
      setBusy(false);
      onCleared?.();
    } catch (err) {
      setBusy(false);
      setError(err?.message || 'Could not clear the CSV data.');
    }
  };

  const openPicker = () => {
    if (busy) return;
    inputRef.current?.click();
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal csv-modal" role="dialog" aria-modal="true" aria-label="CSV backtesting data">
        <div className="modal-head">
          <div>
            <h2>CSV Backtesting Data</h2>
            <p>
              Import 1-minute OHLC candles for {symbol}. Higher timeframes are resampled offline from this base data,
              so you can replay years of history without API limits.
            </p>
          </div>
          <button type="button" className="modal-close" aria-label="Close CSV import" onClick={onClose} disabled={busy}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {meta ? (
            <div className="csv-current">
              <div className="csv-current-head">
                <span className="csv-current-icon">
                  <Database size={14} />
                </span>
                <span className="csv-current-title">
                  <strong>CSV (LOCAL) · {symbol}</strong>
                  <em>
                    {meta.fileName || 'Imported CSV'} · stored in IndexedDB
                  </em>
                </span>
              </div>
              <div className="csv-meta-grid">
                <div>
                  <span>Base bars</span>
                  <b>{fmtNumber(meta.count, 0)}</b>
                </div>
                <div>
                  <span>Base interval</span>
                  <b>{formatBaseInterval(meta.baseMs)}</b>
                </div>
                <div>
                  <span>From</span>
                  <b>{fmtDate(meta.startMs)}</b>
                </div>
                <div>
                  <span>To</span>
                  <b>{fmtDate(meta.endMs)}</b>
                </div>
              </div>
              <p className="csv-current-note">Imported {fmtDateTime(meta.importedAt)}</p>
            </div>
          ) : null}

          <div
            className={`csv-dropzone${dragActive ? ' is-dragging' : ''}${busy ? ' is-busy' : ''}`}
            role="button"
            tabIndex={0}
            aria-label="Choose or drop a CSV file"
            onClick={openPicker}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openPicker();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragActive(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              const file = event.dataTransfer?.files?.[0];
              if (file) handleFile(file);
            }}
          >
            {busy ? (
              <Loader2 size={24} className="spin csv-dropzone-icon" />
            ) : (
              <Upload size={24} className="csv-dropzone-icon" />
            )}
            <strong>{busy ? 'Reading and saving CSV…' : meta ? 'Drop a CSV file here to replace' : 'Drop a CSV file here or click to browse'}</strong>
            <span>
              Columns are detected automatically: date/time, open, high, low, close, volume. Works with Dukascopy,
              HistData, TradingView and generic exports (comma, semicolon or tab separated).
            </span>
          </div>

          <input
            ref={inputRef}
            className="csv-file-input"
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) handleFile(file);
            }}
          />

          {error ? (
            <div className="csv-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="csv-modal-actions">
            <span className="csv-modal-hint">
              <FileText size={12} /> Backtest mode only · Live mode keeps the Twelve Data WebSocket
            </span>
            {meta ? (
              <button type="button" className="btn btn-ghost btn-sm csv-clear-btn" onClick={handleClear} disabled={busy}>
                <Trash2 size={13} /> Clear CSV
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
