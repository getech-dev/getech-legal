create extension if not exists pgcrypto;

create table if not exists pilot_workspaces (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  display_name text not null,
  status text not null default 'trial' check (status in ('trial', 'active', 'suspended', 'ended')),
  module_legal boolean not null default true,
  module_admin boolean not null default false,
  daily_research_limit integer not null default 10 check (daily_research_limit >= 0),
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists pilot_users (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  username text not null,
  display_name text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  password_hash text not null,
  status text not null default 'active' check (status in ('active', 'suspended')),
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  unique (workspace_id, username)
);

create unique index if not exists pilot_users_username_lower_idx on pilot_users (lower(username));

create table if not exists pilot_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references pilot_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists pilot_sessions_active_idx on pilot_sessions (token_hash, expires_at) where revoked_at is null;

create table if not exists pilot_usage_daily (
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  usage_date date not null default current_date,
  research_runs integer not null default 0,
  alignment_calls integer not null default 0,
  failed_runs integer not null default 0,
  last_activity_at timestamptz not null default now(),
  primary key (workspace_id, usage_date)
);

create table if not exists pilot_audit_events (
  id bigint generated always as identity primary key,
  workspace_id uuid references pilot_workspaces(id),
  user_id uuid references pilot_users(id),
  event_type text not null,
  outcome text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists pilot_audit_workspace_time_idx on pilot_audit_events (workspace_id, created_at desc);

create or replace function prevent_pilot_audit_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'pilot_audit_events is append-only';
end;
$$;

drop trigger if exists pilot_audit_append_only on pilot_audit_events;
create trigger pilot_audit_append_only before update or delete on pilot_audit_events
for each row execute function prevent_pilot_audit_mutation();
