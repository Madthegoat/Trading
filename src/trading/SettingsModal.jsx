import { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, LogOut, UserRound, X } from 'lucide-react';
import { getApiKey, getStoredApiKey, hasCustomApiKey, saveStoredApiKey } from './marketData.js';

export default function SettingsModal({ open, onClose, onSaved, user, onSignOut }) {
  const [value, setValue] = useState('');
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState('');
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Reset the form only when the modal opens, so background updates do not
  // wipe a key the user is typing.
  useEffect(() => {
    if (!open) return undefined;
    setValue(getStoredApiKey());
    setReveal(false);
    setError('');
    const onKey = (event) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const effectiveKey = getApiKey();
  const custom = hasCustomApiKey();

  const save = (nextKey, message) => {
    saveStoredApiKey(nextKey);
    onSaved(message);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const clean = value.trim();
    if (!clean) {
      setError('Paste a key first, or choose "Use config key".');
      return;
    }
    if (/\s/.test(clean)) {
      setError('A key cannot contain spaces.');
      return;
    }
    save(clean, 'API key saved. Data will reload with your key.');
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal settings-modal" role="dialog" aria-modal="true" aria-label="API settings">
        <div className="modal-head">
          <div>
            <h2>Data settings</h2>
            <p>Market data comes from Twelve Data. Use the key in the config file, or paste your own key here.</p>
          </div>
          <button type="button" className="modal-close" aria-label="Close settings" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {user ? (
            <div className="account-row">
              <span className="account-avatar">
                <UserRound size={15} />
              </span>
              <span className="account-info">
                <strong>{user.name || user.email}</strong>
                <em>{user.email}</em>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  onClose();
                  onSignOut?.();
                }}
              >
                <LogOut size={13} /> Sign out
              </button>
            </div>
          ) : null}

          <div className={`key-status${effectiveKey ? ' is-ok' : ' is-missing'}`}>
            <span className="key-status-icon">
              {effectiveKey ? <Check size={14} /> : <KeyRound size={14} />}
            </span>
            <span>
              <strong>{effectiveKey ? 'API key is set' : 'No API key is set'}</strong>
              <span>
                {effectiveKey
                  ? custom
                    ? 'Source: your saved key in this browser.'
                    : 'Source: TWELVE_DATA_API_KEY in src/trading/config.js.'
                  : 'Add TWELVE_DATA_API_KEY in src/trading/config.js or paste a key below.'}
              </span>
            </span>
          </div>

          <form onSubmit={handleSubmit}>
            <label className="settings-label" htmlFor="td-key">
              Twelve Data API key
            </label>
            <div className="key-input-row">
              <div className="key-input-wrap">
                <input
                  id="td-key"
                  type={reveal ? 'text' : 'password'}
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    setError('');
                  }}
                  placeholder={custom ? 'Saved key is hidden. Paste a new key to replace it.' : 'Paste your key here'}
                  autoComplete="off"
                  spellCheck="false"
                />
                <button
                  type="button"
                  className="key-reveal"
                  aria-label={reveal ? 'Hide key' : 'Show key'}
                  onClick={() => setReveal((v) => !v)}
                >
                  {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            {error ? <div className="settings-error">{error}</div> : null}

            <div className="settings-actions">
              <button type="submit" className="btn btn-primary">
                Save key
              </button>
              {custom ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => save('', 'Saved key removed. Using the key in config.js.')}
                >
                  Use config key
                </button>
              ) : null}
            </div>
          </form>

          <div className="settings-note">
            <p>
              Create a free key at <span className="mono">twelvedata.com</span>. The free plan allows 8 credits per
              minute. One quote costs one credit per symbol. This app spaces and queues requests to stay inside that
              limit.
            </p>
            <p>Your key stays in this browser. It is never sent anywhere except Twelve Data.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
