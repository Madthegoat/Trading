import { useState } from 'react';
import { ArrowRight, Loader2, LockKeyhole, Mail, User } from 'lucide-react';
import { messageFromAuthError, signIn, signUp } from '../services/authService.js';

export default function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const isSignup = mode === 'signup';

  const switchMode = (next) => {
    if (busy) return;
    setMode(next);
    setError('');
    setNotice('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (isSignup) {
        const result = await signUp({ email, password, displayName: name });
        if (result.needsEmailConfirmation) {
          setNotice('Check your email and confirm your account. Then log in here.');
          setMode('login');
          setPassword('');
        }
      } else {
        await signIn({ email, password });
      }
    } catch (err) {
      setError(messageFromAuthError(err) || 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-glow" aria-hidden="true" />
      <div className="auth-card">
        <div className="auth-brand">
          <span className="mt-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
              <rect x="2.5" y="12" width="2.8" height="8" rx="1" />
              <rect x="7.5" y="8" width="2.8" height="12" rx="1" />
              <rect x="12.5" y="4" width="2.8" height="16" rx="1" />
              <rect x="17.5" y="9.5" width="2.8" height="10.5" rx="1" />
            </svg>
          </span>
          <span className="mt-brand-text">
            <strong>MAD Backtesting</strong>
            <em>CHARTS &amp; REPLAY</em>
          </span>
        </div>

        <h1>{isSignup ? 'Create your account' : 'Log in to your workspace'}</h1>
        <p className="auth-sub">
          {isSignup
            ? 'Your backtest trade log is saved to your account and stays private.'
            : 'Sign in to load your private backtest trade log.'}
        </p>

        <div className="auth-tabs" role="tablist" aria-label="Account action">
          <button
            type="button"
            role="tab"
            aria-selected={!isSignup}
            className={!isSignup ? 'is-active' : ''}
            onClick={() => switchMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isSignup}
            className={isSignup ? 'is-active' : ''}
            onClick={() => switchMode('signup')}
          >
            Sign up
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          {isSignup ? (
            <label className="auth-field">
              <span>Name</span>
              <div className="auth-input">
                <User size={14} />
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  maxLength={60}
                />
              </div>
            </label>
          ) : null}

          <label className="auth-field">
            <span>Email</span>
            <div className="auth-input">
              <Mail size={14} />
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>
          </label>

          <label className="auth-field">
            <span>Password</span>
            <div className="auth-input">
              <LockKeyhole size={14} />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isSignup ? 'At least 6 characters' : 'Your password'}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                minLength={isSignup ? 6 : undefined}
                required
              />
            </div>
          </label>

          {error ? (
            <div className="auth-message is-error" role="alert">
              {error}
            </div>
          ) : null}
          {notice ? (
            <div className="auth-message is-notice" role="status">
              {notice}
            </div>
          ) : null}

          <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={busy}>
            {busy ? <Loader2 size={15} className="spin" /> : null}
            {busy ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
            {!busy ? <ArrowRight size={15} /> : null}
          </button>
        </form>

        <p className="auth-foot">Market data comes from Twelve Data. Trades are simulated.</p>
      </div>
    </div>
  );
}
