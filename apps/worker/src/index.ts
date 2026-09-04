import { closeDatabase, database } from "@getech/database";
import { createHash, createHmac } from "node:crypto";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { executeAuthorityJob } from "./authority-ingestion";

const workerId = `${process.env.RENDER_SERVICE_NAME ?? "local-worker"}:${process.pid}`;
let stopping = false;
let lastHeartbeat = 0;
let lastAttachmentCleanup = 0;

async function purgeExpiredResearchHistory(): Promise<void> {
  await database().query(`delete from pilot_research_history where expires_at <= now()`);
  // Unlike the append-only audit ledger, login IP observations have a hard
  // retention limit. Run this on the worker clock so dormant/ended pilots are
  // purged even when nobody logs in again.
  await database().query(`delete from pilot_login_observations where expires_at <= now()`);
}

async function purgeExpiredAttachments(): Promise<void> {
  if (Date.now() - lastAttachmentCleanup < 60 * 60_000) return;
  lastAttachmentCleanup = Date.now();
  await purgeExpiredResearchHistory();
  const endpoint = process.env.CLOUDFLARE_R2_ENDPOINT;
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  const bucket = process.env.CLOUDFLARE_R2_BUCKET;
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) return;
  const storage = new S3Client({ region: "auto", endpoint, credentials: { accessKeyId, secretAccessKey } });
  const expired = await database().query<{ id: string; object_key: string }>(
    `select id, object_key from research_attachments where expires_at <= now() order by expires_at limit 100`,
  );
  for (const item of expired.rows) {
    await storage.send(new DeleteObjectCommand({ Bucket: bucket, Key: item.object_key }));
    await database().query(`delete from research_attachments where id=$1`, [item.id]);
  }
}

async function sendHeartbeat(): Promise<void> {
  const url = process.env.ADMIN_TELEMETRY_URL;
  const deploymentId = process.env.ADMIN_TELEMETRY_DEPLOYMENT_ID;
  const secret = process.env.ADMIN_TELEMETRY_SECRET;
  if (!url || !deploymentId || !secret || Date.now() - lastHeartbeat < 60_000) return;
  lastHeartbeat = Date.now();
  const counts = await database().query(
    `select
       (select count(*)::int from pilot_sessions where revoked_at is null and expires_at > now() and last_seen_at > now() - interval '15 minutes') as active_users,
       (select coalesce(sum(research_runs),0)::int from pilot_usage_daily where usage_date=current_date) as research_runs,
       (select count(*)::int from jobs where status = 'queued') as jobs_queued,
       (select count(*)::int from jobs where status = 'failed') as jobs_failed`,
  );

  // WHAT ACTUALLY WENT WRONG FOR A USER, which this heartbeat used to send as a
  // hardcoded empty array.
  //
  // `jobs_failed` above counts WORKER jobs — attachment cleanup and the like.
  // It says nothing about research, and research is the product. Measured
  // 2026-09-01: the pilot user had three failed alignments and nine runs that
  // completed with zero findings, and the admin dashboard reported the service
  // healthy across all 28 days it had been watching, because the only failure
  // signal it ever received was about background jobs.
  //
  // The window is deliberately longer than the 60s heartbeat interval. A
  // failure that happened between two beats would otherwise be reported once
  // and vanish, and the admin side takes the GREATEST occurrence count it has
  // seen, so a repeated report is idempotent rather than a double count.
  const failures = await database().query<{ code: string; fingerprint: string; n: number }>(
    `select
       coalesce(metadata->>'code', 'unspecified') as code,
       event_type || ':' || coalesce(metadata->>'code', 'unspecified') as fingerprint,
       count(*)::int as n
     from pilot_audit_events
     where outcome = 'failed' and created_at > now() - interval '1 hour'
     group by 1, 2
     order by n desc
     limit 20`,
  );

  // A run that finished and found nothing is not an error anywhere in the
  // system — no exception, no failure row — and it is the outcome the user
  // actually feels. It gets its own fingerprint so it shows up beside real
  // failures instead of hiding inside a completion count.
  const empty = await database().query<{ n: number }>(
    `select count(*)::int as n from pilot_audit_events
      where event_type = 'research.run' and outcome = 'completed'
        and coalesce((metadata->>'findings')::int, 0) = 0
        and created_at > now() - interval '1 hour'`,
  );

  // THE ADMIN SCHEMA IS STRICT, AND SILENTLY SO. error_fingerprints enforces
  //   code        ~ '^[A-Z][A-Z0-9_.-]{2,63}$'   — upper case, 3 to 64 chars
  //   fingerprint char(64) ~ '^[a-f0-9]{64}$'    — a FULL sha256 hex digest
  // A value outside either raises a check violation inside the telemetry
  // endpoint's transaction, so the whole heartbeat fails — and the deployment
  // then goes stale for want of a heartbeat, turning an error report into an
  // apparent outage. Verified against the live schema before shipping: the
  // first version of this sent lower-case codes and a 32-character hash, and
  // every heartbeat carrying an error would have been rejected.
  const codeFor = (raw: string): string => {
    const upper = raw.toUpperCase().replace(/[^A-Z0-9_.-]/g, "_").replace(/^[^A-Z]+/, "");
    const bounded = (upper || "UNSPECIFIED").slice(0, 64);
    return bounded.length >= 3 ? bounded : "UNSPECIFIED";
  };
  const digest = (value: string) => createHash("sha256").update(value).digest("hex");

  const fingerprints = failures.rows.map((row) => ({
    code: codeFor(row.code),
    hash: digest(row.fingerprint),
    count: Number(row.n),
  }));
  const emptyRuns = Number(empty.rows[0]?.n ?? 0);
  if (emptyRuns > 0) {
    fingerprints.push({
      code: "RESEARCH.NO_FINDINGS",
      hash: digest("research.run:no_findings"),
      count: emptyRuns,
    });
  }
  const row = counts.rows[0];
  const raw = JSON.stringify({
    timestamp: new Date().toISOString(),
    version: (process.env.RENDER_GIT_COMMIT || 'local').slice(0, 40),
    // Degraded when RESEARCH is failing, not only when a background job is.
    // The old test could never fire for a user-visible problem.
    status: Number(row.jobs_failed) > 0 || fingerprints.length > 0 ? 'degraded' : 'healthy',
    latencyMs: 0,
    activeUsers: Number(row.active_users),
    researchRuns: Number(row.research_runs),
    jobsQueued: Number(row.jobs_queued),
    jobsFailed: Number(row.jobs_failed),
    errorFingerprints: fingerprints,
  });
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-getech-deployment': deploymentId, 'x-getech-signature': signature }, body: raw, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Admin telemetry returned ${response.status}`);
}

