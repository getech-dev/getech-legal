// Pull the Open US Law snapshot and put it where the product can serve it.
//
// Source is the publisher's own R2 mirror rather than the Hugging Face Hub:
// same bytes (both are covered by one SHA256 manifest), zero egress, and a
// plain HTTP GET per file instead of the Hub's client. `index.json` names every
// file with its digest, so nothing is trusted on arrival — a file that does not
// hash to the published value is discarded, not stored.
//
// Two destinations, deliberately:
//   disk  <FS_ROOT>/open-us-law/<version>/   — what the loader reads
//   R2    <prefix>/open-us-law/<version>/    — the durable copy
//
// This is the INVERSE of where the crawl corpus lives, and on purpose. The
// snapshot is 1.2 GB and serves the product, so it earns paid object storage.
// The crawl corpus is 22 GB, is read by nothing yet, and sits on VPS disk.
//
// Versioned by directory. A new quarterly snapshot lands beside the old one
// rather than over it, so a bad refresh is a directory nobody points at yet
// instead of a corpus that changed underneath a running product.
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const INDEX = process.env.OPEN_US_LAW_INDEX || "https://oss-data-us.vaquill.ai/index.json";
const fsRoot = required("AUTHORITY_FS_ROOT");
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const bucket = required("CLOUDFLARE_R2_BUCKET");
const uploadToR2 = process.env.UPLOAD_R2 !== "0";
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 6));

const s3 = new S3Client({
  region: "auto",
  endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});

const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

const index = await (await fetch(INDEX, { signal: AbortSignal.timeout(60_000) })).json();
const version = index.version;
const files = index.files;
log(`snapshot ${version} (${index.snapshot_date}) — ${files.length} files, ${(files.reduce((a, f) => a + f.bytes, 0) / 1e9).toFixed(2)} GB`);

const localDir = join(fsRoot, "open-us-law", version);
await mkdir(localDir, { recursive: true });
// The manifest travels with the data. Anyone auditing this later needs the
// digests without going back to the network, and a snapshot whose provenance
// lives only on someone else's server is not archived, it is borrowed.
await writeFile(join(localDir, "index.json"), JSON.stringify(index, null, 2));

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

let fetched = 0, verified = 0, uploaded = 0, skipped = 0, failed = 0;
const failures = [];

async function handle(file) {
  const dest = join(localDir, file.file);
  const key = `${prefix}/open-us-law/${version}/${file.file}`;
  let bytes = null;

  try {
    if ((await stat(dest)).size === file.bytes) {
      const existing = await readFile(dest);
      if (sha256(existing) === file.sha256) { bytes = existing; skipped++; }
    }
  } catch { /* not local yet */ }

  if (!bytes) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(file.url, { signal: AbortSignal.timeout(600_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        const digest = sha256(buf);
        if (digest !== file.sha256) throw new Error(`sha256 mismatch: got ${digest.slice(0, 16)} want ${file.sha256.slice(0, 16)}`);
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, buf);
        bytes = buf; fetched++; verified++;
        break;
      } catch (error) {
        if (attempt === 3) { failed++; failures.push({ file: file.file, error: String(error).slice(0, 200) }); return; }
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }
  if (!bytes) return;

  if (uploadToR2) {
    try {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })).catch(() => null);
      if (head && Number(head.ContentLength) === file.bytes) return;
      await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: key, Body: bytes,
        ContentType: file.file.endsWith(".parquet") ? "application/vnd.apache.parquet" : file.file.endsWith(".json") ? "application/json" : "text/plain",
        Metadata: { sha256: file.sha256, snapshot: version },
      }));
      uploaded++;
    } catch (error) {
      failed++; failures.push({ file: file.file, error: `upload: ${String(error).slice(0, 160)}` });
    }
  }
}

const queue = files.slice();
await Promise.all(Array.from({ length: concurrency }, async () => {
  while (queue.length) {
    const f = queue.shift();
    await handle(f);
    if ((fetched + skipped) % 20 === 0) log(`… ${fetched + skipped}/${files.length} local · ${uploaded} uploaded · ${failed} failed`);
  }
}));

log(JSON.stringify({ completed: failed === 0, version, snapshotDate: index.snapshot_date, files: files.length, fetched, verifiedSha256: verified, alreadyLocal: skipped, uploadedToR2: uploaded, failed, failures: failures.slice(0, 10), localDir, r2Prefix: `${prefix}/open-us-law/${version}/` }));
if (failed) process.exitCode = 1;
