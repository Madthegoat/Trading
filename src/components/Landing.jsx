import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Check,
  Cloud,
  Crosshair,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  PlayCircle,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import Brand from './Brand.jsx';
import {
  isValidEmail,
  requestPasswordReset,
  signIn,
  signUp,
  updatePassword,
} from '../services/authService.js';

const PREVIEW_CANDLES = [
  [1.0822, 1.083, 1.0817, 1.0826],
  [1.0826, 1.0834, 1.0821, 1.0822],
  [1.0822, 1.0828, 1.0815, 1.082],
  [1.082, 1.0837, 1.0819, 1.0833],
  [1.0833, 1.0841, 1.0828, 1.083],
  [1.083, 1.0846, 1.0829, 1.0843],
  [1.0843, 1.0852, 1.0838, 1.0849],
  [1.0849, 1.0856, 1.0841, 1.0844],
  [1.0844, 1.0849, 1.0834, 1.0838],
  [1.0838, 1.0845, 1.083, 1.0842],
  [1.0842, 1.0858, 1.084, 1.0854],
  [1.0854, 1.0866, 1.085, 1.0862],
  [1.0862, 1.087, 1.0857, 1.0865],
  [1.0865, 1.0872, 1.0859, 1.0868],
  [1.0868, 1.0874, 1.086, 1.0863],
  [1.0863, 1.0871, 1.0858, 1.0869],
  [1.0869, 1.0882, 1.0866, 1.0878],
  [1.0878, 1.089, 1.0874, 1.0886],
];

function PreviewChart() {
  const candles = useMemo(() => {
    const min = 1.0808;
    const max = 1.0898;
    const top = 14;
    const height = 118;
    const y = (price) => top + ((max - price) / (max - min)) * height;
    const step = 23.4;
    const startX = 34;
    return PREVIEW_CANDLES.map(([open, high, low, close], index) => {
      const x = startX + index * step;
      const up = close >= open;
      return {
        x,
        up,
        wickTop: y(high),
        wickBottom: y(low),
        bodyTop: y(Math.max(open, close)),
        bodyHeight: Math.max(1.5, Math.abs(y(open) - y(close))),
      };
    });
  }, []);

  const yEntry = 14 + ((1.0898 - 1.0836) / 0.009) * 118;
  const yTp = 14 + ((1.0898 - 1.0878) / 0.009) * 118;
  const ySl = 14 + ((1.0898 - 1.0814) / 0.009) * 118;

  return (
    <svg
      viewBox="0 0 520 184"
      className="hero-preview-svg"
      role="img"
      aria-label="Preview of a monochrome candlestick replay chart"
    >
      <defs>
        <pattern id="heroSl" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="7" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="1" />
        </pattern>
      </defs>

      {[34, 66, 98, 130].map((lineY) => (
        <line key={lineY} x1="22" x2="454" y1={lineY} y2={lineY} stroke="#ffffff" strokeOpacity="0.055" strokeWidth="1" />
      ))}
      {[90, 180, 270, 360].map((lineX) => (
        <line key={lineX} x1={lineX} x2={lineX} y1="8" y2="154" stroke="#ffffff" strokeOpacity="0.035" strokeWidth="1" />
      ))}

      <rect x="34" y={Math.min(yEntry, yTp)} width="420" height={Math.abs(yTp - yEntry)} fill="#ffffff" fillOpacity="0.055" />
      <rect x="34" y={Math.min(yEntry, ySl)} width="420" height={Math.abs(yEntry - ySl)} fill="url(#heroSl)" />
      <line x1="34" x2="454" y1={yTp} y2={yTp} stroke="#bdbdbd" strokeWidth="1" strokeDasharray="4 4" />
      <line x1="34" x2="454" y1={ySl} y2={ySl} stroke="#6a6a6a" strokeWidth="1" strokeDasharray="4 4" />
      <line x1="34" x2="454" y1={yEntry} y2={yEntry} stroke="#ffffff" strokeWidth="1.2" />
      <circle cx="139" cy={yEntry} r="3" fill="#ffffff" />

      {candles.map((candle, index) => (
        <g key={index} opacity={index > 14 ? 0.36 : 1}>
          <line
            x1={candle.x}
            x2={candle.x}
            y1={candle.wickTop}
            y2={candle.wickBottom}
            stroke={candle.up ? '#f5f5f5' : '#666666'}
            strokeWidth="1.2"
          />
          <rect
            x={candle.x - 4.2}
            y={candle.bodyTop}
            width="8.4"
            height={candle.bodyHeight}
            rx="1"
            fill={candle.up ? '#f5f5f5' : '#3d3d3d'}
            stroke={candle.up ? 'none' : '#5a5a5a'}
            strokeWidth="0.8"
          />
        </g>
      ))}

      <g fontFamily="JetBrains Mono Variable, monospace" fontSize="8.5" fontWeight="600">
        <rect x="460" y={yTp - 8} width="48" height="16" rx="4" fill="#0a0a0a" stroke="#3a3a3a" />
        <text x="484" y={yTp + 2.5} fill="#d4d4d4" textAnchor="middle">
          TP 42p
        </text>
        <rect x="460" y={yEntry - 8} width="48" height="16" rx="4" fill="#ffffff" />
        <text x="484" y={yEntry + 2.5} fill="#000000" textAnchor="middle">
          1.0836
        </text>
        <rect x="460" y={ySl - 8} width="48" height="16" rx="4" fill="#0a0a0a" stroke="#3a3a3a" />
        <text x="484" y={ySl + 2.5} fill="#9a9a9a" textAnchor="middle">
          SL 22p
        </text>
      </g>

      <text x="34" y="174" fill="#5a5a5a" fontFamily="JetBrains Mono Variable, monospace" fontSize="8.5">
        09:30
      </text>
      <text x="156" y="174" fill="#5a5a5a" fontFamily="JetBrains Mono Variable, monospace" fontSize="8.5">
        11:00
      </text>
      <text x="280" y="174" fill="#5a5a5a" fontFamily="JetBrains Mono Variable, monospace" fontSize="8.5">
        12:30
      </text>
      <text x="402" y="174" fill="#5a5a5a" fontFamily="JetBrains Mono Variable, monospace" fontSize="8.5">
        14:00
      </text>
    </svg>
  );
}

