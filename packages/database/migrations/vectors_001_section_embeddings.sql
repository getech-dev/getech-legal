-- Semantic search over the statutory corpus. Runs in the SEPARATE pgvector
-- database (container `getech-vectors`), not in getech_legal.
--
-- WHY A SEPARATE DATABASE. pgvector is not available in the postgres:17-alpine
-- image the application database runs on, and swapping the image under a live
-- database holding client data to gain a search feature is a bad trade. A
-- sidecar costs one container and keeps the blast radius at zero. The corpus is
-- also a different concern from application data, so the split is honest rather
-- than merely convenient.
--
-- WHY LEXICAL SEARCH IS NOT ENOUGH, recorded because it was measured rather
-- than assumed. Asked "residential lease security deposit refund" against Texas,
-- six different Postgres full-text ranking strategies all failed to return
-- Tex. Property Code § 92.103 ("Obligation to Refund") in the top six. Chapter 92
-- governs residential tenancies and Chapter 93 commercial ones in near-identical
-- language, and § 93.005 "Obligation to Refund Security Deposit" is the better
-- LEXICAL match — more query words in its title — while being the wrong law.
-- Ranking cannot separate them because the distinction is semantic.
--
-- 512 DIMENSIONS, NOT 1536. text-embedding-3-small is Matryoshka-trained, so a
-- 512-dimension prefix keeps most of the quality at a third of the size. This
-- matters here: the VPS has 7 GB of RAM and 2 cores. At 1536 dimensions
-- 2.05M vectors are 12.6 GB — larger than the machine's entire memory, so every
-- query would hit disk and the index build would thrash. At 512 they are 4.2 GB,
-- which the box can actually hold. If retrieval quality proves short, the fix is
-- a bigger machine, not more dimensions on this one.
create extension if not exists vector;

create table if not exists section_embeddings (
  -- Matches open_us_law_sections.act_id in the application database. There is
  -- no foreign key because the tables live in different databases; the join is
  -- done in the provider, which fetches ids here and text there.
  act_id text not null,
  snapshot_version text not null,

  -- Denormalised so a filtered search never has to cross databases to know
  -- which state a vector belongs to, or whether it is still law. Filtering
  -- repealed sections out BEFORE the vector search is the whole point: this
  -- corpus feeds a model that has been told everything it receives is authority.
  state text not null,
  document_type text not null,
  act_status text not null,

  embedding vector(512) not null,
  embedded_at timestamptz not null default now(),

  primary key (snapshot_version, act_id)
);

create index if not exists section_embeddings_filter_idx
  on section_embeddings (snapshot_version, state, act_status);

-- The ANN index is created AFTER the vectors are loaded, not here. Building it
-- incrementally during a two-million-row insert on a two-core box costs far
-- more than building it once at the end, and an index built on 5% of the data
-- is a bad index besides. See scripts/build-vector-index.sql.

comment on table section_embeddings is
  'Semantic index over open_us_law_sections. 512-dim text-embedding-3-small. Separate DB because pgvector is unavailable on the application Postgres image.';
