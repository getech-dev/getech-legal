-- Short-lived cache of provider search responses.
--
-- Searches are the dominant CourtListener cost. A run issues six sweep queries
-- plus the citation graph's cites:(id) lookups, and every one of them lands on
-- the account-wide `user` bucket (75/hour, 300/day on Tier 1). Opinion text is
-- already cached durably in 018, and citation-lookup has its own separate and
-- generous 60/min allowance, so what remains to save is search.
--
-- UNLIKE OPINION TEXT, THIS EXPIRES. A published opinion is immutable, so 018
-- has no TTL. A search is a view of a corpus that grows: a decision handed down
-- this afternoon must be able to reach tomorrow's memo. Caching a search
-- indefinitely would let a stale corpus view sit silently behind legal advice,
-- which is the one failure this system exists to prevent.
--
-- The default window is deliberately short. It is aimed at the case that
-- actually wastes budget — the same matter re-run while a lawyer refines it —
-- and not at avoiding tomorrow's search.

create table if not exists provider_search_cache (
  provider text not null,
  cache_key text not null,
  query text not null,
  payload jsonb not null,
  result_count integer not null,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  hit_count integer not null default 0,
  primary key (provider, cache_key)
);

-- Expiry sweeps, and reporting what the cache actually saved.
create index if not exists provider_search_cache_expires_idx
  on provider_search_cache (expires_at);
