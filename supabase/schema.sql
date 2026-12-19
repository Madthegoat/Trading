-- =====================================================================
-- Matt Backtest — Supabase setup script
-- Run this once in: Supabase Dashboard -> SQL Editor -> New query -> Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------

create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  default_balance numeric(14, 2) not null default 10000,
  default_risk_percent numeric(5, 2) not null default 1,
  preferred_pairs text[] not null default array['EURUSD', 'XAUUSD', 'BTCUSD'],
  twelve_data_api_key text not null default '33fa9511f5c04a718b2ae9afcde74976',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.backtest_sessions (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null default 'Untitled session',
  symbol text not null default 'EURUSD',
  timeframe text not null default '15m',
  starting_balance numeric(14, 2) not null default 10000,
  current_balance numeric(14, 2) not null default 10000,
  risk_percent numeric(6, 2) not null default 1,
  notes text not null default '',
  -- Extra columns used by the replay workspace:
  cursor_time timestamptz,
  status text not null default 'active' check (status in ('active', 'completed')),
  position jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.backtest_trades (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id text not null references public.backtest_sessions (id) on delete cascade,
  symbol text not null,
  direction text not null check (direction in ('long', 'short')),
  entry_price numeric(20, 8) not null,
  exit_price numeric(20, 8) not null,
  sl_pips numeric(16, 4) not null default 0,
  tp_pips numeric(16, 4) not null default 0,
  rr_ratio numeric(12, 4) not null default 0,
  pnl_dollar numeric(14, 2) not null default 0,
  pnl_percent numeric(10, 4) not null default 0,
  status text not null default 'closed',
  notes text not null default '',
  traded_at timestamptz not null default now(),
  -- Extra columns used to restore the full trade record:
  timeframe text not null default '15m',
  session_tag text not null default '',
  stop_loss numeric(20, 8),
  take_profit numeric(20, 8),
  lots numeric(18, 6),
  units numeric(22, 4),
  risk_percent numeric(6, 2),
  risk_amount numeric(14, 2),
  pips_moved numeric(16, 4),
  r_multiple numeric(12, 4),
  outcome text,
  exit_reason text,
  entry_time timestamptz,
  exit_time timestamptz,
  snapshot jsonb,
  created_at timestamptz not null default now()
);

-- Shared chart drawings: one row per user + symbol, used by every timeframe.
create table if not exists public.chart_drawings (
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null,
  drawings jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, symbol)
);

-- If you already created earlier versions of these tables, add the extra columns:
alter table public.backtest_sessions add column if not exists cursor_time timestamptz;
alter table public.backtest_sessions add column if not exists status text not null default 'active';
alter table public.backtest_sessions add column if not exists position jsonb;
alter table public.backtest_trades add column if not exists timeframe text not null default '15m';
alter table public.backtest_trades add column if not exists session_tag text not null default '';
alter table public.backtest_trades add column if not exists stop_loss numeric(20, 8);
alter table public.backtest_trades add column if not exists take_profit numeric(20, 8);
alter table public.backtest_trades add column if not exists lots numeric(18, 6);
alter table public.backtest_trades add column if not exists units numeric(22, 4);
alter table public.backtest_trades add column if not exists risk_percent numeric(6, 2);
alter table public.backtest_trades add column if not exists risk_amount numeric(14, 2);
alter table public.backtest_trades add column if not exists pips_moved numeric(16, 4);
alter table public.backtest_trades add column if not exists r_multiple numeric(12, 4);
alter table public.backtest_trades add column if not exists outcome text;
alter table public.backtest_trades add column if not exists exit_reason text;
alter table public.backtest_trades add column if not exists entry_time timestamptz;
alter table public.backtest_trades add column if not exists exit_time timestamptz;
alter table public.backtest_trades add column if not exists snapshot jsonb;
alter table public.backtest_trades add column if not exists created_at timestamptz not null default now();
alter table public.user_settings add column if not exists display_name text not null default '';
alter table public.user_settings add column if not exists twelve_data_api_key text not null default '33fa9511f5c04a718b2ae9afcde74976';
alter table public.user_settings add column if not exists created_at timestamptz not null default now();
alter table public.user_settings add column if not exists updated_at timestamptz not null default now();

