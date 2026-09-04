-- Successful-login network observations are deliberately separate from the
-- append-only audit ledger. IP addresses are personal data and must be
-- deletable on a fixed schedule; audit events are intentionally permanent.
create table if not exists pilot_login_observations (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references pilot_workspaces(id) on delete cascade,
  user_id uuid not null references pilot_users(id) on delete cascade,
  ip_address inet not null,
  country_code char(2) check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  region text check (region is null or char_length(region) <= 120),
  city text check (city is null or char_length(city) <= 120),
  browser text not null check (char_length(browser) between 1 and 40),
  operating_system text not null check (char_length(operating_system) between 1 and 40),
  device_class text not null check (device_class in ('desktop', 'mobile', 'tablet', 'bot', 'unknown')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days')
);

create index if not exists pilot_login_observations_user_time_idx
  on pilot_login_observations (user_id, created_at desc);

create index if not exists pilot_login_observations_expiry_idx
  on pilot_login_observations (expires_at);

comment on table pilot_login_observations is
  'Successful-login IP and coarse device observations. Purged after 90 days by the worker; never used as proof of a person''s identity.';

-- Rollback:
-- drop table if exists pilot_login_observations;
