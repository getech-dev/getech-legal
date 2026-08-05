# US state authority ingestion operations

## Storage decision

- Development: `AUTHORITY_STORAGE=local` writes fixture-sized immutable artifacts beneath `.authority-fixtures/` on the developer PC. The directory is gitignored.
- Production: `AUTHORITY_STORAGE=r2` writes raw artifacts directly from the worker to Cloudflare R2. Do not use the VPS filesystem as the corpus store.
- PostgreSQL stores source records, hashes, object keys, validators, crawl checkpoints, counts, and failures. It does not store the raw artifact body.
- R2 objects use `getech-legal/authority-index/us-state/<source>/<stable-id>/<revision>.<ext>` and never enter a client folder.

## Before the first fixture job

1. Apply database migrations through `006_us_state_authority_ingestion.sql` in numeric order.
2. For local development, set `AUTHORITY_STORAGE=local` and optionally `AUTHORITY_LOCAL_DIR`.
3. For the VPS worker, set `AUTHORITY_STORAGE=r2` and the existing R2 endpoint, key, secret, bucket, and prefix variables.
4. Set an identifiable `AUTHORITY_USER_AGENT` containing a monitored contact address.
5. Register for New York Open Legislation and store its key only as `NYS_OPENLEG_API_KEY`. Never put it in a job payload.
6. Leave `AUTHORITY_BACKFILL_ENABLED=false` until a bounded source plan is approved.

## Fixture jobs

Washington fixture:

```sql
insert into jobs (kind, payload, max_attempts)
values (
  'authority.ingest',
  '{"sourceId":"us-wa-rcw","identifiers":["1.08.080"],"runKind":"fixture","storage":"local"}'::jsonb,
  3
);
```

New York fixture after configuring `NYS_OPENLEG_API_KEY`:

```sql
insert into jobs (kind, payload, max_attempts)
values (
  'authority.ingest',
  '{"sourceId":"us-ny-openleg-laws","identifiers":["GBS"],"runKind":"fixture","storage":"local"}'::jsonb,
  3
);
```

Each job accepts at most 25 explicit identifiers. Callers cannot submit arbitrary URLs. A failed artifact does not advance the checkpoint; the queue retries that exact artifact. On the final failed attempt, the crawl run becomes `partial` if earlier artifacts succeeded or `failed` otherwise.

## Production safeguards

- Production fails closed if `AUTHORITY_STORAGE` is unset.
- Local storage is rejected in production unless `AUTHORITY_ALLOW_LOCAL_FIXTURES=true` is deliberately set.
- A `backfill` run is rejected unless `AUTHORITY_BACKFILL_ENABLED=true`.
- Conditional ETag and Last-Modified validators avoid rewriting unchanged material when the publisher supports them.
- Raw object keys are content-derived. Database uniqueness prevents duplicate source/stable/hash revisions.
- Redirects are disabled, request hosts are adapter-pinned, and stored source URLs never contain the New York API key.

## Rollback

Before any production authority data exists, migration 006 can be rolled back by dropping, in order: `authority_crawl_failures`, `authority_raw_objects`, `authority_crawl_runs`, and `authority_sources`.

After production data exists, do not drop these tables. Disable ingestion with `AUTHORITY_BACKFILL_ENABLED=false`, stop enqueueing `authority.ingest`, preserve R2 objects, and use a forward migration for corrections.