-- Helpful indexes
create index if not exists backtest_sessions_user_idx
  on public.backtest_sessions (user_id, updated_at desc);
create index if not exists backtest_trades_user_idx
  on public.backtest_trades (user_id, traded_at desc);
create index if not exists backtest_trades_session_idx
  on public.backtest_trades (session_id);

-- ---------------------------------------------------------------------
-- 2. Updated-at triggers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

drop trigger if exists backtest_sessions_set_updated_at on public.backtest_sessions;
create trigger backtest_sessions_set_updated_at
  before update on public.backtest_sessions
  for each row execute function public.set_updated_at();

drop trigger if exists chart_drawings_set_updated_at on public.chart_drawings;
create trigger chart_drawings_set_updated_at
  before update on public.chart_drawings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 3. New-user bootstrap
-- Creates private settings + one starter session for every signup.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  starter_name text;
begin
  starter_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    split_part(coalesce(new.email, 'trader'), '@', 1)
  );

  insert into public.user_settings (user_id, display_name, twelve_data_api_key)
  values (new.id, starter_name, '33fa9511f5c04a718b2ae9afcde74976')
  on conflict (user_id) do nothing;

  insert into public.backtest_sessions
    (id, user_id, name, symbol, timeframe, starting_balance, current_balance, risk_percent, status)
  values
    ('session_' || gen_random_uuid()::text, new.id, 'Starter session', 'EURUSD', '15m', 10000, 10000, 1, 'active')
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- 4. Grants + Row Level Security
-- Each user can only read and write rows where user_id = auth.uid().
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated;
revoke all on public.user_settings from anon;
revoke all on public.backtest_sessions from anon;
revoke all on public.backtest_trades from anon;
revoke all on public.chart_drawings from anon;
grant select, insert, update, delete on public.user_settings to authenticated;
grant select, insert, update, delete on public.backtest_sessions to authenticated;
grant select, insert, update, delete on public.backtest_trades to authenticated;
grant select, insert, update, delete on public.chart_drawings to authenticated;

alter table public.user_settings enable row level security;
alter table public.backtest_sessions enable row level security;
alter table public.backtest_trades enable row level security;
alter table public.chart_drawings enable row level security;

-- user_settings
drop policy if exists "user_settings_select_own" on public.user_settings;
create policy "user_settings_select_own"
  on public.user_settings for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own"
  on public.user_settings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- backtest_sessions
drop policy if exists "backtest_sessions_select_own" on public.backtest_sessions;
create policy "backtest_sessions_select_own"
  on public.backtest_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "backtest_sessions_insert_own" on public.backtest_sessions;
create policy "backtest_sessions_insert_own"
  on public.backtest_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "backtest_sessions_update_own" on public.backtest_sessions;
create policy "backtest_sessions_update_own"
  on public.backtest_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "backtest_sessions_delete_own" on public.backtest_sessions;
create policy "backtest_sessions_delete_own"
  on public.backtest_sessions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- backtest_trades
drop policy if exists "backtest_trades_select_own" on public.backtest_trades;
create policy "backtest_trades_select_own"
  on public.backtest_trades for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "backtest_trades_insert_own" on public.backtest_trades;
create policy "backtest_trades_insert_own"
  on public.backtest_trades for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "backtest_trades_update_own" on public.backtest_trades;
create policy "backtest_trades_update_own"
  on public.backtest_trades for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "backtest_trades_delete_own" on public.backtest_trades;
create policy "backtest_trades_delete_own"
  on public.backtest_trades for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- chart_drawings
drop policy if exists "chart_drawings_select_own" on public.chart_drawings;
create policy "chart_drawings_select_own"
  on public.chart_drawings for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "chart_drawings_insert_own" on public.chart_drawings;
create policy "chart_drawings_insert_own"
  on public.chart_drawings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "chart_drawings_update_own" on public.chart_drawings;
create policy "chart_drawings_update_own"
  on public.chart_drawings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "chart_drawings_delete_own" on public.chart_drawings;
create policy "chart_drawings_delete_own"
  on public.chart_drawings for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Ask PostgREST to pick up the new tables and policies immediately.
notify pgrst, 'reload schema';
