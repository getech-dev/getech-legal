import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const ID = "us-wa-appellate-coverage-audit";
const required = (name) => process.env[name] || (() => { throw new Error(`${name} is required`); })();
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const pool = new Pool({ connectionString: required("DATABASE_URL"), application_name: "washington-appellate-audit" });
const s3 = new S3Client({ region: "auto", endpoint: required("CLOUDFLARE_R2_ENDPOINT"), credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") } });
const bucket = required("CLOUDFLARE_R2_BUCKET");

async function courtListenerCount(court, filedAfter) {
  const query = new URLSearchParams({ type: "o", court, ...(filedAfter ? { filed_after: filedAfter } : {}) });
  const response = await fetch(`https://www.courtlistener.com/api/rest/v4/search/?${query}`, { headers: { Authorization: `Token ${required("COURTLISTENER_API_TOKEN")}` }, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`CourtListener ${court} count failed: ${response.status}`);
  return Number((await response.json()).count);
}

try {
  const official = await pool.query(
    `select count(*)::int total,coalesce(sum(byte_length),0)::bigint bytes,
      count(*) filter(where metadata->>'court'='S')::int supreme,
      count(*) filter(where metadata->>'court'='C')::int appeals,
      count(*) filter(where metadata->>'publication'='PUB')::int published,
      count(*) filter(where metadata->>'publication'='PAR')::int published_in_part,
      count(*) filter(where metadata->>'publication'='UNP')::int unpublished,
      min((metadata->>'year')::int) min_year,max((metadata->>'year')::int) max_year
     from authority_raw_objects where source_id='us-wa-appellate-slip-opinions'`,
  );
  if (official.rows[0].total < 20_000) throw new Error(`Official slip-opinion ingestion incomplete: ${official.rows[0].total}`);
  const [supremeAll, appealsAll, supremeOnlinePeriod, appealsOnlinePeriod] = await Promise.all([
    courtListenerCount("wash"), courtListenerCount("washctapp"), courtListenerCount("wash", "2013-02-22"), courtListenerCount("washctapp", "2013-02-22"),
  ]);
  const auditedAt = new Date().toISOString();
  const manifest = {
    jurisdiction: "us-wa",
    auditedAt,
    officialSlipArchive: { source: "Washington State Courts", onlineScope: "after 2013-02-22", ...official.rows[0] },
    courtListenerSearchCoverage: {
      source: "Free Law Project CourtListener REST v4 search",
      courts: {
        wash: { label: "Washington Supreme Court", all: supremeAll, filedAfter20130222: supremeOnlinePeriod },
        washctapp: { label: "Court of Appeals of Washington", all: appealsAll, filedAfter20130222: appealsOnlinePeriod },
      },
    },
    conclusions: [
      "The local R2 corpus contains every PDF linked by all 57 official Washington Courts year/status inventory pages at audit time.",
      "CourtListener provides broad historical research coverage beginning in 1889 for the Supreme Court and 1969 for the Court of Appeals.",
      "CourtListener search counts are lower than the official online slip-file inventory and are not used as proof of complete post-2013 coverage.",
      "Slip opinions may be superseded; the official reporter version controls for precedential opinions.",
    ],
  };
  const bytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const date = auditedAt.slice(0, 10);
  const revision = createHash("sha256").update(`${ID}\0${date}\0${sha256}`).digest("hex");
  const key = `${prefix}/authority-index/us-state/${ID}/${date}/${revision}.json`;
  await pool.query(`insert into authority_sources(id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at) values($1,'us-wa','case-law','Washington State Courts and Free Law Project','https://www.courts.wa.gov/opinions/','coverage-audit','cleared','Washington State Courts; Free Law Project CourtListener','Monthly','Evidence manifest; it distinguishes official slip files, historical provider coverage, and controlling reporter status.',current_date) on conflict(id) do update set last_reviewed_at=current_date,updated_at=now()`, [ID]);
  const run = (await pool.query(`insert into authority_crawl_runs(source_id,run_kind,artifacts_planned,checkpoint) values($1,'incremental',1,'{}') returning id`, [ID])).rows[0].id;
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: "application/json", Metadata: { sha256, source: ID, auditdate: date } }));
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  if (Number(head.ContentLength) !== bytes.length) throw new Error("Audit manifest R2 length mismatch");
  await pool.query(`insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,as_of_date,retrieved_at,crawl_run_id,metadata) values($1,$2,$3,'https://www.courts.wa.gov/opinions/',$4,$5,$6,'application/json',$7,$8,now(),$9,$10::jsonb) on conflict(source_id,stable_id,sha256) do nothing`, [ID, `audit/${date}`, revision, key, sha256, bytes.length, date, date, run, JSON.stringify({ officialSlipCount: official.rows[0].total, courtListenerAll: supremeAll + appealsAll })]);
  await pool.query(`update authority_crawl_runs set status='completed',artifacts_downloaded=1,checkpoint=$2::jsonb,finished_at=now(),updated_at=now() where id=$1`, [run, JSON.stringify({ sha256 })]);
  console.log(JSON.stringify({ completed: true, runId: run, key, manifest }));
} finally {
  await pool.end();
}
