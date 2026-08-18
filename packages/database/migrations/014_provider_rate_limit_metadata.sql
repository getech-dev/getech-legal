-- Safe, durable provider cooldown metadata. This is deliberately separate from
-- request reservations: reservations answer what our limiter permits; an
-- upstream 429 answers what the provider has asked us to wait for.
create table if not exists provider_rate_limit_metadata (
  provider text primary key,
  observed_at timestamptz not null,
  status integer not null,
  headers jsonb not null default '{}'::jsonb,
  reset_at timestamptz,
  wait_seconds integer,
  detail text not null
);

comment on table provider_rate_limit_metadata is
  'Latest safe provider rate-limit observation. Stores only allowlisted rate-limit headers and derived retry timing; never credentials, cookies, bodies, or arbitrary headers.';

-- Rollback:
-- drop table provider_rate_limit_metadata;
