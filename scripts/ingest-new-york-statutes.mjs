import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import fs from "node:fs";
import pg from "pg";

const { Pool } = pg;
const ID = "us-ny-openleg-laws";
const API = "https://legislation.nysenate.gov/api/3/laws";
const PREFIX = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const UA = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (public-law archive; ife@getech.dev)";
const env = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const saved = fs.readFileSync("/tmp/nys-openleg-key.txt", "utf8").trim();
const apiKey = saved.includes("=") ? saved.slice(saved.indexOf("=") + 1).trim() : saved;
const pool = new Pool({ connectionString: env("DATABASE_URL"), max: 4, application_name: "new-york-statutes" });
const s3 = new S3Client({ region: "auto", endpoint: env("CLOUDFLARE_R2_ENDPOINT"), credentials: { accessKeyId: env("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: env("CLOUDFLARE_R2_SECRET_ACCESS_KEY") } });
const bucket = env("CLOUDFLARE_R2_BUCKET");

async function getJson(url) {
  let last;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const target = new URL(url);
      target.searchParams.set("key", apiKey);
      const response = await fetch(target, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(180_000) });
      if (!response.ok) throw new Error(`${response.status} ${target.origin}${target.pathname}`);
      const body = await response.json();
      if (!body.success) throw new Error(`API rejected ${target.pathname}`);
      return body;
    } catch (error) { last = error; }
  }
  throw last;
}

try {
  const inventory = await getJson(`${API}?limit=1000`);
  const laws = inventory.result.items.sort((a, b) => a.lawId.localeCompare(b.lawId));
  if (laws.length < 130) throw new Error(`Unexpected law inventory: ${laws.length}`);
  await pool.query(
    `insert into authority_sources (id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at)
     values ($1,'us-ny','statute','New York State Senate Open Legislation',$2,'new-york-openleg-complete-laws','cleared',
       'New York State Senate Open Legislation; raw API response retained.','Weekly','Complete current consolidated and unconsolidated law inventory from the Laws API.',current_date)
     on conflict (id) do update set adapter=excluded.adapter,automation_status='cleared',history_note=excluded.history_note,last_reviewed_at=current_date,updated_at=now()`,
    [ID, API],
  );
  const run = (await pool.query(`insert into authority_crawl_runs (source_id,run_kind,artifacts_planned,checkpoint) values ($1,'backfill',$2,'{}') returning id`, [ID, laws.length])).rows[0].id;
  for (let index = 0; index < laws.length; index++) {
    const info = laws[index];
    const stableId = `law/${info.lawId}`;
    const prior = await pool.query(`select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 order by retrieved_at desc limit 1`, [ID, stableId]);
    if (prior.rowCount) {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: prior.rows[0].object_key }));
      if (Number(head.ContentLength) !== Number(prior.rows[0].byte_length)) throw new Error(`R2 mismatch ${stableId}`);
      await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [run, JSON.stringify({ nextIndex: index + 1 })]);
      continue;
    }
    const url = `${API}/${encodeURIComponent(info.lawId)}?full=true`;
    const body = await getJson(url);
    const bytes = Buffer.from(JSON.stringify(body));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const revision = createHash("sha256").update(`${ID}\0${stableId}\0${sha256}`).digest("hex");
    const key = `${PREFIX}/authority-index/us-state/${ID}/law/${info.lawId}/${revision}.json`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: "application/json", Metadata: { sha256, source: ID, lawid: info.lawId } }));
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    if (Number(head.ContentLength) !== bytes.length) throw new Error(`Upload mismatch ${stableId}`);
    const activeDate = body.result?.lawVersion?.activeDate || null;
    await pool.query(
      `insert into authority_raw_objects (source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,as_of_date,retrieved_at,crawl_run_id,metadata)
       values ($1,$2,$3,$4,$5,$6,$7,'application/json',$8,$9,now(),$10,$11::jsonb) on conflict (source_id,stable_id,sha256) do nothing`,
      [ID, stableId, revision, url, key, sha256, bytes.length, activeDate, activeDate, run, JSON.stringify({ ...info, officialApi: true })],
    );
    await pool.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [run, JSON.stringify({ nextIndex: index + 1 })]);
    console.log(JSON.stringify({ completed: index + 1, total: laws.length, lawId: info.lawId, bytes: bytes.length }));
  }
  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now(),updated_at=now() where id=$1`, [run]);
  console.log(JSON.stringify({ completed: true, sourceId: ID, runId: run, artifacts: laws.length }));
} finally { await pool.end(); }
