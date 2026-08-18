-- Keep the derived remaining cooldown alongside the raw safe headers. This is
-- a value computed at receipt time, so operators can interpret a historical
-- 429 without recomputing it against a different clock.
alter table provider_rate_limit_metadata
  add column if not exists remaining_seconds integer;

comment on column provider_rate_limit_metadata.remaining_seconds is
  'Derived safe remaining cooldown in seconds at observation time; null when CourtListener did not provide a reset.';

-- Rollback:
-- alter table provider_rate_limit_metadata drop column if exists remaining_seconds;