async function claimJob() {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id, kind, payload, attempts, max_attempts
         FROM jobs
       WHERE attempts < max_attempts
         AND (
           (status = 'queued' AND run_after <= now())
           OR (status = 'running' AND locked_at < now() - interval '10 minutes')
         )
        ORDER BY priority DESC, created_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1`
    );
    const job = result.rows[0];
    if (!job) {
      await client.query("COMMIT");
      return undefined;
    }
    await client.query(
      `UPDATE jobs
          SET status = 'running', locked_at = now(), locked_by = $2,
              attempts = attempts + 1, updated_at = now()
        WHERE id = $1`,
      [job.id, workerId]
    );
    await client.query("COMMIT");
    return job as { id: string; kind: string; payload: unknown; attempts?: number; max_attempts?: number };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function execute(job: { id: string; kind: string; payload: unknown; attempts?: number; max_attempts?: number }) {
  if (job.kind === "system.healthcheck") return { ok: true, workerId, received: job.payload };
  if (job.kind === "authority.ingest") return executeAuthorityJob(job);
  throw new Error(`Unsupported job kind: ${job.kind}`);
}

async function complete(id: string, result: unknown) {
  await database().query(
    `UPDATE jobs SET status = 'completed', result = $2::jsonb, completed_at = now(), updated_at = now()
      WHERE id = $1 AND locked_by = $3`,
    [id, JSON.stringify(result), workerId]
  );
}

async function fail(id: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown worker failure";
  await database().query(
    `UPDATE jobs
        SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'queued' END,
            last_error = $2, run_after = now() + interval '30 seconds',
            locked_at = NULL, locked_by = NULL, updated_at = now()
      WHERE id = $1 AND locked_by = $3`,
    [id, message.slice(0, 2000), workerId]
  );
}

async function run() {
  while (!stopping) {
    try { await sendHeartbeat(); } catch (error) { console.error(error instanceof Error ? error.message : error); }
    try { await purgeExpiredAttachments(); } catch (error) { console.error(error instanceof Error ? error.message : error); }
    const job = await claimJob();
    if (!job) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      continue;
    }
    try {
      await complete(job.id, await execute(job));
    } catch (error) {
      await fail(job.id, error);
    }
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => { stopping = true; });
}

run()
  .then(closeDatabase)
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    await closeDatabase();
    process.exitCode = 1;
  });
