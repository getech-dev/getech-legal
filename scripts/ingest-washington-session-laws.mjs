import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const SOURCE_ID = "us-wa-session-laws";
const LANDING = "https://leg.wa.gov/state-laws-and-rules/state-laws-rcw/session-laws/";
const SNAPSHOT = new Date().toISOString().slice(0, 10);
const PREFIX = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const USER_AGENT = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (public-law archive; ife@getech.dev)";
const required = (name) => process.env[name] || (() => { throw new Error(`${name} is required`); })();
const pool = new Pool({ connectionString: required("DATABASE_URL"), max: 4, application_name: "washington-session-laws" });
const s3 = new S3Client({ region: "auto", endpoint: required("CLOUDFLARE_R2_ENDPOINT"), credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") } });
const bucket = required("CLOUDFLARE_R2_BUCKET");

async function get(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(180_000) });
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

try {
  const html = new TextDecoder().decode(await get(LANDING));
  const urls = [...new Set([...html.matchAll(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)]
    .map((match) => new URL(match[1].replaceAll("&amp;", "&"), LANDING).toString())
    .filter((url) => /\/media\/[^/]+\/(?:18|19|20)\d{2}(?:pam\d+|ch\d+add)\.pdf$/i.test(new URL(url).pathname)))]
    .sort((a, b) => a.localeCompare(b));
  if (urls.length < 100) throw new Error(`Session-law inventory unexpectedly small: ${urls.length}`);

  await pool.query(
    `insert into authority_sources (id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at)
     values ($1,'us-wa','session-law','Washington State Legislature',$2,'washington-session-law-volumes','cleared',
       'Washington State Legislature, Office of the Code Reviser','Check after each legislative session',
       'Official session-law volumes, including territorial laws, exposed by the Legislature archive.',current_date)
     on conflict (id) do update set official_url=excluded.official_url,last_reviewed_at=current_date,updated_at=now()`, [SOURCE_ID, LANDING]);
  const run = (await pool.query(`insert into authority_crawl_runs (source_id,run_kind,artifacts_planned,checkpoint) values ($1,'backfill',$2,'{}') returning id`, [SOURCE_ID, urls.length])).rows[0].id;

  for (let index = 0; index < urls.length; index++) {
    const url = urls[index];
    const filename = decodeURIComponent(new URL(url).pathname.split("/").at(-1)).toLowerCase();
    const year = filename.slice(0, 4);
    const stableId = `year/${year}/${filename}`;
    const prior = await pool.query(`select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 order by retrieved_at desc limit 1`, [SOURCE_ID, stableId]);
    if (prior.rowCount) {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: prior.rows[0].object_key }));
      if (Number(head.ContentLength) !== Number(prior.rows[0].byte_length)) throw new Error(`R2 mismatch: ${stableId}`);
      await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [run, JSON.stringify({ nextIndex: index + 1 })]);
      continue;
    }
    const bytes = await get(url);
    if (bytes.length < 1_000 || new TextDecoder().decode(bytes.slice(0, 4)) !== "%PDF") throw new Error(`Invalid PDF: ${url}`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const revision = createHash("sha256").update(`${SOURCE_ID}\0${stableId}\0${sha256}`).digest("hex");
    const key = `${PREFIX}/authority-index/us-state/${SOURCE_ID}/${year}/${filename}/${revision}.pdf`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: "application/pdf", Metadata: { sha256, source: SOURCE_ID, year } }));
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (Number(head.ContentLength) !== bytes.length) throw new Error(`Upload mismatch: ${stableId}`);
    await pool.query(
      `insert into authority_raw_objects (source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,as_of_date,retrieved_at,crawl_run_id,metadata)
       values ($1,$2,$3,$4,$5,$6,$7,'application/pdf',$8,null,now(),$9,$10::jsonb) on conflict (source_id,stable_id,sha256) do nothing`,
      [SOURCE_ID, stableId, revision, url, key, sha256, bytes.length, year, run, JSON.stringify({ sessionYear: year, inventorySnapshot: SNAPSHOT, official: true })]);
    await pool.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [run, JSON.stringify({ nextIndex: index + 1 })]);
    console.log(JSON.stringify({ completed: index + 1, total: urls.length, stableId, bytes: bytes.length }));
  }
  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now(),updated_at=now() where id=$1`, [run]);
  console.log(JSON.stringify({ completed: true, sourceId: SOURCE_ID, runId: run, artifacts: urls.length, snapshot: SNAPSHOT }));
} finally {
  await pool.end();
}
