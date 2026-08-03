# MVP architecture

Getech Legal is one configurable codebase deployed separately for each client. Every client receives a dedicated Next.js web service, background worker, Postgres database, file store, domain, secrets, and module entitlements.

The Admin and Legal modules share clients, matters, documents, tasks, approvals, and audit history. Client customization should be expressed as configuration, forms, workflow definitions, templates, roles, jurisdiction settings, branding, and integrations before client-specific code is considered.

`clients` means the law firm's end-clients inside its dedicated deployment; it is not a table of Getech customer tenants. Module entitlements are deployment configuration and are enforced both when rendering routes and at server API boundaries. Entitlements fail closed: only the exact value `true` enables a module. The MVP has no Admin API handlers yet; its Admin surface is enforced at the server-rendered workspace boundary.

The web service handles UI and short requests. It records durable jobs in Postgres; the worker claims them using `FOR UPDATE SKIP LOCKED`, executes long-running work, and writes status and results back. Authority content and citation relationships are durable indexed evidence, not Next.js page cache.

Workers may reclaim a running job whose lease has been abandoned for ten minutes, subject to the job's maximum-attempt limit. Reclaim increments the attempt count; ordinary handler failures wait thirty seconds before retrying. Real side-effecting handlers must be idempotent and long jobs must add lease heartbeats before they are enabled; the MVP currently enables only a side-effect-free health-check job.

Next 16.3 canary is pinned temporarily because the current stable package bundles PostCSS and Sharp versions covered by active advisories. The lockfile and production audit are release gates. Return to the next patched stable Next release after its build and research gates pass; webpack remains the production builder until the observed canary Turbopack panic is resolved.

The initial Render database is development-only. Production client deployments require paid Postgres, backups, restricted public access, separate staging, object storage, authentication and object-level authorization, audit logging, and tested restore procedures.
