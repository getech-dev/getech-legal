-- One request counter shared by every process that talks to a metered provider.
--
-- Numbering note: 010 and 011 were the CourtListener bulk-corpus migrations,
-- withdrawn and dropped on 2026-08-06 (see MEMORY.md). Their numbers are left
-- unused rather than recycled so old run logs stay readable.
--
-- The problem this solves. CourtListener meters per ACCOUNT; our limiter counted
-- per PROCESS. The web service and a VPS script could each believe they were at
-- 60 of 70 for the hour while the account had actually seen 120 against a 75
-- ceiling. Every process now reserves against this one table, so there is a
-- single count no matter how many copies are running.
--
-- Why a row per request rather than a counter column. The limits are ROLLING
-- windows, not calendar buckets: "70 in the last hour" needs to know when each
-- earlier request happened so a slot can age out. A counter would have to be
-- reset on a boundary, which lets 70 requests at 10:59 and 70 more at 11:01
-- both pass. Volume is trivial — the daily ceiling is the row ceiling.
--
-- started_at is written from now(), the DATABASE clock. That is deliberate: the
-- callers are on different machines, and a shared budget read against unshared
-- clocks is not shared.

create table if not exists provider_rate_reservations (
  id bigserial primary key,
  provider text not null,
  started_at timestamptz not null default now()
);

-- Every read is "this provider, inside this window, newest first". Reservations
-- are also deleted by the same shape once they fall out of the longest window.
create index if not exists provider_rate_reservations_lookup_idx
  on provider_rate_reservations (provider, started_at desc);

comment on table provider_rate_reservations is
  'Cross-process rolling-window rate budget. One row per outbound request, stamped with the database clock. Rows older than the longest configured window are purged opportunistically and carry no meaning.';
comment on column provider_rate_reservations.provider is
  'Provider id as used in packages/research (e.g. courtlistener). Also the advisory-lock key, via hashtext().';

-- Rollback:
--   drop table provider_rate_reservations;
