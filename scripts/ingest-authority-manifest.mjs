import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import pg from "pg";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const sourceId = required("SOURCE_ID");
const jurisdiction = required("JURISDICTION");
const corpusType = required("CORPUS_TYPE");
const publisher = required("PUBLISHER");
const officialUrl = required("OFFICIAL_URL");
const manifest = JSON.parse(await readFile(required("MANIFEST_FILE"), "utf8"));
const minimum = Number(process.env.MINIMUM_ITEMS || 1);
if (!Array.isArray(manifest) || manifest.length < minimum) throw new Error(`Incomplete manifest: ${manifest.length} < ${minimum}`);

const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const adapter = process.env.ADAPTER || "official-manifest-downloads";
const concurrency = Math.max(1, Math.min(8, Number(process.env.CONCURRENCY || 1)));
const pool = new pg.Pool({ connectionString: required("DATABASE_URL"), max: concurrency + 2, application_name: sourceId });

/**
 * Where raw artifacts land.
 *
 * `AUTHORITY_FS_ROOT` set  → the VPS disk, at <root>/<object_key>.
 * unset                    → Cloudflare R2, as before.
 *
 * The object key is IDENTICAL under both, which is the whole point: a row in
 * `authority_raw_objects` written against R2 still resolves after the move,
 * because the key was always a relative path and only the thing it was relative
 * to changed. Nothing in the database needs rewriting to follow the corpus.
 *
 * Ife's call, 6 August 2026: the corpus keeps growing while the product runs on
 * the open snapshot, so it should grow somewhere that is not billed per byte.
 * 120 GB free against a 22 GB corpus; revisit if that margin closes.
 *
 * ONE THING IS LOST in the move. R2 carried `sha256` and `source` as object
 * metadata alongside every artifact. A filesystem has no equivalent, and
 * inventing sidecar files would double the object count for data the database
 * already holds in `authority_raw_objects.sha256`. So the check below verifies
 * byte length on disk and leaves the digest to the row that recorded it.
 */
const fsRoot = process.env.AUTHORITY_FS_ROOT;
const bucket = fsRoot ? null : required("CLOUDFLARE_R2_BUCKET");
const s3 = fsRoot
  ? null
  : new S3Client({
      region: "auto",
      endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
      credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
    });

/** Byte length of a stored artifact, or null when it is not there at all. */
async function storedLength(key) {
  if (fsRoot) {
    try {
      return (await stat(join(fsRoot, key))).size;
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  }
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  return Number(head.ContentLength);
}

async function store(key, bytes, contentType, sha) {
  if (fsRoot) {
    const path = join(fsRoot, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
    return;
  }
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType, Metadata: { sha256: sha, source: sourceId } }));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const requestDelayMs = Number(process.env.REQUEST_DELAY_MS || 0);
const throttleMs = Number(process.env.THROTTLE_MS || 30_000);
const attempts = Number(process.env.MAX_ATTEMPTS || 10);

// Several official hosts sit behind a WAF that answers bursts with 403/429 and
// needs tens of seconds to cool down.  Backing off in milliseconds just burns
// the retry budget against a block that is still in force.
async function download(url) {
  let last;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let status = 0;
    try {
      const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(120_000) });
      status = response.status;
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 200) throw new Error(`Artifact too small: ${bytes.length} ${url}`);
      return { bytes, finalUrl: response.url, contentType: (response.headers.get("content-type") || "application/octet-stream").split(";")[0] };
    } catch (error) {
      last = error;
      const throttled = status === 403 || status === 429;
      const delay = throttled ? throttleMs + (attempt - 1) * 15_000 : attempt * 1000;
      if (throttled) console.log(JSON.stringify({ throttled: status, delayMs: delay, attempt, url }));
      await sleep(delay);
    }
  }
  throw last;
}

// Artifacts whose official host rejects the worker's plain fetch are captured upstream
// (curl_cffi on the VPS) and shipped as local files; item.url stays the official URL.
async function load(item) {
  if (!item.file) return download(item.url);
  const bytes = new Uint8Array(await readFile(item.file));
  if (bytes.length < 200) throw new Error(`Artifact too small: ${bytes.length} ${item.file}`);
  return { bytes, finalUrl: item.url, contentType: item.contentType || "application/octet-stream" };
}

const expectPdf = process.env.EXPECT_PDF === "1";

