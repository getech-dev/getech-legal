import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";
import { createHash } from "node:crypto";

const USER_AGENT = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (internal archival; ife@getech.dev)";
const PREFIX = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const { Pool } = pg;

const sources = [
  {
    id: "us-wa-rcw-archive",
    corpusType: "statute",
    year: "2026",
    landing: "https://leg.wa.gov/state-laws-and-rules/state-laws-rcw/past-versions-of-state-laws/2026-rcw-archive/",
    archiveNeedle: "rcwarchive/2026",
    titleSuffix: "title.htm",
    completePdf: (url) => url.toLowerCase().includes("combinedtitle.pdf"),
    extras: ["dispositions.pdf", "rcwindex.pdf"],
  },
  {
    id: "us-wa-wac-archive",
    corpusType: "regulation",
    year: "2025",
    landing: "https://leg.wa.gov/state-laws-and-rules/state-rules-wac/past-versions-of-state-rules/2025-wac-archive/",
    archiveNeedle: "wacarchive/2025",
    titleSuffix: "title.htm",
    completePdf: (url) => /\/wac\s+[^/]+\s+title\.pdf$/i.test(decodeURIComponent(url)),
    extras: ["2025wacindex.pdf"],
  },
  {
    id: "us-wa-wac-current",
    corpusType: "regulation",
    year: "2026-08-05",
    landing: "https://app.leg.wa.gov/WAC/default.aspx",
    directCitations: true,
    extras: [],
  },
];

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function links(html, base) {
  return [...html.matchAll(/href=["']([^"']+)/gi)].map((match) => new URL(match[1].replaceAll("&amp;", "&"), base).toString().replace(/^http:/, "https:"));
}

async function fetchBytes(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${response.status} from ${new URL(url).host}`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get("content-type") || "application/octet-stream" };
}

async function fetchText(url) {
  const { bytes } = await fetchBytes(url);
  return new TextDecoder().decode(bytes);
}

function titleId(url) {
  const decoded = decodeURIComponent(url);
  const match = decoded.match(/(?:RCW|WAC)\s+([0-9]+[A-Z]?)\s+TITLE\.htm/i);
  if (!match) throw new Error(`Cannot derive title identifier from ${url}`);
  return match[1].toUpperCase();
}

async function inventory(source) {
  const landingHtml = await fetchText(source.landing);
  const all = [...new Set(links(landingHtml, source.landing))];
  if (source.directCitations) {
    return all.flatMap((url) => {
      const parsed = new URL(url);
      const cite = parsed.searchParams.get("cite");
      if (parsed.hostname !== "app.leg.wa.gov" || !/^[0-9]+[a-z]?$/i.test(cite || "")) return [];
      parsed.searchParams.set("pdf", "true");
      return [{ stableId: `title/${cite.toUpperCase()}`, url: parsed.toString() }];
    }).sort((a, b) => a.stableId.localeCompare(b.stableId, undefined, { numeric: true }));
  }
  const titlePages = all.filter((url) => url.toLowerCase().includes(source.archiveNeedle) && url.toLowerCase().endsWith(source.titleSuffix));
  const extras = all.filter((url) => source.extras.some((name) => url.toLowerCase().endsWith(name)));
  const titles = [];
  for (let index = 0; index < titlePages.length; index += 4) {
    const batch = titlePages.slice(index, index + 4);
    const resolved = await Promise.all(batch.map(async (pageUrl) => {
      const pageHtml = await fetchText(pageUrl);
      const pdf = links(pageHtml, pageUrl).find(source.completePdf);
      if (!pdf) throw new Error(`Complete-title PDF missing from ${pageUrl}`);
      return { stableId: `title/${titleId(pageUrl)}`, url: pdf };
    }));
    titles.push(...resolved);
  }
  return [
    ...extras.map((url) => ({ stableId: `supplement/${new URL(url).pathname.split("/").at(-1).toLowerCase()}`, url })),
    ...titles,
  ].sort((a, b) => a.stableId.localeCompare(b.stableId, undefined, { numeric: true }));
}

const pool = new Pool({ connectionString: requireEnv("DATABASE_URL"), max: 4, application_name: "washington-archive-ingestion" });
const s3 = new S3Client({
  region: "auto",
  endpoint: requireEnv("CLOUDFLARE_R2_ENDPOINT"),
  credentials: {
    accessKeyId: requireEnv("CLOUDFLARE_R2_ACCESS_KEY_ID"),
    secretAccessKey: requireEnv("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
  },
});
const bucket = requireEnv("CLOUDFLARE_R2_BUCKET");

async function ingest(source) {
  const artifacts = await inventory(source);
  if (artifacts.length < 50) throw new Error(`${source.id} inventory is unexpectedly small (${artifacts.length})`);
  await pool.query(
    `insert into authority_sources (id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at)
     values ($1,'us-wa',$2,'Washington State Legislature',$3,'washington-certified-archive','candidate',
       'Washington State Legislature, Office of the Code Reviser','Annual certified archive',$4,current_date)
     on conflict (id) do update set official_url=excluded.official_url,updated_at=now()`,
    [source.id, source.corpusType, source.landing, source.directCitations ? `Current complete-title PDF snapshot retrieved ${source.year}.` : `Certified ${source.year} complete-title PDF snapshot.`],
  );
  const runResult = await pool.query(
    `insert into authority_crawl_runs (source_id,run_kind,artifacts_planned,checkpoint)
     values ($1,'backfill',$2,'{}'::jsonb) returning id`,
    [source.id, artifacts.length],
  );
  const runId = runResult.rows[0].id;
  for (let index = 0; index < artifacts.length; index += 1) {
    const artifact = artifacts[index];
    const prior = await pool.query(`select id from authority_raw_objects where source_id=$1 and stable_id=$2 and metadata->>'archiveYear'=$3 limit 1`, [source.id, artifact.stableId, source.year]);
    if (prior.rowCount) {
      await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [runId, JSON.stringify({ nextIndex: index + 1 })]);
      continue;
    }
    const { bytes, contentType } = await fetchBytes(artifact.url);
    if (bytes.length < 1_000 || new TextDecoder().decode(bytes.slice(0, 4)) !== "%PDF") throw new Error(`Invalid PDF for ${source.id}/${artifact.stableId}`);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const revisionId = createHash("sha256").update(`${source.id}\0${artifact.stableId}\0${source.year}\0${sha256}`).digest("hex");
    const objectKey = `${PREFIX}/authority-index/us-state/${source.id}/${source.year}/${artifact.stableId}/${revisionId}.pdf`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey, Body: bytes, ContentType: "application/pdf", Metadata: { sha256, revision: revisionId, source: source.id, archiveyear: source.year } }));
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(
        `insert into authority_raw_objects (source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,as_of_date,retrieved_at,crawl_run_id,metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,current_timestamp,$11,$12::jsonb)
         on conflict (source_id,stable_id,sha256) do nothing`,
        [source.id, artifact.stableId, revisionId, artifact.url, objectKey, sha256, bytes.length, contentType, source.year, null, runId, JSON.stringify({ archiveYear: source.year, certifiedArchive: true })],
      );
      await client.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`, [runId, JSON.stringify({ nextIndex: index + 1 })]);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
    console.log(JSON.stringify({ source: source.id, completed: index + 1, total: artifacts.length, bytes: bytes.length }));
  }
  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now(),updated_at=now() where id=$1`, [runId]);
  return { source: source.id, runId, artifacts: artifacts.length };
}

try {
  const results = [];
  for (const source of sources) results.push(await ingest(source));
  console.log(JSON.stringify({ completed: true, results }));
} finally {
  await pool.end();
}
