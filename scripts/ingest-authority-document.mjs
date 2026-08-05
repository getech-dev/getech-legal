import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const required = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const config = JSON.parse(required("AUTHORITY_DOCUMENT"));
const userAgent = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (public-law archive; ife@getech.dev)";
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const pool = new Pool({ connectionString: required("DATABASE_URL"), application_name: "authority-document-ingestion" });
const s3 = new S3Client({
  region: "auto",
  endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
  credentials: {
    accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"),
    secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
  },
});
const bucket = required("CLOUDFLARE_R2_BUCKET");

try {
  const response = await fetch(config.url, { headers: { "User-Agent": userAgent }, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${response.status} from ${config.url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 1_000 || new TextDecoder().decode(bytes.slice(0, 4)) !== "%PDF") throw new Error("Source is not a valid PDF");

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const version = config.version || new Date().toISOString().slice(0, 10);
  const revisionId = createHash("sha256").update(`${config.sourceId}\0${config.stableId}\0${version}\0${sha256}`).digest("hex");
  const objectKey = `${prefix}/authority-index/us-state/${config.sourceId}/${version}/${config.stableId}/${revisionId}.pdf`;

  await pool.query(
    `insert into authority_sources (id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at)
     values ($1,'us-wa',$2,$3,$4,'official-document','cleared',$5,$6,$7,current_date)
     on conflict (id) do update set corpus_type=excluded.corpus_type,publisher=excluded.publisher,official_url=excluded.official_url,
       automation_status=excluded.automation_status,attribution=excluded.attribution,cadence=excluded.cadence,
       history_note=excluded.history_note,last_reviewed_at=current_date,updated_at=now()`,
    [config.sourceId, config.corpusType, config.publisher, config.landing, config.attribution, config.cadence, config.historyNote],
  );
  const runResult = await pool.query(
    `insert into authority_crawl_runs (source_id,run_kind,artifacts_planned,checkpoint) values ($1,'backfill',1,'{}'::jsonb) returning id`,
    [config.sourceId],
  );
  const runId = runResult.rows[0].id;
  const prior = await pool.query(
    `select id,object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 and sha256=$3 limit 1`,
    [config.sourceId, config.stableId, sha256],
  );

  let downloaded = 0;
  let unchanged = 0;
  if (prior.rowCount) {
    unchanged = 1;
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: prior.rows[0].object_key }));
    if (Number(head.ContentLength) !== Number(prior.rows[0].byte_length)) throw new Error("Existing R2 object length does not match PostgreSQL");
  } else {
    await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: objectKey, Body: bytes, ContentType: "application/pdf",
      Metadata: { sha256, revision: revisionId, source: config.sourceId, version },
    }));
    const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
    if (Number(head.ContentLength) !== bytes.length) throw new Error("Uploaded R2 object length mismatch");
    await pool.query(
      `insert into authority_raw_objects (source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,as_of_date,retrieved_at,crawl_run_id,metadata)
       values ($1,$2,$3,$4,$5,$6,$7,'application/pdf',$8,$9,current_timestamp,$10,$11::jsonb)`,
      [config.sourceId, config.stableId, revisionId, config.url, objectKey, sha256, bytes.length, version, config.asOfDate || null, runId, JSON.stringify(config.metadata || {})],
    );
    downloaded = 1;
  }
  await pool.query(
    `update authority_crawl_runs set status='completed',artifacts_downloaded=$2,artifacts_unchanged=$3,
       checkpoint=$4::jsonb,finished_at=now(),updated_at=now() where id=$1`,
    [runId, downloaded, unchanged, JSON.stringify({ completed: 1, sha256 })],
  );
  console.log(JSON.stringify({ completed: true, sourceId: config.sourceId, runId, downloaded, unchanged, bytes: bytes.length, sha256, objectKey: prior.rows[0]?.object_key || objectKey }));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
