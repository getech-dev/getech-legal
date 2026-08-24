#!/usr/bin/env node
/**
 * promote-staging.mjs — copy staged artifacts into the real corpus (store + Postgres).
 *
 * Runs INSIDE a worker container so it inherits store/DB credentials from the
 * environment. Credentials are never read, printed, or copied by the operator.
 *
 * WHERE IT WRITES (changed 6 August 2026):
 *   AUTHORITY_FS_ROOT set  → the VPS disk, at <root>/<object_key>
 *   unset                  → Cloudflare R2, as before
 * The object key is identical either way, so a row written under R2 still
 * resolves after the move. R2 no longer holds this corpus; running without
 * AUTHORITY_FS_ROOT would start refilling a bucket that was deliberately
 * emptied, so the disk path is the one to use.
 *
 * Safety properties:
 *  - idempotent: keys are content-addressed; DB insert is ON CONFLICT DO NOTHING
 *    on (source_id, stable_id, sha256), so re-running cannot duplicate.
 *  - verifies every write with a byte-length check before recording it.
 *  - inserts authority_sources with automation_status='candidate' — never 'cleared'.
 *  - reports a per-source reconciliation so staging is only deleted after proof.
 *
 * Usage (inside container):  node promote-staging.mjs /staging [--dry] [--only=a,b]
 *
 * --only=<source-id>[,<source-id>] restricts the run to named sources. Promoting
 * one source at a time keeps each promotion independently verifiable and stops a
 * single bad tree from blocking the queue behind it.
 *
 * ONE WRITER PER SOURCE. On 2026-08-06 two copies of this script ran against
 * us-md-statutes concurrently (08:31 and 09:55). The ownership guard below does
 * not catch that — both processes pass it, because they are the same adapter.
 * Check `pgrep -af promote-staging` before starting one.
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";

const ROOT = process.argv[2] || "/staging";
const DRY = process.argv.includes("--dry");
const ONLY = (() => {
  const a = process.argv.find((x) => x.startsWith("--only="));
  return a ? new Set(a.slice(7).split(",").map((s) => s.trim()).filter(Boolean)) : null;
})();

const need = (k) => { const v = process.env[k]; if (!v) throw new Error(`missing env ${k}`); return v; };

const fsRoot = process.env.AUTHORITY_FS_ROOT;
const bucket = fsRoot ? null : need("CLOUDFLARE_R2_BUCKET");
const s3 = fsRoot
  ? null
  : new S3Client({
      region: "auto",
      endpoint: need("CLOUDFLARE_R2_ENDPOINT"),
      credentials: { accessKeyId: need("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: need("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
    });
const pool = new pg.Pool({ connectionString: need("DATABASE_URL") });

/**
 * Write an artifact to the store and confirm it arrived at the right length.
 *
 * The byte-length check is the whole point of doing this here rather than
 * trusting the write: a truncated artifact still reads as present to anything
 * that only checks existence, and it would be recorded in the database as a
 * complete copy of a statute.
 *
 * On disk the sha256 is NOT written beside the file — a filesystem has no
 * object metadata, and the digest is already in authority_raw_objects.sha256.
 */
async function storeArtifact(key, bytes, contentType, sha, sourceId) {
  if (fsRoot) {
    const dest = path.join(fsRoot, key);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    const written = (await stat(dest)).size;
    if (written !== bytes.length) throw new Error(`byte mismatch ${key} (${written} != ${bytes.length})`);
    return;
  }
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType,
    Metadata: { sha256: sha, source: sourceId } }));
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  if (Number(head.ContentLength) !== bytes.length) throw new Error(`byte mismatch ${key}`);
}

