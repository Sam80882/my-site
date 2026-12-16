-- Daily points. Run in the Supabase SQL editor before deploying. Safe to run more than once.
create table if not exists public.daily_points (
  id          bigint generated always as identity primary key,
  username    text        not null,
  entry_date  date        not null,
  activity    boolean,                                        -- null = not answered yet
  abs         boolean,
  streak      boolean,
  junk        boolean,                                        -- true = avoided it
  sugar       boolean,                                        -- true = avoided it
  protein     smallint    check (protein between 0 and 2),
  care        boolean,
  locked      boolean     not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (username, entry_date)
);

-- Added after the first version, for tables created before it
alter table public.daily_points add column if not exists abs boolean;
alter table public.daily_points add column if not exists sugar boolean;

-- Only the server (service role) can reach it
alter table public.daily_points enable row level security;
revoke all on public.daily_points from anon, authenticated;
grant select, insert, update on public.daily_points to service_role;
