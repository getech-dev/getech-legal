# vps-ops

One-off operational scripts recovered from the ingestion worker container on
6 August 2026. Until then they existed in exactly one place — a container
filesystem — and a `docker rm` would have destroyed them.

They are preserved here, not maintained. Most are diagnostics written against a
particular state's ingest on a particular day (`crcheck2.mjs`, `dupscan.mjs`,
`summary-wa.mjs`); a few are load-bearing and worth reading before writing a
replacement: `verify-r2.mjs`, `verify-promotion.mjs`, the `reconcile-*.mjs`
family, and the three Wisconsin ingesters.

They assume they run inside the worker container, with `DATABASE_URL` and the
store credentials in the environment. Several still target R2 directly and
predate the move to VPS disk (`AUTHORITY_FS_ROOT`), so read before running.
