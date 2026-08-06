-- Fix: ingesters must not self-certify their own permission status.
-- Owner-approved 2026-08-05. Prepared by the source-research session;
-- APPLY FROM THE INGESTION SESSION (it owns the DB path and credentials).
--
-- Problem: every ingester writes automation_status='cleared' and stamps
-- last_reviewed_at=current_date on each run. The code that fetches the data
-- is the code that certifies it was allowed to. Nothing external gates it,
-- and a source no human has examined still reports as reviewed today.
--
-- Fix: demote self-certified rows to 'candidate'. Promotion to 'cleared'
-- becomes a separate, reviewed, auditable act.

BEGIN;

-- 1. Record what we are changing (evidence, not a silent mass-update).
CREATE TABLE IF NOT EXISTS authority_status_audit (
  id            bigserial PRIMARY KEY,
  source_id     text NOT NULL,
  old_status    text NOT NULL,
  new_status    text NOT NULL,
  reason        text NOT NULL,
  changed_at    timestamptz NOT NULL DEFAULT now()
);

INSERT INTO authority_status_audit (source_id, old_status, new_status, reason)
SELECT id, automation_status, 'candidate',
       'demoted: status was self-certified by the ingester, not by review'
FROM authority_sources
WHERE automation_status = 'cleared';

-- 2. Demote.
UPDATE authority_sources
   SET automation_status = 'candidate',
       updated_at = now()
 WHERE automation_status = 'cleared';

-- 3. Null out review dates the ingester wrote, so "reviewed" means reviewed.
UPDATE authority_sources
   SET last_reviewed_at = NULL
 WHERE last_reviewed_at IS NOT NULL;

COMMIT;

-- Verify:
--   SELECT automation_status, count(*) FROM authority_sources GROUP BY 1;
--   SELECT count(*) FROM authority_status_audit;
--
-- Promotion path (deliberate, one source at a time, with a recorded reason):
--   INSERT INTO authority_status_audit(source_id, old_status, new_status, reason)
--     VALUES ('us-xx-yyy','candidate','cleared','robots+terms reviewed by <name> on <date>: <finding>');
--   UPDATE authority_sources SET automation_status='cleared', last_reviewed_at=current_date
--     WHERE id='us-xx-yyy';
