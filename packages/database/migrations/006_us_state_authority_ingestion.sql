create table if not exists authority_sources (
  id text primary key,
  jurisdiction text not null,
  corpus_type text not null check (corpus_type in ('constitution', 'statute', 'regulation', 'register', 'session-law')),
  publisher text not null,
  official_url text not null,
  adapter text not null,
  automation_status text not null check (automation_status in ('candidate', 'cleared', 'withheld', 'disabled')),
  attribution text,
  terms_url text,
  robots_url text,
  cadence text,
  history_note text,
  config jsonb not null default '{}'::jsonb,
  last_reviewed_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists authority_crawl_runs (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references authority_sources(id),
  job_id uuid unique references jobs(id) on delete set null,
  run_kind text not null check (run_kind in ('fixture', 'backfill', 'incremental')),
  status text not null default 'running' check (status in ('running', 'completed', 'partial', 'failed', 'cancelled')),
  checkpoint jsonb not null default '{}'::jsonb,
  artifacts_planned integer not null default 0 check (artifacts_planned >= 0),
  artifacts_downloaded integer not null default 0 check (artifacts_downloaded >= 0),
  artifacts_unchanged integer not null default 0 check (artifacts_unchanged >= 0),
  artifacts_failed integer not null default 0 check (artifacts_failed >= 0),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists authority_crawl_runs_source_idx on authority_crawl_runs(source_id, started_at desc);

create table if not exists authority_raw_objects (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references authority_sources(id),
  stable_id text not null,
  revision_id text not null,
  source_url text not null,
  object_key text not null unique,
  sha256 text not null,
  byte_length bigint not null check (byte_length >= 0),
  content_type text,
  etag text,
  last_modified text,
  source_version text,
  as_of_date date,
  retrieved_at timestamptz not null,
  crawl_run_id uuid references authority_crawl_runs(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_id, stable_id, sha256)
);

create index if not exists authority_raw_objects_identity_idx on authority_raw_objects(source_id, stable_id, retrieved_at desc);

create table if not exists authority_crawl_failures (
  id uuid primary key default gen_random_uuid(),
  crawl_run_id uuid not null references authority_crawl_runs(id) on delete cascade,
  stable_id text,
  source_url text,
  error_code text not null,
  message text not null,
  retryable boolean not null default true,
  attempt integer not null check (attempt > 0),
  occurred_at timestamptz not null default now()
);

create index if not exists authority_crawl_failures_run_idx on authority_crawl_failures(crawl_run_id, occurred_at);

insert into authority_sources (id, jurisdiction, corpus_type, publisher, official_url, adapter, automation_status, attribution, cadence, history_note, last_reviewed_at)
values
  ('us-wa-rcw', 'us-wa', 'statute', 'Washington State Legislature', 'https://app.leg.wa.gov/RCW/default.aspx', 'washington-rcw', 'candidate', 'Washington State Legislature, Revised Code of Washington', 'Updated after session and, when needed, after the general election.', 'Authenticated annual archives; fixture adapter is citation-bounded.', '2026-08-05'),
  ('us-ny-openleg-laws', 'us-ny', 'statute', 'New York State Senate Open Legislation', 'https://openleg.nysenate.gov/', 'new-york-openleg-laws', 'candidate', 'New York State Senate Open Legislation; retain attribution and raw response.', 'Weekly law update batches.', 'Date-based law versions roughly from October 2014; API key required.', '2026-08-05')
on conflict (id) do nothing;

comment on table authority_sources is 'Matter-independent source registry. Candidate does not authorize an unbounded crawl.';
comment on table authority_raw_objects is 'Immutable raw public-law artifacts stored outside client folders.';
comment on table authority_crawl_runs is 'Resumable ingestion runs with explicit partial-failure accounting.';

-- Rollback (only before production data exists): drop failures, raw objects, crawl runs, then sources.
