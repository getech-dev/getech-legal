# Prepared fixes (not applied)

Owner-approved, prepared by the source-research session, to be applied by the
ingestion session which owns the DB path and credentials.

## 001_automation_status_no_self_certify.sql
Demotes every self-certified `automation_status='cleared'` to `candidate`,
nulls ingester-written `last_reviewed_at`, and creates `authority_status_audit`
so the change is evidenced rather than silent. Includes the deliberate
promotion path.

**Also required (code side, ~16 scripts):** change the ingesters to insert
`'candidate'` and stop writing `last_reviewed_at`. Both the INSERT and the
`ON CONFLICT DO UPDATE` clause set it, so both need changing:

```
-  values(...,'cleared',...)                     ->  values(...,'candidate',...)
-  on conflict(id) do update set automation_status='cleared',
-      last_reviewed_at=current_date, ...        ->  on conflict(id) do update set
                                                      updated_at=now(), ...
```

Do not apply while a crawl is mid-run; the scripts are in active use.