// source metadata, mirroring the research specs. automation_status is deliberately
// 'candidate': an ingester must never certify its own permission.
const META = {
  "us-nv-nrs": { j: "us-nv", t: "statute", pub: "Nevada Legislature", url: "https://www.leg.state.nv.us/NRS/" },
  "us-ri-statutes": { j: "us-ri", t: "statute", pub: "Rhode Island General Assembly", url: "https://webserver.rilegislature.gov/Statutes/" },
  "us-sc-code": { j: "us-sc", t: "statute", pub: "South Carolina Legislature", url: "https://www.scstatehouse.gov/code/statmast.php" },
  "us-or-ors": { j: "us-or", t: "statute", pub: "Oregon Legislative Assembly", url: "https://www.oregonlegislature.gov/bills_laws/Pages/ORS.aspx" },
  "us-or-oar": { j: "us-or", t: "regulation", pub: "Oregon Secretary of State", url: "https://secure.sos.state.or.us/oard/ruleSearch.action" },
  "us-fl-session-laws": { j: "us-fl", t: "session-law", pub: "Florida Dept of State, Library-Archives", url: "https://laws.flrules.org/" },
  "us-fl-statutes": { j: "us-fl", t: "statute", pub: "Florida Legislature (Online Sunshine)", url: "https://www.leg.state.fl.us/statutes/" },
  "us-fl-constitution": { j: "us-fl", t: "constitution", pub: "Florida Legislature (Online Sunshine)", url: "https://www.leg.state.fl.us/statutes/index.cfm?Mode=Constitution&Submenu=3&Tab=statutes" },
  "us-wi-executive-orders": { j: "us-wi", t: "executive-order", pub: "Wisconsin Legislative Reference Bureau", url: "https://docs.legis.wisconsin.gov/code/executive_orders" },
  "us-wi-register": { j: "us-wi", t: "register", pub: "Wisconsin Legislative Reference Bureau", url: "https://docs.legis.wisconsin.gov/code/register" },
  "us-fl-admin-code": { j: "us-fl", t: "regulation", pub: "Florida Department of State, Administrative Code and Register", url: "https://www.flrules.org/gateway/Browse.asp" },
  "us-wy-statutes": { j: "us-wy", t: "statute", pub: "Wyoming Legislature", url: "https://www.wyoleg.gov/StateStatutes/StatutesConstitution" },

  "us-wy-constitution": { j: "us-wy", t: "constitution", pub: "Wyoming Legislature (Legislative Service Office)", url: "https://www.wyoleg.gov/StateStatutes/StatutesConstitution" },
  "us-ny-executive-orders": { j: "us-ny", t: "executive-order", pub: "Office of the Governor of New York", url: "https://www.governor.ny.gov/executiveorders" },
  "us-ny-session-laws": { j: "us-ny", t: "session-law", pub: "New York State Senate (Open Legislation API)", url: "https://legislation.nysenate.gov/" },
  "us-ny-court-rules": { j: "us-ny", t: "court-rule", pub: "New York State Unified Court System", url: "https://www.nycourts.gov/rules/trialcourts" },
  "us-tx-court-rules": { j: "us-tx", t: "court-rule", pub: "Texas Judicial Branch / Office of Court Administration", url: "https://www.txcourts.gov/rules-forms/rules-standards/" },
  "us-az-ag-opinions": { j: "us-az", t: "attorney-general-opinion", pub: "Arizona Attorney General", url: "https://www.azag.gov/opinions" },
  "us-az-executive-orders": { j: "us-az", t: "executive-order", pub: "Office of the Governor of Arizona", url: "https://azgovernor.gov/executive-orders" },
  // --- session C lane: AK / IA / MD / MN / WV. One writer for these five states. ---
  "us-ak-statutes": { j: "us-ak", t: "statute", pub: "Alaska State Legislature (Legislative Affairs Agency)", url: "https://www.akleg.gov/basis/statutes.asp" },
  "us-ak-aac": { j: "us-ak", t: "regulation", pub: "Alaska State Legislature (Legislative Affairs Agency)", url: "https://www.akleg.gov/basis/aac.asp" },
  "us-ia-code": { j: "us-ia", t: "statute", pub: "Iowa Legislature (Legislative Services Agency)", url: "https://www.legis.iowa.gov/law/iowaCode" },
  "us-ia-iac": { j: "us-ia", t: "regulation", pub: "Iowa Legislature (Administrative Rules Coordinator)", url: "https://www.legis.iowa.gov/law/administrativeRules/agencies" },
  "us-md-statutes": { j: "us-md", t: "statute", pub: "Maryland General Assembly (Department of Legislative Services)", url: "https://mgaleg.maryland.gov/mgawebsite/Laws/Statutes" },
  "us-md-constitution": { j: "us-md", t: "constitution", pub: "Maryland General Assembly (Department of Legislative Services)", url: "https://mgaleg.maryland.gov/mgawebsite/Laws/Statutes" },
  "us-mn-statutes": { j: "us-mn", t: "statute", pub: "Minnesota Office of the Revisor of Statutes", url: "https://www.revisor.mn.gov/statutes/" },
  "us-mn-rules": { j: "us-mn", t: "regulation", pub: "Minnesota Office of the Revisor of Statutes", url: "https://www.revisor.mn.gov/rules/numerical/" },
  "us-wv-code": { j: "us-wv", t: "statute", pub: "West Virginia Legislature", url: "https://code.wvlegislature.gov/" },
  "us-wv-csr": { j: "us-wv", t: "regulation", pub: "West Virginia Secretary of State (Code of State Rules)", url: "https://apps.sos.wv.gov/adlaw/csr/" },
  "us-mn-constitution": { j: "us-mn", t: "constitution", pub: "Minnesota Office of the Revisor of Statutes", url: "https://www.revisor.mn.gov/constitution/" },
  "us-md-comar": { j: "us-md", t: "regulation", pub: "Maryland Division of State Documents (COMAR)", url: "https://regs.maryland.gov/us/md/exec/comar" },
  "us-md-executive-orders": { j: "us-md", t: "executive-order", pub: "Maryland Division of State Documents", url: "https://regs.maryland.gov/us/md/exec/comar/01.01" },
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

// A readdir failure mid-walk means the tree changed under us (an in-flight
// `docker cp` did exactly this on 2026-08-06 and aborted the whole promotion,
// leaving us-sc-code at 32/1304). Fail loudly and attributably; the caller
// isolates it to one source instead of losing the batch.
async function* walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    throw new Error(`walk failed at ${dir}: ${e.message} (staging tree unstable — re-sync and retry)`);
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

const base = path.join(ROOT, process.env.CLOUDFLARE_R2_PREFIX || "getech-legal", "authority-index", "us-state");
const present = (await readdir(base).catch(() => [])).filter((d) => META[d]);
const sources = ONLY ? present.filter((d) => ONLY.has(d)) : present;
if (ONLY) {
  const missing = [...ONLY].filter((d) => !present.includes(d));
  if (missing.length) { console.error("requested but not staged/promotable:", missing.join(", ")); process.exit(2); }
}
if (!sources.length) { console.error("no promotable sources under", base); process.exit(2); }

console.log(`promoting to ${fsRoot ? `disk ${fsRoot}` : `R2 ${bucket}`}${DRY ? " (DRY)" : ""}`);

const report = [];
for (const sid of sources) {
 let runId = null;
 try {
  const meta = META[sid];
  let uploaded = 0, skipped = 0, bytes = 0, failed = 0;

  // OWNERSHIP GUARD (checklist A4, concurrent-session variant).
  // On 2026-08-06 another session ingested us-tx-court-rules under adapter
  // 'official-manifest-downloads' with stable_ids 'rule/<slug>' two minutes
  // before this promoter wrote the SAME 19 PDFs under 'media/<id>/<file>.pdf'.
  // Identical sha256s, different stable_id => ON CONFLICT cannot see the clash,
  // and the corpus silently double-counts the source. Never promote over an
  // adapter that is not ours.
  if (!DRY) {
    const own = await pool.query(`select adapter from authority_sources where id=$1`, [sid]);
    const adapter = own.rows[0]?.adapter;
    if (adapter && adapter !== "archetype-runner") {
      throw new Error(`owned by adapter '${adapter}', not archetype-runner — another session ingested this source; refusing to promote a duplicate copy`);
    }
  }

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
  runId = DRY ? null : (await pool.query(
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
      await storeArtifact(rel, buf, ctype, sha, sid);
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
  // Same bytes filed under two stable_ids is a duplicate the unique index cannot
  // catch. Report it as an anomaly rather than letting it inflate coverage.
  let dupSha = 0;
  if (!DRY) {
    dupSha = Number((await pool.query(
      `select count(*)::int c from (
         select sha256 from authority_raw_objects where source_id=$1
         group by sha256 having count(distinct stable_id) > 1) t`, [sid])).rows[0].c);
    if (dupSha) console.log(`  ⚠ ${sid}: ${dupSha} sha256 value(s) filed under MORE THAN ONE stable_id — duplicate copies in corpus`);
  }

  report.push({ source: sid, uploaded, already_present: skipped, failed, bytes, cross_stable_id_duplicate_sha256: dupSha });
  console.log(`  ${sid}: uploaded=${uploaded} already=${skipped} failed=${failed} ${(bytes / 1e6).toFixed(1)}MB`);
 } catch (e) {
  // One unstable source must not abort the sources queued behind it.
  if (runId && !DRY) await pool.query(
    `update authority_crawl_runs set status='failed', finished_at=now(), updated_at=now() where id=$1`,
    [runId]).catch(() => {});
  report.push({ source: sid, aborted: true, error: e.message });
  console.error(`  ✗ ${sid} ABORTED: ${e.message}`);
 }
}

// reconciliation: DB row count must equal staged file count per source
console.log("\n=== RECONCILIATION (staging vs corpus) ===");
let allGood = !report.some((r) => r.aborted);
for (const sid of sources) {
  let onDisk = 0;
  try { for await (const _ of walk(path.join(base, sid))) onDisk++; }
  catch (e) { console.log(`  ❌ ${sid}: cannot count staged files — ${e.message}`); allGood = false; continue; }
  const inDb = DRY ? 0 : Number((await pool.query(
    `select count(*)::int c from authority_raw_objects where source_id=$1`, [sid])).rows[0].c);
  const ok = DRY || inDb >= onDisk;
  if (!ok) allGood = false;
  console.log(`  ${ok ? "✅" : "❌"} ${sid}: staged=${onDisk} in_corpus=${inDb}`);
}
console.log(JSON.stringify({ report, safe_to_delete_staging: allGood && !DRY }, null, 2));
await pool.end();
process.exit(allGood ? 0 : 1);
