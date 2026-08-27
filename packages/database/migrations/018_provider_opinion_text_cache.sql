-- Durable cache of fetched opinion text.
--
-- Two caches already existed and neither survives a request: the citation
-- graph's textCache and evidence-cache are both in-process Maps. So the same
-- opinions were fetched from CourtListener on every run — Keetch, Corbin,
-- Gonzalez and Reece are re-read for every Texas premises question, at roughly
-- two calls each, against a ceiling of 75 calls an hour.
--
-- research_authority_versions.normalized_text already holds this text, but it
-- is written and never read: `normalized_text` appears in exactly one INSERT
-- and in no SELECT anywhere in the codebase. Rather than retrofit a read path
-- onto a table shaped for versioned authority records, this is a plain
-- content cache keyed the way the fetchers actually address a document.
--
-- A published opinion does not change, so there is no TTL. `fetched_at` exists
-- to make the cache auditable and prunable, not to expire it.

create table if not exists provider_opinion_text (
  provider text not null,
  document_id text not null,
  text text not null,
  char_length integer not null,
  fetched_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  use_count integer not null default 0,
  primary key (provider, document_id)
);

-- Prune by age, and report what the cache is actually saving.
create index if not exists provider_opinion_text_last_used_idx
  on provider_opinion_text (last_used_at desc);
