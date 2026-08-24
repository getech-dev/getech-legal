import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";
const { Pool } = pg,
  ID = "us-va-code",
  ROOT = "https://law.lis.virginia.gov/law-library/",
  PREFIX = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(
    /^\/+|\/+$/g,
    "",
  ),
  env = (n) =>
    process.env[n] ||
    (() => {
      throw Error(`${n} required`);
    })();
const pool = new Pool({
    connectionString: env("DATABASE_URL"),
    max: 3,
    application_name: "virginia-statutes",
  }),
  s3 = new S3Client({
    region: "auto",
    endpoint: env("CLOUDFLARE_R2_ENDPOINT"),
    credentials: {
      accessKeyId: env("CLOUDFLARE_R2_ACCESS_KEY_ID"),
      secretAccessKey: env("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
    },
  }),
  bucket = env("CLOUDFLARE_R2_BUCKET");
async function get(u) {
  let e;
  for (let i = 0; i < 5; i++)
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw Error(`${r.status} ${u}`);
      return new Uint8Array(await r.arrayBuffer());
    } catch (x) {
      e = x;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  throw e;
}
try {
  const html = new TextDecoder().decode(await get(ROOT)),
    urls = [
      ...new Set(
        [...html.matchAll(/href=["']([^"']+\.(?:pdf|csv))["']/gi)]
          .map((m) => new URL(m[1], ROOT).toString())
          .filter((u) =>
            /\/CSV\/CoVTitle_[^/]+\.csv$/i.test(new URL(u).pathname),
          ),
      ),
    ].sort();
  if (urls.length < 75)
    throw Error(`Unexpected library inventory ${urls.length}`);
  await pool.query(
    `insert into authority_sources(id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at) values($1,'us-va','statute','Virginia General Assembly',$2,'virginia-law-library','cleared','Virginia General Assembly Legislative Information System','Continuous','Complete title-level machine-readable CSV downloads from the Virginia Law Library; redundant publisher PDF links are not required.',current_date) on conflict(id) do update set automation_status='cleared',history_note=excluded.history_note,last_reviewed_at=current_date,updated_at=now()`,
    [ID, ROOT],
  );
  await pool.query(
    `update authority_crawl_runs set status='failed',finished_at=now() where source_id=$1 and status='running'`,
    [ID],
  );
  const run = (
    await pool.query(
      `insert into authority_crawl_runs(source_id,run_kind,artifacts_planned) values($1,'backfill',$2) returning id`,
      [ID, urls.length],
    )
  ).rows[0].id;
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i],
      name = decodeURIComponent(new URL(url).pathname.split("/").at(-1)),
      ext = "csv",
      title = name.replace(/^(?:CoV)?Title_?/i, "").replace(/\.csv$/i, ""),
      stable = `title/${title}/${ext}`,
      prior = await pool.query(
        `select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 limit 1`,
        [ID, stable],
      );
    if (prior.rowCount) {
      const h = await s3.send(
        new HeadObjectCommand({
          Bucket: bucket,
          Key: prior.rows[0].object_key,
        }),
      );
      if (Number(h.ContentLength) !== Number(prior.rows[0].byte_length))
        throw Error(`R2 mismatch ${stable}`);
      await pool.query(
        `update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1 where id=$1`,
        [run],
      );
      continue;
    }
    const bytes = await get(url);
    if (
      bytes.length < 100 ||
      (ext === "pdf" && new TextDecoder().decode(bytes.slice(0, 4)) !== "%PDF")
    )
      throw Error(`Invalid ${ext} ${url}`);
    const sha = createHash("sha256").update(bytes).digest("hex"),
      rev = createHash("sha256")
        .update(`${ID}\0${stable}\0${sha}`)
        .digest("hex"),
      key = `${PREFIX}/authority-index/us-state/${ID}/${stable}/${rev}.${ext}`,
      type = "text/csv";
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: type,
        Metadata: { sha256: sha, source: ID },
      }),
    );
    const head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (Number(head.ContentLength) !== bytes.length)
      throw Error(`Upload mismatch ${stable}`);
    await pool.query(
      `insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,retrieved_at,crawl_run_id,metadata) values($1,$2,$3,$4,$5,$6,$7,$8,now(),$9,$10::jsonb) on conflict(source_id,stable_id,sha256) do nothing`,
      [
        ID,
        stable,
        rev,
        url,
        key,
        sha,
        bytes.length,
        type,
        run,
        JSON.stringify({ title, format: ext }),
      ],
    );
    await pool.query(
      `update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb where id=$1`,
      [run, JSON.stringify({ nextIndex: i + 1 })],
    );
    console.log(
      JSON.stringify({
        completed: i + 1,
        total: urls.length,
        title,
        format: ext,
        bytes: bytes.length,
      }),
    );
  }
  await pool.query(
    `update authority_crawl_runs set status='completed',finished_at=now() where id=$1`,
    [run],
  );
  console.log(
    JSON.stringify({
      completed: true,
      sourceId: ID,
      artifacts: urls.length,
      runId: run,
    }),
  );
} finally {
  await pool.end();
}