function ReplayVisual() {
  const bars = [20, 34, 26, 46, 38, 56, 48, 66, 58, 78, 70, 88];
  return (
    <div className="feature-visual replay-visual" aria-hidden="true">
      <div className="replay-visual-bars">
        {bars.map((height, index) => (
          <span
            key={index}
            className={index % 3 === 1 ? 'is-up' : 'is-down'}
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <div className="replay-visual-line" />
    </div>
  );
}

function CalendarVisual() {
  const cells = [
    0, 0, 2, 0, 1, 0, 0,
    1, 0, 3, 0, 0, 2, 0,
    0, 2, 0, 0, 3, 0, 0,
  ];
  return (
    <div className="feature-visual calendar-visual" aria-hidden="true">
      {cells.map((level, index) => (
        <span key={index} className={`calendar-visual-cell level-${level}`} />
      ))}
    </div>
  );
}

function SyncVisual() {
  return (
    <div className="feature-visual sync-visual" aria-hidden="true">
      <div className="sync-visual-row">
        <span className="sync-visual-avatar" />
        <span className="sync-visual-copy">
          <span className="sync-visual-line is-long" />
          <span className="sync-visual-line is-short" />
        </span>
        <span className="sync-visual-badge">
          <Lock size={10} /> RLS
        </span>
      </div>
      <div className="sync-visual-rows">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

const FEATURE_CARDS = [
  {
    icon: PlayCircle,
    index: '01',
    title: 'Replay Engine',
    copy: 'Load real historical candles from Twelve Data, then play, pause, step or jump to any date. Click to place a long or short and drag Entry, SL and TP straight on the chart.',
    visual: <ReplayVisual />,
  },
  {
    icon: BarChart3,
    index: '02',
    title: 'Analytics & Monthly Calendar',
    copy: 'Track pip-based P&L, net profit, win rate, profit factor and max drawdown. A crisp equity curve and TradeZella-style monthly calendar show where your edge really comes from.',
    visual: <CalendarVisual />,
  },
  {
    icon: Cloud,
    index: '03',
    title: 'Private Cloud Sync',
    copy: 'Every session, trade and setting is stored in your own Supabase workspace. Row Level Security keeps each account completely private across devices.',
    visual: <SyncVisual />,
  },
];

const MODE_COPY = {
  signin: {
    eyebrow: 'Welcome back',
    title: 'Log in to your lab.',
    copy: 'Pick up your replay, journal and performance review.',
    submit: 'Log in',
    busy: 'Logging in…',
  },
  signup: {
    eyebrow: 'Create account',
    title: 'Start backtesting free.',
    copy: 'One private account keeps your sessions, trades and settings in sync.',
    submit: 'Create account',
    busy: 'Creating account…',
  },
  forgot: {
    eyebrow: 'Account recovery',
    title: 'Reset your password.',
    copy: 'Enter your account email and we will send you a secure reset link.',
    submit: 'Send reset link',
    busy: 'Sending reset link…',
  },
  reset: {
    eyebrow: 'New password',
    title: 'Choose a new password.',
    copy: 'Use at least 6 characters. You will be logged in right after saving it.',
    submit: 'Update password',
    busy: 'Updating password…',
  },
};

function emailError(value) {
  if (!String(value || '').trim()) return 'Enter your email address.';
  if (!isValidEmail(value)) return 'Enter a valid email address.';
  return '';
}

export default function Landing({ onAuthenticated, onToast, recoveryMode = false, onCancelRecovery }) {
  const [authMode, setAuthMode] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (recoveryMode) {
      setAuthMode('reset');
      setErrors({});
      setSuccess('');
      setBusy(false);
    }
  }, [recoveryMode]);

  const switchMode = (next) => {
    if (busy) return;
    setAuthMode(next);
    setErrors({});
    setSuccess('');
    setShowPassword(false);
    if (next !== 'signin' && next !== 'signup') {
      setForm((prev) => ({ ...prev, password: '', confirm: '' }));
    } else if (next === 'signin') {
      setForm((prev) => ({ ...prev, password: '', confirm: '' }));
    }
  };

  const closeAuth = () => {
    if (busy) return;
    setAuthMode(null);
    setErrors({});
    setSuccess('');
    setShowPassword(false);
    if (recoveryMode) onCancelRecovery?.();
  };

  const openAuth = (mode) => {
    setAuthMode(mode);
    setErrors({});
    setSuccess('');
    setShowPassword(false);
  };

  useEffect(() => {
    if (!authMode) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) closeAuth();
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = window.setTimeout(() => {
      const firstInput = document.querySelector('.auth-modal input');
      if (firstInput && !busy) firstInput.focus();
    }, 60);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(focusTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authMode, busy, recoveryMode]);

  const updateField = (field) => (event) => {
    const value = event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field] || errors.form) {
      setErrors((prev) => ({ ...prev, [field]: '', form: '' }));
    }
    if (success) setSuccess('');
  };

  const validate = () => {
    const next = {};
    const mailError = emailError(form.email);
    if (mailError) next.email = mailError;

    if (authMode === 'signin' && !form.password) {
      next.password = 'Enter your password.';
    }
    if (authMode === 'signup' && form.password.length < 6) {
      next.password = 'Use at least 6 characters.';
    }
    if (form.name.trim().length > 60) {
      next.name = 'Keep the display name under 60 characters.';
    }
    if (authMode === 'reset') {
      if (form.password.length < 6) next.password = 'Use at least 6 characters.';
      if (!form.confirm) next.confirm = 'Confirm your new password.';
      else if (form.confirm !== form.password) next.confirm = 'Passwords do not match.';
    }
    return next;
  };

  const handleBack = () => {
    if (busy) return;
    if (authMode === 'reset' && recoveryMode) {
      closeAuth();
      return;
    }
    switchMode('signin');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || !authMode) return;
    setSuccess('');
    setErrors({});
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setBusy(true);
    try {
      if (authMode === 'signup') {
        const result = await signUp({
          email: form.email,
          password: form.password,
          displayName: form.name,
        });
        if (result.needsEmailConfirmation) {
          setBusy(false);
          setAuthMode('signin');
          setForm((prev) => ({ ...prev, password: '', confirm: '' }));
          setSuccess(`Account created for ${result.email}. Check your email to confirm it, then log in.`);
          onToast?.('Account created. Check your email to confirm it.', 'success');
          return;
        }
        onToast?.('Account created. Welcome to Matt Backtest.', 'success');
        onAuthenticated?.(result.user);
        return;
      }

      if (authMode === 'signin') {
        const user = await signIn({ email: form.email, password: form.password });
        onToast?.(`Welcome back, ${user.name}.`, 'success');
        onAuthenticated?.(user);
        return;
      }

      if (authMode === 'forgot') {
        await requestPasswordReset(form.email);
        setBusy(false);
        setSuccess(
          `If an account exists for ${form.email.trim().toLowerCase()}, a reset link is on its way. Check your inbox and spam folder.`,
        );
        onToast?.('Password reset email sent. Check your inbox.', 'success');
        return;
      }

      if (authMode === 'reset') {
        const user = await updatePassword(form.password);
        onToast?.('Password updated. You are now logged in.', 'success');
        onAuthenticated?.(user);
      }
    } catch (error) {
      setBusy(false);
      const message = error?.message || 'Something went wrong. Try again.';
      setErrors({ form: message });
      onToast?.(message, 'warn');
    }
  };

  const copy = MODE_COPY[authMode] || MODE_COPY.signin;
  const needsPassword = authMode === 'signin' || authMode === 'signup' || authMode === 'reset';

  return (
    <div className="landing">
      <div className="landing-glow" aria-hidden="true" />
      <div className="landing-grid" aria-hidden="true" />

      <header className="landing-header landing-nav">
        <Brand size={38} />
        <nav className="landing-nav-actions" aria-label="Account">
          <button type="button" className="btn btn-ghost btn-sm landing-nav-btn" onClick={() => openAuth('signin')}>
            <LogIn size={15} /> Log In
          </button>
          <button type="button" className="btn btn-primary btn-sm landing-nav-btn" onClick={() => openAuth('signup')}>
            Sign Up <ArrowRight size={15} />
          </button>
        </nav>
      </header>

      <main className="landing-main landing-main-v2">
        <section className="landing-hero landing-hero-v2">
          <div className="landing-hero-copy">
            <div className="eyebrow-pill">
              <span className="status-dot" />
              Real historical replay
            </div>
            <h1>
              Replay real markets.
              <br />
              <span>Refine your edge.</span>
            </h1>
            <p className="landing-lead">
              A monochrome replay terminal for serious practice. Trade real historical candles from
              Twelve Data, track pip-based P&amp;L on every setup, and review your performance with
              TradeZella-style analytics.
            </p>

            <div className="landing-cta-row">
              <button type="button" className="btn btn-primary landing-cta" onClick={() => openAuth('signup')}>
                Start Backtesting Free <ArrowRight size={17} />
              </button>
              <button type="button" className="btn btn-secondary landing-cta" onClick={() => openAuth('signin')}>
                <LogIn size={16} /> Log In
              </button>
            </div>

            <ul className="landing-trust" aria-label="Platform highlights">
              <li>
                <Check size={13} strokeWidth={2.6} /> Real Twelve Data candles
              </li>
              <li>
                <Check size={13} strokeWidth={2.6} /> Pip-based P&amp;L tracking
              </li>
              <li>
                <Check size={13} strokeWidth={2.6} /> Private per-user workspace
              </li>
            </ul>
          </div>

          <div className="hero-preview hero-preview-v2">
            <div className="hero-preview-head">
              <div className="hero-preview-symbol">
                <span className="hero-preview-dot" />
                <span className="mono">EURUSD</span>
                <span className="hero-preview-muted">· 15m</span>
              </div>
              <span className="hero-preview-replay">
                <span className="status-dot" /> HISTORICAL REPLAY
              </span>
            </div>
            <PreviewChart />
            <div className="hero-preview-foot">
              <div>
                <span className="hero-preview-label">Net P&amp;L</span>
                <strong className="mono">+$2,418.60</strong>
              </div>
              <div>
                <span className="hero-preview-label">Profit factor</span>
                <strong className="mono">1.94</strong>
              </div>
              <div>
                <span className="hero-preview-label">Risk / trade</span>
                <strong className="mono">1.00%</strong>
              </div>
            </div>
            <div className="hero-preview-caption">
              <Crosshair size={13} /> Click to place a trade. Drag Entry, SL and TP on the chart.
            </div>
          </div>
        </section>

        <section className="landing-cards" aria-label="Platform features">
          <div className="landing-cards-head">
            <span className="eyebrow">Built for focused practice</span>
            <h2>Everything you need to test an edge.</h2>
          </div>
          <div className="landing-card-grid">
            {FEATURE_CARDS.map(({ icon: Icon, index, title, copy: cardCopy, visual }) => (
              <article key={title} className="landing-card">
                <div className="landing-card-top">
                  <span className="landing-card-icon">
                    <Icon size={18} strokeWidth={1.8} />
                  </span>
                  <span className="landing-card-index mono">{index}</span>
                </div>
                {visual}
                <h3>{title}</h3>
                <p>{cardCopy}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="landing-band">
          <div>
            <span className="eyebrow">Ready when you are</span>
            <h2>Your next edge starts with a replay.</h2>
            <p>Real candles, a private journal and analytics that stay scoped to your account.</p>
          </div>
          <button type="button" className="btn btn-primary landing-cta" onClick={() => openAuth('signup')}>
            Start Backtesting Free <ArrowRight size={17} />
          </button>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-left">
          <Brand size={26} compact />
          <span>Paper trading only · Simulated execution · Not financial advice</span>
        </div>
        <div className="landing-footer-right">
          <span>Historical data by Twelve Data</span>
          <span className="landing-footer-sep">·</span>
          <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
            Charts by TradingView Lightweight Charts
          </a>
        </div>
      </footer>

      {authMode && (
        <div
          className="auth-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeAuth();
          }}
        >
          <div
            className={`auth-modal ${authMode === 'reset' ? 'is-reset' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-title"
          >
            <button
              type="button"
              className="auth-modal-close"
              onClick={closeAuth}
              disabled={busy}
              aria-label="Close account dialog"
            >
              <X size={17} />
            </button>

            <div className="auth-modal-brand">
              <Brand size={32} />
            </div>

            {(authMode === 'signin' || authMode === 'signup') && (
              <div className="auth-tabs" role="tablist" aria-label="Account mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'signin'}
                  className={`auth-tab ${authMode === 'signin' ? 'is-active' : ''}`}
                  onClick={() => switchMode('signin')}
                  disabled={busy}
                >
                  Log In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authMode === 'signup'}
                  className={`auth-tab ${authMode === 'signup' ? 'is-active' : ''}`}
                  onClick={() => switchMode('signup')}
                  disabled={busy}
                >
                  Sign Up
                </button>
              </div>
            )}

            {(authMode === 'forgot' || authMode === 'reset') && (
              <button type="button" className="auth-back" onClick={handleBack} disabled={busy}>
                <ArrowLeft size={14} /> {authMode === 'reset' ? 'Cancel' : 'Back to log in'}
              </button>
            )}

            <div className="auth-head">
              <span className="eyebrow">{copy.eyebrow}</span>
              <h2 id="auth-title">{copy.title}</h2>
              <p>{copy.copy}</p>
            </div>

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              {authMode === 'signup' && (
                <label className="field">
                  <span className="field-label">
                    Display name <em className="field-optional">Optional</em>
                  </span>
                  <span className={`input-shell ${errors.name ? 'has-error' : ''}`}>
                    <User size={16} className="input-icon" />
                    <input
                      type="text"
                      value={form.name}
                      onChange={updateField('name')}
                      placeholder="Alex Morgan"
                      autoComplete="name"
                      maxLength={60}
                      disabled={busy}
                      aria-invalid={Boolean(errors.name)}
                    />
                  </span>
                  {errors.name ? (
                    <span className="field-error">{errors.name}</span>
                  ) : (
                    <span className="field-hint">Shown in your sidebar and profile.</span>
                  )}
                </label>
              )}

              <label className="field">
                <span className="field-label">Email address</span>
                <span className={`input-shell ${errors.email ? 'has-error' : ''}`}>
                  <Mail size={16} className="input-icon" />
                  <input
                    type="email"
                    value={form.email}
                    onChange={updateField('email')}
                    placeholder="you@example.com"
                    autoComplete="email"
                    inputMode="email"
                    disabled={busy}
                    aria-invalid={Boolean(errors.email)}
                    required
                  />
                </span>
                {errors.email && <span className="field-error">{errors.email}</span>}
              </label>

              {needsPassword && (
                <label className="field">
                  <span className="field-label">{authMode === 'reset' ? 'New password' : 'Password'}</span>
                  <span className={`input-shell ${errors.password ? 'has-error' : ''}`}>
                    <Lock size={16} className="input-icon" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={form.password}
                      onChange={updateField('password')}
                      placeholder={
                        authMode === 'signin'
                          ? 'Your password'
                          : authMode === 'reset'
                            ? 'At least 6 characters'
                            : 'At least 6 characters'
                      }
                      autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                      disabled={busy}
                      aria-invalid={Boolean(errors.password)}
                      required
                    />
                    <button
                      type="button"
                      className="input-action"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                  {errors.password ? (
                    <span className="field-error">{errors.password}</span>
                  ) : authMode === 'signup' ? (
                    <span className="field-hint">Use at least 6 characters.</span>
                  ) : null}
                </label>
              )}

              {authMode === 'reset' && (
                <label className="field">
                  <span className="field-label">Confirm new password</span>
                  <span className={`input-shell ${errors.confirm ? 'has-error' : ''}`}>
                    <Lock size={16} className="input-icon" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={form.confirm}
                      onChange={updateField('confirm')}
                      placeholder="Repeat your new password"
                      autoComplete="new-password"
                      disabled={busy}
                      aria-invalid={Boolean(errors.confirm)}
                      required
                    />
                  </span>
                  {errors.confirm && <span className="field-error">{errors.confirm}</span>}
                </label>
              )}

              {authMode === 'signin' && (
                <div className="auth-inline-links">
                  <button type="button" className="auth-link" onClick={() => switchMode('forgot')} disabled={busy}>
                    Forgot password?
                  </button>
                </div>
              )}

              <div className={`form-success ${success ? 'is-visible' : ''}`} role="status" aria-live="polite">
                {success}
              </div>

              <div className={`form-error ${errors.form ? 'is-visible' : ''}`} role="alert" aria-live="assertive">
                {errors.form}
              </div>

              <button type="submit" className="btn btn-primary auth-submit" disabled={busy}>
                {busy ? (
                  <>
                    <Loader2 size={17} className="spin" /> {copy.busy}
                  </>
                ) : (
                  <>
                    {copy.submit} <ArrowRight size={17} />
                  </>
                )}
              </button>
            </form>

            {authMode === 'signin' && (
              <p className="auth-switch">
                New to Matt Backtest?{' '}
                <button type="button" className="auth-link" onClick={() => switchMode('signup')} disabled={busy}>
                  Create a free account
                </button>
              </p>
            )}
            {authMode === 'signup' && (
              <p className="auth-switch">
                Already have an account?{' '}
                <button type="button" className="auth-link" onClick={() => switchMode('signin')} disabled={busy}>
                  Log in
                </button>
              </p>
            )}

            <div className="auth-security">
              <ShieldCheck size={15} />
              <span>
                Your sessions, trades and settings are private to your account. Market candles are cached
                in this browser.
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
