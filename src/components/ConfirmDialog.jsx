import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';

export default function ConfirmDialog({ options, onCancel }) {
  useEffect(() => {
    if (!options) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [options, onCancel]);

  if (!options) return null;

  return (
    <div className="modal-backdrop confirm-backdrop" role="presentation" onMouseDown={onCancel}>
      <div
        className="confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="confirm-icon">
          <AlertTriangle size={20} />
        </div>
        <h2 id="confirm-title">{options.title || 'Are you sure?'}</h2>
        <p id="confirm-message">{options.message}</p>
        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            {options.cancelLabel || 'Cancel'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const action = options.onConfirm;
              onCancel();
              if (typeof action === 'function') action();
            }}
          >
            {options.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
