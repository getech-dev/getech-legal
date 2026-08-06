// Delete the raw authority corpus from R2, now that it lives on the VPS disk.
//
// This is the irreversible step, so it does not trust the earlier verification
// run — it re-checks EVERY object against its copy on disk immediately before
// deleting it. An object whose local copy is absent, or present at a different
// byte length, is left in the bucket and reported. The cost of that is a few
// objects nobody cleaned up; the cost of the alternative is a corpus that took
// hundreds of hours of rate-limited crawling to build.
//
// TWO SCOPE LOCKS, because this bucket is shared:
//   · the prefix is fixed at <prefix>/authority-index/us-state/
//   · every key is re-checked against that prefix before it enters a delete
//     batch, so a listing bug cannot widen the blast radius
// Nothing under <prefix>/open-us-law/ can be reached by this script, which
// matters because that is where the snapshot the product serves now lives.
//
// DRY_RUN=1 reports exactly what would go without deleting anything.
import { DeleteObjectsCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { stat } from "node:fs/promises";
import { join } from "node:path";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const fsRoot = required("AUTHORITY_FS_ROOT");
const bucket = required("CLOUDFLARE_R2_BUCKET");
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const SCOPE = `${prefix}/authority-index/us-state/`;
const dryRun = process.env.DRY_RUN === "1";

const s3 = new S3Client({
  region: "auto",
  endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);
log(`${dryRun ? "DRY RUN — " : ""}scope ${bucket}/${SCOPE}`);

let deleted = 0, keptMissing = 0, keptMismatch = 0, refusedScope = 0, bytes = 0, listed = 0;
const kept = [];
let batch = [];
let token;

async function flush() {
  if (!batch.length) return;
  if (!dryRun) {
    const res = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: batch.map((k) => ({ Key: k })), Quiet: true } }));
    if (res.Errors?.length) for (const e of res.Errors.slice(0, 5)) log(`delete error ${e.Key}: ${e.Message}`);
  }
  deleted += batch.length;
  batch = [];
  log(`deleted ${deleted} / listed ${listed} · kept ${keptMissing + keptMismatch}`);
}

do {
  const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: SCOPE, ContinuationToken: token }));
  for (const o of page.Contents || []) {
    listed++;
    // Scope lock two: never delete anything outside the fixed prefix, whatever
    // the listing returned.
    if (!o.Key.startsWith(SCOPE)) { refusedScope++; continue; }
    let size = null;
    try { size = (await stat(join(fsRoot, o.Key))).size; } catch { /* absent */ }
    if (size === null) { keptMissing++; if (kept.length < 20) kept.push({ key: o.Key, why: "not on disk" }); continue; }
    if (size !== Number(o.Size)) { keptMismatch++; if (kept.length < 20) kept.push({ key: o.Key, why: `size ${size} != ${o.Size}` }); continue; }
    bytes += Number(o.Size);
    batch.push(o.Key);
    if (batch.length === 1000) await flush();
  }
  token = page.IsTruncated ? page.NextContinuationToken : undefined;
} while (token);
await flush();

console.log(JSON.stringify({
  dryRun, bucket, scope: SCOPE,
  listed, deleted, freedGb: +(bytes / 1e9).toFixed(2),
  keptMissing, keptMismatch, refusedScope, kept,
}, null, 2));
