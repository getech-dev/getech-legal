# Getech Legal

Single-tenant Legal and Admin platform for law firms. One product codebase is deployed separately for each client with a dedicated web service, worker, database, file storage, domain, branding, workflows, and module entitlements.

## Workspaces

- `apps/web` — Next.js full-stack UI and short-lived server operations.
- `apps/worker` — long-running research, document, import, and scheduled jobs.
- `packages/research` — verified multi-jurisdiction authority retrieval and synthesis.
- `packages/database` — client database access and migrations.

## Local setup

1. Copy `.env.example` to `.env.local` and supply secrets.
2. Run `npm install`.
3. Apply SQL migrations in `packages/database/migrations` in numeric order.
4. Run `npm run dev` and, separately, `npm run worker`.

Never put client credentials or matter data in Git. Legal output remains subject to qualified human review.

