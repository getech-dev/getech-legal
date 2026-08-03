create extension if not exists pgcrypto;

create table if not exists research_authorities (
  id uuid primary key default gen_random_uuid(),
  canonical_key text not null unique,
  provider text not null,
  provider_record_id text not null,
  jurisdiction text not null,
  legal_systems text[] not null default '{}',
  authority_type text not null,
  title text not null,
  canonical_citation text,
  court text,
  decision_date text,
  precedential_status text,
  official_url text not null,
  storage_permission text not null check (storage_permission in ('metadata-only', 'full-text', 'full-text-and-derived')),
  reuse_permission text not null check (reuse_permission in ('same-run', 'same-customer', 'cross-matter')),
  first_seen_at timestamptz not null default now(),
  last_checked_at timestamptz not null default now(),
  last_changed_at timestamptz not null default now()
);

create unique index if not exists research_authorities_provider_record_idx
  on research_authorities(provider, provider_record_id);

create table if not exists research_authority_versions (
  id uuid primary key default gen_random_uuid(),
  authority_id uuid not null references research_authorities(id) on delete cascade,
  content_hash text not null,
  metadata_hash text not null,
  as_of_date date,
  valid_from date,
  valid_to date,
  normalized_text text,
  source_snapshot jsonb not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (authority_id, content_hash, metadata_hash)
);

create index if not exists research_authority_versions_authority_idx
  on research_authority_versions(authority_id, created_at desc);

create table if not exists research_authority_aliases (
  id uuid primary key default gen_random_uuid(),
  authority_id uuid not null references research_authorities(id) on delete cascade,
  alias_family text not null,
  normalized_value text not null,
  display_value text not null,
  created_at timestamptz not null default now(),
  unique (alias_family, normalized_value)
);

create index if not exists research_authority_aliases_authority_idx
  on research_authority_aliases(authority_id);

create table if not exists research_authority_chunks (
  id text primary key,
  authority_version_id uuid not null references research_authority_versions(id) on delete cascade,
  ordinal integer not null check (ordinal >= 0),
  heading text,
  locator jsonb not null default '{}',
  chunk_text text not null,
  chunk_hash text not null,
  search_vector tsvector generated always as (to_tsvector('english', coalesce(heading, '') || ' ' || chunk_text)) stored,
  unique (authority_version_id, ordinal, chunk_hash)
);

create index if not exists research_authority_chunks_search_idx
  on research_authority_chunks using gin(search_vector);

create table if not exists research_authority_relations (
  id uuid primary key default gen_random_uuid(),
  source_authority_id uuid not null references research_authorities(id) on delete cascade,
  target_authority_id uuid not null references research_authorities(id) on delete cascade,
  relation text not null,
  provenance text not null,
  supporting_version_id uuid references research_authority_versions(id) on delete set null,
  supporting_locator jsonb,
  observed_at timestamptz not null default now(),
  classifier_version text,
  verification_status text not null default 'mechanical',
  unique (source_authority_id, target_authority_id, relation, provenance)
);

create table if not exists research_evidence_runs (
  id uuid primary key default gen_random_uuid(),
  question_hash text not null,
  plan_hash text not null,
  as_of_date date,
  created_at timestamptz not null default now()
);

create table if not exists research_run_authorities (
  run_id uuid not null references research_evidence_runs(id) on delete cascade,
  authority_version_id uuid not null references research_authority_versions(id) on delete restrict,
  issue_ids text[] not null default '{}',
  chunk_ids text[] not null default '{}',
  retrieval_source text not null check (retrieval_source in ('cache', 'revalidated-cache', 'live')),
  selection_score double precision,
  authority_weight double precision,
  added_at timestamptz not null default now(),
  primary key (run_id, authority_version_id)
);

comment on table research_authorities is 'Matter-independent canonical public authority metadata.';
comment on table research_authority_versions is 'Immutable authority versions; old research runs never change underneath a memo.';
comment on table research_run_authorities is 'The exact closed evidence universe selected for one research run.';
