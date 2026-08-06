import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";
const { Pool } = pg,
  ID = "us-va-admin-code",
  API = "https://law.lis.virginia.gov/api",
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
    application_name: "virginia-regulations",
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
async function json(path) {
  let e;
  for (let i = 0; i < 5; i++)
    try {
      const r = await fetch(`${API}/${path.replace(/^\/+|\/+$/g, "")}/`, {
        signal: AbortSignal.timeout(120000),
      });
      if (!r.ok) throw Error(`${r.status} ${path}`);
      return await r.json();
    } catch (x) {
      e = x;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  throw e;
}
async function optionalJson(path) {
  try {
    return await json(path);
  } catch (error) {
    if (/^404\b/.test(error.message)) return null;
    throw error;
  }
}
async function map(items, n, fn) {
  const out = [];
  let k = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      for (;;) {
        const i = k++;
        if (i >= items.length) return;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}
function parts(s) {
  const m = String(s).match(/^([^.:]+)(?:\.([^:]+))?(?::(.+))?$/) || [];
  return [m[1] || s, m[2] || "0", m[3] || "0"];
}
try {
  const titles = await json("AdministrativeCodeGetTitleListOfJson");
  if (titles.length !== 24) throw Error(`Unexpected titles ${titles.length}`);
  await pool.query(
    `insert into authority_sources(id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at) values($1,'us-va','regulation','Virginia General Assembly',$2,'virginia-admin-code-api','cleared','Virginia General Assembly Legislative Information System','Daily','Complete Administrative Code API hierarchy and section details.',current_date) on conflict(id) do update set automation_status='cleared',last_reviewed_at=current_date,updated_at=now()`,
    [ID, `${API}/AdministrativeCodeGetTitleListOfJson/`],
  );
  await pool.query(
    `update authority_crawl_runs set status='failed',finished_at=now() where source_id=$1 and status='running'`,
    [ID],
  );
  const run = (
    await pool.query(
      `insert into authority_crawl_runs(source_id,run_kind,artifacts_planned) values($1,'backfill',$2) returning id`,
      [ID, titles.length],
    )
  ).rows[0].id;
  for (let i = 0; i < titles.length; i++) {
    const title = titles[i],
      stable = `title/${title.TitleNumber}`,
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
    const agencyTree = await json(
        `AdministrativeCodeGetAgencyListOfJson/${title.TitleNumber}`,
      ),
      agencies = await map(agencyTree.AgencyList || [], 3, async (agency) => {
        const chapterTree = await json(
            `AdministrativeCodeChapterListOfJson/${title.TitleNumber}/${agency.AgencyNumber}`,
          ),
          chapters = await map(
            (chapterTree.AgencyList?.[0]?.ChapterList || []).filter(
              (c) => c.ChapterNumber !== "Preface",
            ),
            3,
            async (chapter) => {
              const sectionTree = await optionalJson(
                  `AdministrativeCodeGetSectionListOfJson/${title.TitleNumber}/${agency.AgencyNumber}/${chapter.ChapterNumber}`,
                ),
                sections =
                  sectionTree?.AgencyList?.[0]?.ChapterList?.[0]?.Sections ||
                  [],
                details = await map(sections, 5, async (section) => {
                  if (!/^\d/.test(String(section.SectionNumber)))
                    return { summary: section, detail: null };
                  const p = parts(section.SectionNumber);
                  return await json(
                    `AdministrativeCodeGetSectionDetailsJson/${title.TitleNumber}/${agency.AgencyNumber}/${chapter.ChapterNumber}/${p[0]}/${p[1]}/${p[2]}`,
                  );
                });
              return { ...chapter, sections: details };
            },
          );
        return { ...agency, chapters };
      });
    const body = Buffer.from(
        JSON.stringify({
          source: ID,
          retrievedAt: new Date().toISOString(),
          title,
          agencies,
        }),
      ),
      sha = createHash("sha256").update(body).digest("hex"),
      rev = createHash("sha256")
        .update(`${ID}\0${stable}\0${sha}`)
        .digest("hex"),
      key = `${PREFIX}/authority-index/us-state/${ID}/${stable}/${rev}.json`;
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: body,
        ContentType: "application/json",
        Metadata: { sha256: sha, source: ID },
      }),
    );
    const head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    if (Number(head.ContentLength) !== body.length)
      throw Error(`Upload mismatch ${stable}`);
    const sectionCount = agencies.reduce(
      (a, x) => a + x.chapters.reduce((b, c) => b + c.sections.length, 0),
      0,
    );
    await pool.query(
      `insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,retrieved_at,crawl_run_id,metadata) values($1,$2,$3,$4,$5,$6,$7,'application/json',now(),$8,$9::jsonb) on conflict(source_id,stable_id,sha256) do nothing`,
      [
        ID,
        stable,
        rev,
        `${API}/AdministrativeCodeGetAgencyListOfJson/${title.TitleNumber}/`,
        key,
        sha,
        body.length,
        run,
        JSON.stringify({
          title: title.TitleNumber,
          agencies: agencies.length,
          sections: sectionCount,
        }),
      ],
    );
    await pool.query(
      `update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb where id=$1`,
      [run, JSON.stringify({ nextIndex: i + 1 })],
    );
    console.log(
      JSON.stringify({
        completed: i + 1,
        total: titles.length,
        title: title.TitleNumber,
        agencies: agencies.length,
        sections: sectionCount,
        bytes: body.length,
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
      artifacts: titles.length,
      runId: run,
    }),
  );
} finally {
  await pool.end();
}
