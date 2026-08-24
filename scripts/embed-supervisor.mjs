// Drive embed-open-us-law.mjs through a large snapshot in bounded batches.
//
// WHY A SUPERVISOR. The embedder is already resumable by act_id, so the risk on
// the 2M-section statute snapshot is not losing work — it is one process
// holding the field for hours with no checkpoint anyone can inspect and no safe
// moment to stop it. This runs it in capped passes. Each pass ends cleanly, the
// count is read back from the VECTOR DATABASE rather than from the embedder's
// own tally, and progress is written to a status file that can be read in one
// line without tailing a log.
//
// WHY THE COUNT COMES FROM THE DATABASE. The embedder's `embedded` figure
// double-counts: workers share a keyset cursor, so two can pick up the same page
// and both count rows that `on conflict do nothing` then collapses. Measured
// 2026-08-06 — California reported 707 embedded for a 643-row corpus while the
// table held exactly 643. The table is the authority; the tally is a progress
// indicator only.
//
// MEMORY. The HNSW index is created BEFORE this runs, so vectors are indexed
// incrementally as they insert and peak memory stays bounded by
// maintenance_work_mem instead of growing with the corpus. Nothing here holds a
// batch of vectors in memory.
//
// Runs INSIDE getech-authority-store, which already has DATABASE_URL,
// OPENAI_API_KEY and the embedder itself.
//
// Usage:
//   node /app/embed-supervisor.mjs [--snapshot v2026.07] [--batch 50000]
import { spawn } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import pg from "pg";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const SNAPSHOT = arg("snapshot", "v2026.07");
const BATCH = Number(arg("batch", 50_000));        // rows per pass
const PAUSE_MS = Number(arg("pause", 20)) * 1000;  // between passes
const CONCURRENCY = arg("concurrency", "2");
const EMBED_BATCH = arg("embed-batch", "64");
const STATUS = arg("status", "/authority-store/embed-supervisor.status.json");
const LOGFILE = arg("log", "/authority-store/embed-supervisor.log");

const required = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const src = new pg.Pool({ connectionString: required("DATABASE_URL"), application_name: "embed-supervisor-src" });
const vec = new pg.Pool({ connectionString: required("VECTOR_DATABASE_URL"), application_name: "embed-supervisor-vec" });

const now = () => new Date().toISOString();
function log(msg) {
  const line = `${now()} ${msg}`;
  console.log(line);
  try { appendFileSync(LOGFILE, line + "\n"); } catch { /* log file is a convenience, not a dependency */ }
}

const vecCount = async () => Number((await vec.query(
  `select count(*)::bigint n from section_embeddings where snapshot_version = $1`, [SNAPSHOT])).rows[0].n);
const srcCount = async () => Number((await src.query(
  `select count(*)::bigint n from open_us_law_sections where snapshot_version = $1`, [SNAPSHOT])).rows[0].n);

function writeStatus(fields) {
  try { writeFileSync(STATUS, JSON.stringify({ ...fields, updated: now() }, null, 2)); }
  catch (error) { log(`status write failed: ${error}`); }
}

/** One capped pass. Resolves with the embedder's exit code and its summary line. */
function runPass() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["/app/embed-open-us-law.mjs"], {
      env: { ...process.env, SNAPSHOT_VERSION: SNAPSHOT, EMBED_CONCURRENCY: CONCURRENCY,
             EMBED_BATCH, EMBED_MAX_ROWS: String(BATCH) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let summary = "";
    const scan = (buf) => {
      for (const line of String(buf).split("\n")) {
        const t = line.trim();
        if (t.startsWith("{") && t.includes("completed")) summary = t.slice(0, 300);
      }
    };
    child.stdout.on("data", scan);
    child.stderr.on("data", scan);
    child.on("close", (code) => resolve({ code, summary }));
  });
}

const total = await srcCount();
if (!total) { log(`FATAL: no source rows for ${SNAPSHOT}`); process.exit(1); }

const startCount = await vecCount();
const started = Date.now();
log(`start: ${startCount}/${total} embedded for ${SNAPSHOT} (batch ${BATCH})`);

let stalls = 0;
for (;;) {
  const before = await vecCount();
  if (before >= total) {
    log(`COMPLETE: ${before}/${total}`);
    writeStatus({ snapshot: SNAPSHOT, embedded: before, total, pct: 100, state: "complete" });
    break;
  }

  const { code, summary } = await runPass();
  const after = await vecCount();
  const gained = after - before;
  const mins = (Date.now() - started) / 60000;
  const rate = (after - startCount) / Math.max(mins, 0.01);
  const eta = (total - after) / Math.max(rate, 1);

  log(`pass rc=${code} +${gained} -> ${after}/${total} (${(100 * after / total).toFixed(1)}%) ${rate.toFixed(0)}/min eta ${eta.toFixed(0)}min`);
  if (summary) log(`  ${summary}`);

  writeStatus({
    snapshot: SNAPSHOT, embedded: after, total, pct: Number((100 * after / total).toFixed(2)),
    ratePerMin: Math.round(rate), etaMinutes: Math.round(eta),
    lastPassGained: gained, lastExitCode: code, stalls, state: "running",
  });

  // A pass that adds nothing means every remaining row is failing identically —
  // in practice auth, quota or the vector DB being gone. Retrying that in a
  // tight loop only burns the rate limit, so back off hard and stop after three.
  if (gained <= 0) {
    stalls += 1;
    log(`  no progress (stall ${stalls}/3)`);
    if (stalls >= 3) {
      log("ABORT: three consecutive passes added nothing");
      writeStatus({ snapshot: SNAPSHOT, embedded: after, total, state: "stalled", stalls });
      process.exitCode = 2;
      break;
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS * 15));
  } else {
    stalls = 0;
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
}

await src.end();
await vec.end();
