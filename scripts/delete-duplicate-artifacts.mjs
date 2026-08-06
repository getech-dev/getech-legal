/**
 * Delete a explicit, hard-coded list of duplicate artifacts from R2 and Postgres.
 *
 * Owner-authorised 2026-08-06: the 19 misattributed us-tx-court-rules objects
 * and 5 publisher-side duplicate pairs (DE admin-code `-1` routes, WA executive
 * orders `_0` re-uploads and `(tmp)` drafts).
 *
 * Deliberately NOT pattern-driven beyond the one prefix rule: every target is
 * resolved and printed before anything is removed. Runs dry unless
 * DELETE_CONFIRM=yes.
 *
 * Order of operations is R2-then-Postgres. If R2 succeeds and the DB write
 * fails, the audit reports a MISSING object, which is loud. The reverse leaves
 * an orphaned R2 object that nothing points at, which is quiet. Prefer loud.
 */
import { DeleteObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";

const need = (n) => process.env[n] || (() => { throw new Error(`${n} required`); })();
const confirm = process.env.DELETE_CONFIRM === "yes";

const pool = new pg.Pool({ connectionString: need("DATABASE_URL"), application_name: "duplicate-cleanup" });
const bucket = need("CLOUDFLARE_R2_BUCKET");
const s3 = new S3Client({
  region: "auto",
  endpoint: need("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: need("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: need("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});

// Exact survivors are named so the intent is auditable, not inferred.
const PAIRS = [
  { source: "us-de-admin-code", drop: "title5/regulation/2108-2209-1", keep: "title5/regulation/2108-2209" },
  { source: "us-de-admin-code", drop: "title5/regulation/2107-2208-1", keep: "title5/regulation/2107-2208" },
  { source: "us-wa-executive-orders", drop: "order/24-06 riparian and usg agreement_0.pdf", keep: "order/24-06 riparian and usg agreement.pdf" },
  { source: "us-wa-executive-orders", drop: "order/24-05 - disabilities in state employment (tmp).pdf", keep: "order/24-05 - disabilities in state employment.pdf" },
  { source: "us-wa-executive-orders", drop: "order/24-04 - hiring (tmp).pdf", keep: "order/24-04 - hiring.pdf" },
];

const targets = [];

// 1. The 19 misattributed Texas court-rule objects (media/... id scheme).
const tx = await pool.query(
  `select stable_id, object_key, byte_length, sha256 from authority_raw_objects
   where source_id='us-tx-court-rules' and stable_id like 'media/%' order by stable_id`);
for (const row of tx.rows) targets.push({ source: "us-tx-court-rules", ...row });

// 2. The five publisher-side duplicate pairs - each verified same-sha as its keeper.
for (const pair of PAIRS) {
  const both = await pool.query(
    `select stable_id, object_key, byte_length, sha256 from authority_raw_objects
     where source_id=$1 and stable_id in ($2,$3)`, [pair.source, pair.drop, pair.keep]);
  const drop = both.rows.find((r) => r.stable_id === pair.drop);
  const keep = both.rows.find((r) => r.stable_id === pair.keep);
  if (!drop || !keep) { console.log(JSON.stringify({ SKIP: pair, reason: "pair not fully present" })); continue; }
  if (drop.sha256 !== keep.sha256) { console.log(JSON.stringify({ SKIP: pair, reason: "content differs - NOT a duplicate" })); continue; }
  targets.push({ source: pair.source, ...drop, keeper: keep.stable_id });
}

console.log(`\n=== ${confirm ? "DELETING" : "DRY RUN"}: ${targets.length} artifacts ===`);
let bytes = 0;
for (const t of targets) {
  bytes += Number(t.byte_length);
  console.log(`  ${t.source}  ${t.stable_id}${t.keeper ? `   (keeping: ${t.keeper})` : ""}`);
}
console.log(`  total bytes: ${bytes}`);

if (!confirm) {
  console.log("\nDry run only. Set DELETE_CONFIRM=yes to execute.");
  await pool.end();
  process.exit(0);
}

let r2Deleted = 0, dbDeleted = 0, errors = 0;
for (const t of targets) {
  try {
    // Confirm the object is really there before claiming a deletion.
    try { await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: t.object_key })); }
    catch { console.log(JSON.stringify({ note: "R2 object already absent", key: t.object_key })); }
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: t.object_key }));
    r2Deleted++;
    const res = await pool.query(`delete from authority_raw_objects where source_id=$1 and stable_id=$2`, [t.source, t.stable_id]);
    dbDeleted += res.rowCount;
  } catch (error) {
    errors++;
    console.log(JSON.stringify({ ERROR: t.stable_id, message: String(error).slice(0, 160) }));
  }
}
console.log(JSON.stringify({ completed: true, targets: targets.length, r2Deleted, dbDeleted, errors, bytesReclaimed: bytes }));
await pool.end();
