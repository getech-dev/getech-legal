-- The Open US Law snapshot: section-level state statutes and constitutions.
--
-- WHY THIS IS NOT authority_raw_objects. That table holds artifacts WE fetched
-- from a publisher, keyed by content hash, with a crawl run behind every row.
-- This is a third party's compilation, downloaded whole and verified against
-- their SHA256 manifest. Both are legitimate; they are not the same kind of
-- evidence, and mixing them would let a scraped compilation inherit the
-- provenance story of a first-party fetch. Separate table, explicit
-- snapshot_version, no shared keyspace.
--
-- WHAT IT REPLACES. The Vaquill commercial API is the only provider that can
-- answer a US state-law question today (packages/research/src/providers/vaquill.ts).
-- This table is the substitute for two of the four corpora it serves — STATE
-- and STATE_CONSTITUTION. It does NOT carry REGULATION or STATE_RULES, so the
-- API cannot be switched off wholesale on the strength of this alone.
--
-- Licence: statutory text is public domain (government edicts doctrine,
-- Georgia v. Public.Resource.Org). The compilation is CC BY 4.0 and requires
-- attribution wherever it appears — see PROVIDER_LICENCES in
-- packages/research/src/licensing.ts.

create table if not exists open_us_law_sections (
  id bigserial primary key,

  -- Which published snapshot this row came from. A new quarterly snapshot
  -- loads alongside the old one and is promoted deliberately; nothing here
  -- assumes only one version exists.
  snapshot_version text not null,

  act_id text not null,
  citation text,
  citation_short text,
  state text not null,
  jurisdiction text,
  -- 'statute' | 'constitution'. The publisher's own term, kept verbatim rather
  -- than mapped to our corpus_type vocabulary, so a mismatch stays visible.
  document_type text not null,

  title_number text,
  title_name text,
  chapter text,
  chapter_name text,
  section_number text,
  section_title text,
  display_path text,

  -- in_force | repealed | reserved | omitted | transferred | renumbered |
  -- recodified | expired. This is the good-law signal, and it is the reason a
  -- local corpus can be trusted in front of a model at all: retrieval filters
  -- on it exactly as vaquill.ts drops not_good_law today. A repealed section
  -- handed to a model that has been told everything it receives is authority
  -- is worse than no answer.
  act_status text not null,

  text text not null,
  word_count integer,
  -- The government's own page. A reader following a citation needs the
  -- official copy, never the compiler's mirror.
  source_url text,
  last_amended_year integer,
  year integer,

  loaded_at timestamptz not null default now(),

  unique (snapshot_version, act_id)
);

-- Retrieval is always scoped to a state and to law that is still law.
create index if not exists open_us_law_sections_state_idx
  on open_us_law_sections (snapshot_version, state, act_status);

-- Citation resolution: the check that catches a fabricated state citation.
-- Lower-cased and whitespace-normalised because a model writes
-- "Tex. Property Code §92.052" and the corpus stores "Tex. Property Code § 92.052".
create index if not exists open_us_law_sections_citation_idx
  on open_us_law_sections (lower(regexp_replace(citation, '\s+', ' ', 'g')));

create index if not exists open_us_law_sections_citation_short_idx
  on open_us_law_sections (lower(regexp_replace(citation_short, '\s+', ' ', 'g')));

-- Full text. The heading is weighted above the body: a section titled
-- "Security deposit" is a better answer to a security-deposit question than one
-- that merely mentions the phrase in passing.
--
-- TRUNCATED AT 900,000 CHARACTERS, deliberately. A tsvector cannot exceed 1 MB,
-- and 7 sections in the v2026.07 snapshot exceed 900k characters (the largest is
-- 2.4 MB). Without the bound those rows fail to index at all, which loses them
-- from search entirely; with it they are searchable on their first ~900k
-- characters, which is the whole of every ordinary section and the beginning of
-- the handful of monsters. The full text is still stored and still returned.
create index if not exists open_us_law_sections_fts_idx
  on open_us_law_sections
  using gin (
    (
      setweight(to_tsvector('english', coalesce(section_title, '')), 'A') ||
      setweight(to_tsvector('english', left(text, 900000)), 'B')
    )
  );

comment on table open_us_law_sections is
  'Open US Law snapshot (CC BY 4.0 compilation of public-domain statutory text). Third-party compilation - NOT first-party fetched artifacts; those live in authority_raw_objects.';
comment on column open_us_law_sections.act_status is
  'Good-law signal. Retrieval must exclude repealed/expired/omitted before passing text to a model.';

-- Rollback: drop table open_us_law_sections;
