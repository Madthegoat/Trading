import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { SYMBOLS } from '../../services/dataService.js';
import { SUPABASE_PROJECT_REF } from '../../services/supabaseClient.js';
import { fmtDate, fmtNumber, fmtUsd } from '../../utils/format.js';

function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'MB';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function SettingsTab({ user, settings, onSave, onSignOut }) {
  const [form, setForm] = useState({
    defaultBalance: String(settings.defaultBalance),
    defaultRiskPct: String(settings.defaultRiskPct),
  });
  const [pairs, setPairs] = useState(settings.preferredPairs || []);
  const [errors, setErrors] = useState({});

  const savedKey = String(settings.twelveDataApiKey || '').trim();
  const hasKey = savedKey.length > 0;
  const [apiKey, setApiKey] = useState(savedKey);
  const [keyError, setKeyError] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const saveTimerRef = useRef(null);

  useEffect(() => {
    setForm({
      defaultBalance: String(settings.defaultBalance),
      defaultRiskPct: String(settings.defaultRiskPct),
    });
    setPairs(settings.preferredPairs || []);
    setErrors({});
  }, [settings]);

  useEffect(() => {
    setApiKey(savedKey);
    setKeyError('');
  }, [savedKey]);

  useEffect(
    () => () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    },
    [],
  );

  const togglePair = (symbol) => {
    setPairs((prev) => (prev.includes(symbol) ? prev.filter((item) => item !== symbol) : [...prev, symbol]));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const balance = Number(form.defaultBalance);
    const risk = Number(form.defaultRiskPct);
    const nextErrors = {};

    if (!Number.isFinite(balance) || balance < 100) nextErrors.defaultBalance = 'Enter a starting balance of at least $100.';
    else if (balance > 100000000) nextErrors.defaultBalance = 'Keep the starting balance under $100,000,000.';

    if (!Number.isFinite(risk) || risk <= 0 || risk > 10) nextErrors.defaultRiskPct = 'Risk must be between 0.1% and 10%.';

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const orderedPairs = SYMBOLS.map((item) => item.symbol).filter((symbol) => pairs.includes(symbol));
    onSave({
      defaultBalance: Math.round(balance * 100) / 100,
      defaultRiskPct: Math.round(risk * 100) / 100,
      preferredPairs: orderedPairs,
    });
  };

  const draftKey = apiKey.trim();
  const keyDirty = draftKey !== savedKey;

  const handleKeySubmit = (event) => {
    event.preventDefault();
    if (savingKey) return;
    setKeyError('');

    if (keyDirty) {
      if (draftKey.length > 128) {
        setKeyError('That key is too long. Check that you pasted only the API key.');
        return;
      }
      if (draftKey && !/^[A-Za-z0-9_-]+$/.test(draftKey)) {
        setKeyError('Use only letters, numbers, dashes or underscores.');
        return;
      }

      setSavingKey(true);
      if (draftKey) {
        onSave(
          { twelveDataApiKey: draftKey },
          'Twelve Data API key saved. Live API Connected (Twelve Data).',
        );
      } else {
        onSave({ twelveDataApiKey: '' }, 'Twelve Data API key cleared. No API Key Set.');
      }
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => setSavingKey(false), 500);
    }
  };

  return (
    <div className="page settings-page">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <span className="eyebrow">Account</span>
            <h1>Account &amp; Settings</h1>
            <p>Your profile, risk defaults, live market data key and private cloud workspace in one calm place.</p>
          </div>
        </header>

        <div className="settings-layout">
          <div className="settings-col">
            <section className="card settings-card profile-card" aria-label="Profile">
              <div className="profile-row">
                <span className="avatar avatar-lg">{initialsOf(user.name || user.email || '')}</span>
                <div className="profile-copy">
                  <h2>{user.name}</h2>
                  <p className="profile-email">{user.email}</p>
                  <div className="profile-tags">
                    <span className="pill pill-muted pill-small">
                      <span className="status-dot" /> Cloud synced
                    </span>
                    <span className="pill pill-outline pill-small">Private workspace</span>
                  </div>
                </div>
              </div>

              <div className="profile-meta">
                <div>
                  <span>Member since</span>
                  <strong>{fmtDate(user.createdAt)}</strong>
                </div>
                <div>
                  <span>Data storage</span>
                  <strong>Supabase cloud</strong>
                </div>
                <div>
                  <span>Default capital</span>
                  <strong className="mono">{fmtUsd(settings.defaultBalance)}</strong>
                </div>
              </div>

              <button type="button" className="btn btn-secondary profile-signout" onClick={onSignOut}>
                <LogOut size={16} /> Log out
              </button>
            </section>

            <form className="card settings-card" onSubmit={handleSubmit} noValidate aria-label="Trading defaults">
              <div className="settings-card-head">
                <span className="eyebrow">Risk framework</span>
                <h2>Trading defaults</h2>
                <p>These values seed every new session. The active session keeps its own balance and risk.</p>
              </div>

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Default starting balance</span>
                  <span className={`input-shell ${errors.defaultBalance ? 'has-error' : ''}`}>
                    <span className="input-prefix">$</span>
                    <input
                      type="number"
                      min="100"
                      step="100"
                      inputMode="decimal"
                      value={form.defaultBalance}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, defaultBalance: event.target.value }));
                        if (errors.defaultBalance) setErrors((prev) => ({ ...prev, defaultBalance: '' }));
                      }}
                      aria-invalid={Boolean(errors.defaultBalance)}
                    />
                  </span>
                  {errors.defaultBalance ? (
                    <span className="field-error">{errors.defaultBalance}</span>
                  ) : (
                    <span className="field-hint">Paper capital for each new session.</span>
                  )}
                </label>

                <label className="field">
                  <span className="field-label">Default risk per trade</span>
                  <span className={`input-shell ${errors.defaultRiskPct ? 'has-error' : ''}`}>
                    <input
                      type="number"
                      min="0.1"
                      max="10"
                      step="0.1"
                      inputMode="decimal"
                      value={form.defaultRiskPct}
                      onChange={(event) => {
                        setForm((prev) => ({ ...prev, defaultRiskPct: event.target.value }));
                        if (errors.defaultRiskPct) setErrors((prev) => ({ ...prev, defaultRiskPct: '' }));
                      }}
                      aria-invalid={Boolean(errors.defaultRiskPct)}
                    />
                    <span className="input-suffix">%</span>
                  </span>
                  {errors.defaultRiskPct ? (
                    <span className="field-error">{errors.defaultRiskPct}</span>
                  ) : (
                    <span className="field-hint">Between 0.1% and 10% of balance.</span>
                  )}
                </label>
              </div>

              <div className="field">
                <span className="field-label">Preferred pairs</span>
                <p className="field-hint pair-hint">
                  Pinned to the top of the Market menu. <strong className="mono">{pairs.length}</strong> selected.
                </p>
                <div className="pair-chip-grid">
                  {SYMBOLS.map((item) => {
                    const selected = pairs.includes(item.symbol);
                    return (
                      <button
                        key={item.symbol}
                        type="button"
                        className={`pair-chip ${selected ? 'is-selected' : ''}`}
                        onClick={() => togglePair(item.symbol)}
                        aria-pressed={selected}
                      >
                        <span className="pair-chip-check">{selected && <Check size={12} strokeWidth={3} />}</span>
                        <span className="mono">{item.symbol}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="settings-save-row">
                <button type="submit" className="btn btn-primary">
                  <Save size={16} /> Save defaults
                </button>
                <span className="save-note">Default risk is currently {fmtNumber(settings.defaultRiskPct, 2)}%.</span>
              </div>
            </form>
          </div>

          <div className="settings-col">
            <section className="card settings-card api-card" aria-label="API connections">
              <div className="settings-card-head">
                <span className="eyebrow">Integrations</span>
                <h2>API connections</h2>
                <p>Live historical candles come from Twelve Data and your account data stays in Supabase.</p>
              </div>

              <div className={`connection-banner ${hasKey ? 'is-live' : 'is-offline'}`}>
                <span className="connection-icon">
                  <Database size={18} />
                </span>
                <div className="connection-copy">
                  <span className="eyebrow">Connection Status</span>
                  <strong>{hasKey ? 'Live API Connected (Twelve Data)' : 'No API Key Set'}</strong>
                  <span>
                    {hasKey
                      ? 'Candles are requested from Twelve Data /time_series and cached in this browser for instant replay.'
                      : 'Add your Twelve Data API key below to load real historical candles into the Backtest Lab.'}
                  </span>
                </div>
                <span className={`pill pill-small connection-pill ${hasKey ? 'pill-muted' : 'pill-outline'}`}>
                  <span className="status-dot" /> {hasKey ? 'Live' : 'Inactive'}
                </span>
              </div>

              <form className="api-block api-key-form" onSubmit={handleKeySubmit} noValidate aria-label="Twelve Data API key">
                <div className="api-block-head">
                  <h3>Historical market data</h3>
                  <span className="api-tag">Twelve Data</span>
                </div>

                <div className="api-meta-list api-meta-compact">
                  <div>
                    <span>Provider</span>
                    <strong>Twelve Data · /time_series</strong>
                  </div>
                  <div>
                    <span>Replay data</span>
                    <strong>1m · 5m · 15m · 1H · 4H · 1D</strong>
                  </div>
                </div>

                <label className="field" htmlFor="twelve-data-key">
                  <span className="field-label">Twelve Data API key</span>
                  <span className={`input-shell ${keyError ? 'has-error' : ''}`}>
                    <KeyRound size={16} className="input-icon" />
                    <input
                      id="twelve-data-key"
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(event) => {
                        setApiKey(event.target.value);
                        if (keyError) setKeyError('');
                      }}
                      placeholder="Paste your Twelve Data API key"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={savingKey}
                      aria-invalid={Boolean(keyError)}
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowKey((value) => !value)}
                      aria-label={showKey ? 'Hide API key' : 'Show API key'}
                      tabIndex={-1}
                    >
                      {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                  {keyError ? (
                    <span className="field-error">{keyError}</span>
                  ) : (
                    <span className="field-hint">
                      Pre-filled and saved to your private account settings. Free tier allows 8 calls/min and 800 calls/day,
                      so fetched candles are cached in this browser. Clear the field and save to remove the key.
                    </span>
                  )}
                </label>

                <div className="settings-save-row">
                  <button
                    type="submit"
                    className="btn btn-primary api-key-save"
                    disabled={!keyDirty || savingKey}
                  >
                    {savingKey ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
                    {savingKey ? 'Saving…' : 'Save API key'}
                  </button>
                  <span className="save-note">
                    {keyDirty
                      ? 'Unsaved change. Save to apply it to new candle requests.'
                      : hasKey
                        ? 'Key active. Requests use UTC timestamps.'
                        : 'No key saved. Live candle requests are paused.'}
                  </span>
                </div>
              </form>

              <div className="api-block">
                <div className="api-block-head">
                  <h3>Supabase backend</h3>
                  <span className="api-tag">Connected</span>
                </div>

                <div className="api-meta-list">
                  <div>
                    <span>Project</span>
                    <strong className="mono">{SUPABASE_PROJECT_REF}</strong>
                  </div>
                  <div>
                    <span>Signed in as</span>
                    <strong className="mono api-email">{user.email}</strong>
                  </div>
                  <div>
                    <span>Tables</span>
                    <strong className="mono">backtest_sessions · backtest_trades · user_settings</strong>
                  </div>
                  <div>
                    <span>Isolation</span>
                    <strong>
                      <Cloud size={13} className="inline-icon" /> Row Level Security by user_id
                    </strong>
                  </div>
                </div>

                <p className="field-hint">
                  Sessions, trades and settings sync to your Supabase account. Only public historical candles are cached in
                  this browser.
                </p>
              </div>

              <div className="api-foot">
                <ShieldCheck size={15} />
                <span>
                  Your publishable Supabase key is safe in browser code because Row Level Security limits every row to its
                  owner.
                </span>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
