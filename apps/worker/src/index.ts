import { closeDatabase, database } from "@getech/database";

const workerId = `${process.env.RENDER_SERVICE_NAME ?? "local-worker"}:${process.pid}`;
let stopping = false;

async function claimJob() {
  const client = await database().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `SELECT id, kind, payload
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
    return job as { id: string; kind: string; payload: unknown };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function execute(job: { id: string; kind: string; payload: unknown }) {
  if (job.kind !== "system.healthcheck") {
    throw new Error(`Unsupported job kind: ${job.kind}`);
  }
  return { ok: true, workerId, received: job.payload };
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