try {
  // An ingester must never certify its own permission. New sources enter as
  // 'candidate'; promotion to 'cleared' is a reviewed, human decision. On
  // conflict the status is left ALONE - the crawler neither grants nor revokes
  // a judgement a person made. last_reviewed_at is likewise not written here,
  // because a crawl is not a review.
  await pool.query(
    `insert into authority_sources(id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note)
     values($1,$2,$3,$4,$5,$6,'candidate',$4,'Continuous',$7)
     on conflict(id) do update set history_note=excluded.history_note,updated_at=now()`,
    [sourceId, jurisdiction, corpusType, publisher, officialUrl, adapter, process.env.HISTORY_NOTE || "Official source artifacts with a completeness-gated manifest."],
  );
  await pool.query(`update authority_crawl_runs set status='failed',finished_at=now() where source_id=$1 and status='running'`, [sourceId]);
  const runId = (await pool.query(`insert into authority_crawl_runs(source_id,run_kind,artifacts_planned) values($1,'backfill',$2) returning id`, [sourceId, manifest.length])).rows[0].id;

  let cursor = 0;
  let done = 0;
  // A single unreachable artifact must not abort a 18,837-item run. Record it
  // and carry on; the run fails only if failures exceed the tolerance, so a
  // systematically wrong URL convention still surfaces loudly rather than
  // being written off as scattered noise.
  const failures = [];
  const maxFailRatio = Number(process.env.MAX_FAILURE_RATIO || 0.02);
  async function worker() {
    for (;;) {
      const index = cursor++;
      if (index >= manifest.length) return;
      const item = manifest[index];
      try {
        await handle(item, index);
      } catch (error) {
        failures.push({ stable: item.stable, url: item.url || item.file, error: String(error).slice(0, 200) });
        done++;
        if (failures.length > Math.max(25, manifest.length * maxFailRatio)) {
          throw new Error(`Too many item failures (${failures.length}/${done}); last: ${String(error).slice(0, 160)}`);
        }
      }
    }
  }

  async function handle(item, index) {
    {
      if ((!item.url && !item.file) || !item.stable) throw new Error(`Invalid manifest row ${index}`);
      const prior = await pool.query(`select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 limit 1`, [sourceId, item.stable]);
      if (prior.rowCount) {
        const length = await storedLength(prior.rows[0].object_key);
        if (length !== Number(prior.rows[0].byte_length)) throw new Error(`Stored artifact mismatch ${item.stable} (${length} vs ${prior.rows[0].byte_length})`);
        await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1 where id=$1`, [runId]);
        done++;
        return;
      }
      if (requestDelayMs && !item.file) await sleep(requestDelayMs);
      const artifact = await load(item);
      const isPdf = new TextDecoder().decode(artifact.bytes.slice(0, 5)) === "%PDF-";
      if (expectPdf && !isPdf) throw new Error(`Expected PDF, got ${artifact.contentType} for ${item.stable}`);
      const sha = createHash("sha256").update(artifact.bytes).digest("hex");
      const revision = createHash("sha256").update(`${sourceId}\0${item.stable}\0${sha}`).digest("hex");
      const extension = item.extension || (isPdf ? "pdf" : artifact.contentType.includes("html") ? "html" : artifact.contentType.includes("json") ? "json" : artifact.contentType.includes("text") ? "txt" : "bin");
      const contentType = isPdf ? "application/pdf" : artifact.contentType;
      const key = `${prefix}/authority-index/us-state/${sourceId}/${item.stable}/${revision}.${extension}`;
      await store(key, artifact.bytes, contentType, sha);
      if ((await storedLength(key)) !== artifact.bytes.length) throw new Error(`Write-back mismatch ${item.stable}`);
      await pool.query(
        `insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,retrieved_at,crawl_run_id,metadata)
         values($1,$2,$3,$4,$5,$6,$7,$8,now(),$9,$10::jsonb) on conflict(source_id,stable_id,sha256) do nothing`,
        [sourceId, item.stable, revision, item.url || item.file, key, sha, artifact.bytes.length, contentType, runId, JSON.stringify({ finalUrl: artifact.finalUrl, ...(item.metadata || {}) })],
      );
      await pool.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb where id=$1`, [runId, JSON.stringify({ completed: done + 1 })]);
      done++;
      if (done % 25 === 0 || done === manifest.length) console.log(JSON.stringify({ completed: done, total: manifest.length }));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now() where id=$1`, [runId]);
  if (failures.length) {
    await pool.query(`update authority_crawl_runs set checkpoint=$2::jsonb where id=$1`,
      [runId, JSON.stringify({ completed: done, failures: failures.length, sample: failures.slice(0, 50) })]);
    console.log(JSON.stringify({ itemFailures: failures.length, sample: failures.slice(0, 20) }));
  }
  console.log(JSON.stringify({ completed: true, sourceId, artifacts: manifest.length,
                               ingested: manifest.length - failures.length, failures: failures.length, runId }));
} finally {
  await pool.end();
}
