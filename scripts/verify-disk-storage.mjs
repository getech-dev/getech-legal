// Is every artifact the database claims to hold actually on the VPS disk, at the
// byte length the row records?
//
// This is the gate in front of emptying the R2 bucket. It answers two separate
// questions, because they fail differently:
//
//   missing   - a row points at a file that is not there. The corpus is short.
//   mismatch  - the file is there at the wrong size. Worse than missing: a
//               truncated artifact still reads as present to anything that only
//               checks existence.
//
// It also counts what is in R2 but not in the database, which is the orphan
// drift the duplicate-artifact cleanups were written for. Orphans are reported,
// never deleted here.
import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const required = (name) => process.env[name] || (() => { throw new Error(`${name} required`); })();
const fsRoot = required("AUTHORITY_FS_ROOT");
const pool = new pg.Pool({ connectionString: required("DATABASE_URL"), application_name: "disk-storage-audit" });
const checkR2 = process.env.CHECK_R2 !== "0";

try {
  const rows = (await pool.query(
    `select o.source_id, o.object_key, o.byte_length::bigint
       from authority_raw_objects o order by o.source_id, o.object_key`,
  )).rows;

  const bySource = new Map();
  let missing = 0, mismatch = 0, ok = 0, bytes = 0;
  const samples = [];
  for (const row of rows) {
    const entry = bySource.get(row.source_id) || { rows: 0, ok: 0, missing: 0, mismatch: 0, bytes: 0 };
    entry.rows++;
    try {
      const size = (await stat(join(fsRoot, row.object_key))).size;
      if (size !== Number(row.byte_length)) {
        mismatch++; entry.mismatch++;
        if (samples.length < 20) samples.push({ kind: "mismatch", key: row.object_key, disk: size, db: Number(row.byte_length) });
      } else {
        ok++; entry.ok++; entry.bytes += size; bytes += size;
      }
    } catch {
      missing++; entry.missing++;
      if (samples.length < 20) samples.push({ kind: "missing", key: row.object_key });
    }
    bySource.set(row.source_id, entry);
  }

  let r2 = null;
  if (checkR2) {
    const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
    const s3 = new S3Client({
      region: "auto",
      endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
      credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
    });
    const known = new Set(rows.map((r) => r.object_key));
    let token, count = 0, orphans = 0, onlyInR2 = [];
    do {
      const page = await s3.send(new ListObjectsV2Command({
        Bucket: required("CLOUDFLARE_R2_BUCKET"),
        Prefix: `${prefix}/authority-index/us-state/`,
        ContinuationToken: token,
      }));
      for (const o of page.Contents || []) {
        count++;
        if (!known.has(o.Key)) { orphans++; if (onlyInR2.length < 10) onlyInR2.push(o.Key); }
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    r2 = { objects: count, notInDatabase: orphans, sample: onlyInR2 };
  }

  const failures = [...bySource].filter(([, v]) => v.missing || v.mismatch).map(([source, v]) => ({ source, ...v }));
  console.log(JSON.stringify({
    safeToEmptyR2: missing === 0 && mismatch === 0,
    databaseRows: rows.length, onDisk: ok, missing, mismatch,
    diskGb: +(bytes / 1e9).toFixed(2),
    r2, failures, samples,
  }, null, 2));
  if (missing || mismatch) process.exitCode = 1;
} finally {
  await pool.end();
}
