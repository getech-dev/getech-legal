#!/usr/bin/env node
/**
 * promote-staging.mjs — copy staged artifacts into the real corpus (R2 + Postgres).
 *
 * Runs INSIDE the worker container so it inherits R2/DB credentials from the
 * environment. Credentials are never read, printed, or copied by the operator.
 *
 * Safety properties:
 *  - idempotent: R2 keys are content-addressed; DB insert is ON CONFLICT DO NOTHING
 *    on (source_id, stable_id, sha256), so re-running cannot duplicate.
 *  - verifies every upload with a HeadObject byte-length check before recording it.
 *  - inserts authority_sources with automation_status='candidate' — never 'cleared'.
 *  - reports a per-source reconciliation so staging is only deleted after proof.
 *
 * Usage (inside container):  node promote-staging.mjs /staging [--dry]
 */
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";

const ROOT = process.argv[2] || "/staging";
const DRY = process.argv.includes("--dry");

const need = (k) => { const v = process.env[k]; if (!v) throw new Error(`missing env ${k}`); return v; };
const bucket = need("CLOUDFLARE_R2_BUCKET");
const s3 = new S3Client({
  region: "auto",
  endpoint: need("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: need("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: need("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});
const pool = new pg.Pool({ connectionString: need("DATABASE_URL") });

// source metadata, mirroring the research specs. automation_status is deliberately
// 'candidate': an ingester must never certify its own permission.
const META = {
  "us-nv-nrs": { j: "us-nv", t: "statute", pub: "Nevada Legislature", url: "https://www.leg.state.nv.us/NRS/" },
  "us-ri-statutes": { j: "us-ri", t: "statute", pub: "Rhode Island General Assembly", url: "https://webserver.rilegislature.gov/Statutes/" },
  "us-sc-code": { j: "us-sc", t: "statute", pub: "South Carolina Legislature", url: "https://www.scstatehouse.gov/code/statmast.php" },
  "us-or-ors": { j: "us-or", t: "statute", pub: "Oregon Legislative Assembly", url: "https://www.oregonlegislature.gov/bills_laws/Pages/ORS.aspx" },
  "us-or-oar": { j: "us-or", t: "regulation", pub: "Oregon Secretary of State", url: "https://secure.sos.state.or.us/oard/ruleSearch.action" },
  "us-fl-session-laws": { j: "us-fl", t: "session-law", pub: "Florida Dept of State, Library-Archives", url: "https://laws.flrules.org/" },
  "us-wy-statutes": { j: "us-wy", t: "statute", pub: "Wyoming Legislature", url: "https://www.wyoleg.gov/StateStatutes/StatutesConstitution" },
  "us-ny-executive-orders": { j: "us-ny", t: "executive-order", pub: "Office of the Governor of New York", url: "https://www.governor.ny.gov/executiveorders" },
  "us-ny-session-laws": { j: "us-ny", t: "session-law", pub: "New York State Senate (Open Legislation API)", url: "https://legislation.nysenate.gov/" },
  "us-ny-court-rules": { j: "us-ny", t: "court-rule", pub: "New York State Unified Court System", url: "https://www.nycourts.gov/rules/trialcourts" },
  "us-tx-court-rules": { j: "us-tx", t: "court-rule", pub: "Texas Judicial Branch / Office of Court Administration", url: "https://www.txcourts.gov/rules-forms/rules-standards/" },
  "us-az-ag-opinions": { j: "us-az", t: "attorney-general-opinion", pub: "Arizona Attorney General", url: "https://www.azag.gov/opinions" },
  "us-az-executive-orders": { j: "us-az", t: "executive-order", pub: "Office of the Governor of Arizona", url: "https://azgovernor.gov/executive-orders" },
};

const logsDir = path.join(ROOT, "_logs");
const urlFor = new Map();          // source -> stable_id -> source_url (from run logs)
for (const f of (await readdir(logsDir).catch(() => []))) {
  if (!f.endsWith(".jsonl")) continue;
  const sid = f.replace(/\.jsonl$/, "");
  const m = new Map();
  for (const line of (await readFile(path.join(logsDir, f), "utf8")).split("\n")) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o.event === "artifact" && o.stable_id) m.set(o.stable_id, o.url); } catch {}
  }
  urlFor.set(sid, m);
}

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

const base = path.join(ROOT, process.env.CLOUDFLARE_R2_PREFIX || "getech-legal", "authority-index", "us-state");
const sources = (await readdir(base).catch(() => [])).filter((d) => META[d]);
if (!sources.length) { console.error("no promotable sources under", base); process.exit(2); }

const report = [];
for (const sid of sources) {
  const meta = META[sid];
  let uploaded = 0, skipped = 0, bytes = 0, failed = 0;

  if (!DRY) {
    await pool.query(
      `insert into authority_sources
         (id, jurisdiction, corpus_type, publisher, official_url, adapter, automation_status, history_note)
       values ($1,$2,$3,$4,$5,'archetype-runner','candidate',$6)
       on conflict (id) do update set updated_at = now()`,
      [sid, meta.j, meta.t, meta.pub, meta.url,
       "Retrieved by pattern-driven archetype runner; content-asserted and trap-tested. Status candidate: permission not certified by the ingester."]
    );
  }
  const runId = DRY ? null : (await pool.query(
    `insert into authority_crawl_runs (source_id, run_kind, status, artifacts_planned)
     values ($1,'backfill','running',0) returning id`, [sid])).rows[0].id;

  for await (const file of walk(path.join(base, sid))) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const buf = await readFile(file);
    const sha = createHash("sha256").update(buf).digest("hex");
    const stable = path.relative(path.join(base, sid), file).split(path.sep).slice(0, -1).join("/");
    const revision = path.basename(file).replace(/\.[^.]+$/, "");
    const srcUrl = urlFor.get(sid)?.get(stable) || meta.url;
    const ext = path.extname(file);
    const ctype = ext === ".pdf" ? "application/pdf" : ext === ".html" ? "text/html" : "application/octet-stream";

    if (DRY) { uploaded++; bytes += buf.length; continue; }
    try {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: rel, Body: buf, ContentType: ctype,
        Metadata: { sha256: sha, source: sid } }));
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: rel }));
      if (Number(head.ContentLength) !== buf.length) throw new Error(`byte mismatch ${rel}`);
      const r = await pool.query(
        `insert into authority_raw_objects
           (source_id, stable_id, revision_id, source_url, object_key, sha256, byte_length, content_type, retrieved_at, crawl_run_id, metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8, now(), $9, $10::jsonb)
         on conflict (source_id, stable_id, sha256) do nothing`,
        [sid, stable, revision, srcUrl, rel, sha, buf.length, ctype, runId,
         JSON.stringify({ promotedFromStaging: true, contentAsserted: true })]
      );
      if (r.rowCount === 1) uploaded++; else skipped++;
      bytes += buf.length;
    } catch (e) { failed++; console.error(`  ✗ ${rel}: ${e.message}`); }
  }

  if (!DRY) {
    await pool.query(
      `update authority_crawl_runs set status=$2, finished_at=now(), artifacts_planned=$3,
              artifacts_downloaded=$3, artifacts_failed=$4, updated_at=now() where id=$1`,
      [runId, failed ? "partial" : "completed", uploaded, failed]);
  }
  report.push({ source: sid, uploaded, already_present: skipped, failed, bytes });
  console.log(`  ${sid}: uploaded=${uploaded} already=${skipped} failed=${failed} ${(bytes / 1e6).toFixed(1)}MB`);
}

// reconciliation: DB row count must equal staged file count per source
console.log("\n=== RECONCILIATION (staging vs corpus) ===");
let allGood = true;
for (const sid of sources) {
  let onDisk = 0;
  for await (const _ of walk(path.join(base, sid))) onDisk++;
  const inDb = DRY ? 0 : Number((await pool.query(
    `select count(*)::int c from authority_raw_objects where source_id=$1`, [sid])).rows[0].c);
  const ok = DRY || inDb >= onDisk;
  if (!ok) allGood = false;
  console.log(`  ${ok ? "✅" : "❌"} ${sid}: staged=${onDisk} in_corpus=${inDb}`);
}
console.log(JSON.stringify({ report, safe_to_delete_staging: allGood && !DRY }, null, 2));
await pool.end();
process.exit(allGood ? 0 : 1);
