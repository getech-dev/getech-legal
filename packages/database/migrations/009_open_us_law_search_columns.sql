-- Make search and citation-resolution cheap enough to serve.
--
-- Migration 008 indexed EXPRESSIONS. That is correct but slow in the way that
-- matters: the expression is recomputed for every candidate row in both the
-- WHERE and the ORDER BY, so ranking 15,000 matches meant building 15,000
-- tsvectors from 3.6 GB of text at query time. Measured on Texas alone: 8-13
-- seconds for a relaxed (OR) query. Stored generated columns compute each
-- vector exactly once, at load.
--
-- APPLY AFTER THE BULK LOAD. Adding a stored generated column rewrites the
-- whole table and takes ACCESS EXCLUSIVE; running it against a live COPY stream
-- blocks the loader for the duration.

-- The searchable form of a section: heading weighted above body, because a
-- section TITLED "Obligation to refund" answers a refund question better than
-- one that merely mentions refunds in passing.
--
-- 900,000-character bound: a tsvector cannot exceed 1 MB and seven sections in
-- v2026.07 are larger (largest 2.4 MB). Unbounded, those rows fail to index and
-- disappear from search; bounded, they are searchable on their opening ~900k
-- characters and still stored and returned whole.
alter table open_us_law_sections
  add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(section_title, '')), 'A') ||
    setweight(to_tsvector('english', left(text, 900000)), 'B')
  ) stored;

-- The citation as a model is likely to write it: case-folded, whitespace
-- collapsed. "Tex. Property Code §92.052" and "Tex. Property Code  § 92.052"
-- both normalise onto the stored form, so resolution is an index probe rather
-- than a scan over two million rows.
alter table open_us_law_sections
  add column if not exists citation_norm text
  generated always as (lower(regexp_replace(coalesce(citation, ''), '\s+', ' ', 'g'))) stored;

alter table open_us_law_sections
  add column if not exists citation_short_norm text
  generated always as (lower(regexp_replace(coalesce(citation_short, ''), '\s+', ' ', 'g'))) stored;

drop index if exists open_us_law_sections_fts_idx;
drop index if exists open_us_law_sections_citation_idx;
drop index if exists open_us_law_sections_citation_short_idx;

create index if not exists open_us_law_sections_vec_idx
  on open_us_law_sections using gin (search_vector);

create index if not exists open_us_law_sections_cite_norm_idx
  on open_us_law_sections (citation_norm);
create index if not exists open_us_law_sections_cite_short_norm_idx
  on open_us_law_sections (citation_short_norm);

-- Trigram on the citation, for the near-miss case: a model that writes
-- "Tex. Prop. Code § 92.103" instead of "Tex. Property Code § 92.103" should be
-- told the section exists under a different abbreviation, not that it is
-- fabricated. A false "this citation does not exist" is the more damaging
-- error, because it discredits real law.
create extension if not exists pg_trgm;
create index if not exists open_us_law_sections_cite_trgm_idx
  on open_us_law_sections using gin (citation_norm gin_trgm_ops);

comment on column open_us_law_sections.search_vector is
  'Stored at load. Title weight A, body weight B, body truncated to 900k chars for the 1 MB tsvector limit.';
comment on column open_us_law_sections.citation_norm is
  'Case-folded, whitespace-collapsed citation. Exact index probe for resolution; trigram index for near-miss abbreviations.';

-- Rollback:
--   drop index open_us_law_sections_vec_idx, open_us_law_sections_cite_norm_idx,
--              open_us_law_sections_cite_short_norm_idx, open_us_law_sections_cite_trgm_idx;
--   alter table open_us_law_sections drop column search_vector, drop column citation_norm,
--                                    drop column citation_short_norm;
