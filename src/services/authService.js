/**
 * Matt Backtest — Supabase Auth service
 * ---------------------------------------------------------------
 * Real email/password authentication backed by Supabase Auth.
 * The returned "user" shape stays small so the UI is not tied to
 * Supabase internals: { id, email, name, createdAt }.
 */
import { supabase } from './supabaseClient.js';

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim().toLowerCase());
}

export function normaliseEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function messageFromAuthError(error) {
  if (!error) return 'Something went wrong. Try again.';
  const code = String(error.code || '');
  const raw = String(error.message || '');
  const text = `${code} ${raw}`.toLowerCase();

  if (/invalid login credentials|invalid_credentials|invalid_grant/.test(text)) {
    return 'Email or password is incorrect.';
  }
  if (/email not confirmed|email_not_confirmed/.test(text)) {
    return 'Check your email and confirm your account before logging in.';
  }
  if (/already registered|already exists|user_already_exists|email_exists/.test(text)) {
    return 'An account with this email already exists. Log in instead.';
  }
  if (/over_email_send_rate_limit|email rate limit|too many.*email/.test(text)) {
    return 'Too many emails requested. Wait a few minutes and try again.';
  }
  if (/rate limit|too many requests/.test(text)) {
    return 'Too many attempts. Wait a minute and try again.';
  }
  if (/weak.password|password.*(at least|characters|short)/.test(text)) {
    return 'Password must be at least 6 characters.';
  }
  if (/failed to fetch|networkerror|network request failed/.test(text)) {
    return 'Could not reach Supabase. Check your internet connection and try again.';
  }
  if (/invalid email|unable to validate email/.test(text)) {
    return 'Enter a valid email address.';
  }
  return raw || 'Something went wrong. Try again.';
}

export function mapAuthUser(user) {
  if (!user) return null;
  const metaName = String(user.user_metadata?.display_name || '').trim();
  const fallback = String(user.email || '').split('@')[0] || 'Trader';
  return {
    id: user.id,
    email: user.email || '',
    name: metaName || fallback,
    createdAt: user.created_at || new Date().toISOString(),
  };
}

export function validatePassword(password) {
  if (String(password || '').length < 6) {
    return 'Password must be at least 6 characters.';
  }
  return '';
}

/** Current Supabase session user, or null. */
export async function getSessionUser() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    return mapAuthUser(data.session?.user || null);
  } catch (error) {
    throw new Error(messageFromAuthError(error));
  }
}

/** Subscribe to Supabase auth events. Returns an unsubscribe function. */
export function onAuthStateChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, mapAuthUser(session?.user || null));
  });
  return () => {
    try {
      data.subscription.unsubscribe();
    } catch {
      // Ignore subscription cleanup errors.
    }
  };
}

/**
 * Create a Supabase account with email and password.
 * Returns { user, needsEmailConfirmation }. `user` is null when the project
 * requires email confirmation before the first login.
 */
export async function signUp({ email, password, displayName = '' }) {
  const cleanEmail = normaliseEmail(email);
  if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(passwordError);

  const cleanName = String(displayName || '').trim().slice(0, 60);
  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password,
    options: {
      data: cleanName ? { display_name: cleanName } : {},
      emailRedirectTo: window.location.origin,
    },
  });
  if (error) throw new Error(messageFromAuthError(error));

  return {
    user: data.session && data.user ? mapAuthUser(data.user) : null,
    needsEmailConfirmation: !data.session,
    email: cleanEmail,
  };
}

export async function signIn({ email, password }) {
  const cleanEmail = normaliseEmail(email);
  if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
  if (!password) throw new Error('Enter your password.');

  const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
  if (error) throw new Error(messageFromAuthError(error));
  return mapAuthUser(data.user);
}

export async function signOut() {
  try {
    await supabase.auth.signOut();
  } catch {
    // Local state is still cleared by the app even if the network is down.
  }
}

export async function requestPasswordReset(email) {
  const cleanEmail = normaliseEmail(email);
  if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');

  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: window.location.origin,
  });
  if (error) throw new Error(messageFromAuthError(error));
}

export async function updatePassword(password) {
  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(passwordError);

  const { data, error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(messageFromAuthError(error));
  return mapAuthUser(data.user);
}
