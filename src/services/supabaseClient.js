/**
 * Matt Backtest — Supabase client
 * ---------------------------------------------------------------
 * Single place for the Supabase project connection.
 *
 * NOTE: The URL supplied for this build was "…superbase.co", which does
 * not resolve. This project lives at the corrected ".supabase.co" host
 * below. You can also override either value with Vite env variables:
 *   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
 *
 * The publishable / anon key is safe for browser use. Row Level Security
 * (see supabase/schema.sql) is what keeps every user's rows private.
 */
import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://qzedeuoyubrhsqnkoped.supabase.co';

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_6Y4a1jvXMYIv5sah7KGrwQ_K1BIZscJ';

export const SUPABASE_PROJECT_REF = 'qzedeuoyubrhsqnkoped';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
