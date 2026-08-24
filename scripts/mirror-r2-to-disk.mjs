// Move the raw authority corpus off Cloudflare R2 and onto the VPS disk.
//
// Copies first, verifies, and only then reports what is safe to remove from R2.
// It does NOT delete anything: emptying the bucket is a separate, deliberate
// step run against the verification output this produces.
//
// Resumable. An artifact already on disk at the byte length R2 reports is
// skipped, so this can run repeatedly while ingests are still writing.
//
// The destination path is <AUTHORITY_FS_ROOT>/<object_key>, the same key already
// stored in authority_raw_objects. That is deliberate — the database keeps
// pointing at the corpus without a single row being rewritten.
import { GetObjectCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const fsRoot = required("AUTHORITY_FS_ROOT");
const bucket = required("CLOUDFLARE_R2_BUCKET");
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const root = `${prefix}/authority-index/us-state/`;
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 24));

const s3 = new S3Client({
  region: "auto",
  endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

log("listing R2 ...");
const objects = [];
let token;
do {
  const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: root, ContinuationToken: token }));
  for (const o of page.Contents || []) objects.push({ key: o.Key, size: Number(o.Size) });
  token = page.IsTruncated ? page.NextContinuationToken : undefined;
} while (token);
const totalBytes = objects.reduce((a, o) => a + o.size, 0);
log(`listed ${objects.length} objects, ${(totalBytes / 1e9).toFixed(2)} GB`);

let copied = 0, skipped = 0, failed = 0, bytes = 0, lastReport = Date.now();
const started = Date.now();
const failures = [];

async function one(o) {
  const dest = join(fsRoot, o.key);
  try {
    if ((await stat(dest)).size === o.size) { skipped++; bytes += o.size; return; }
  } catch { /* not present yet */ }
  await mkdir(dirname(dest), { recursive: true });
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.key }));
      await pipeline(res.Body, createWriteStream(dest));
      const written = (await stat(dest)).size;
      if (written !== o.size) throw new Error(`size mismatch ${written} != ${o.size}`);
      copied++; bytes += o.size; return;
    } catch (error) {
      if (attempt === 3) { failed++; failures.push({ key: o.key, error: String(error).slice(0, 200) }); return; }
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }
}

const queue = objects.slice();
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (queue.length) {
    await one(queue.shift());
    if (Date.now() - lastReport > 15_000) {
      lastReport = Date.now();
      const secs = (Date.now() - started) / 1000;
      const mbps = (bytes / 1e6) / secs;
      log(`progress ${copied + skipped + failed}/${objects.length} · ${(bytes / 1e9).toFixed(2)}/${(totalBytes / 1e9).toFixed(2)} GB · ${mbps.toFixed(0)} MB/s · eta ${(((totalBytes - bytes) / 1e6 / Math.max(mbps, 0.01)) / 60).toFixed(0)} min · copied ${copied} skipped ${skipped} failed ${failed}`);
    }
  }
}));

log(JSON.stringify({ completed: failed === 0, objects: objects.length, copied, skipped, failed, gb: +(bytes / 1e9).toFixed(2), minutes: +((Date.now() - started) / 60000).toFixed(1), failures: failures.slice(0, 20) }));
if (failed) process.exitCode = 1;
