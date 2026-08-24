import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";

const { Pool } = pg;
const required = (name) => process.env[name] || (() => { throw new Error(`${name} is required`); })();
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const pool = new Pool({ connectionString: required("DATABASE_URL"), application_name: "washington-storage-audit" });
const s3 = new S3Client({
  region: "auto",
  endpoint: required("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: required("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: required("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});
const bucket = required("CLOUDFLARE_R2_BUCKET");

try {
  const db = await pool.query(
    `select o.source_id,o.object_key,o.byte_length from authority_raw_objects o
     join authority_sources s on s.id=o.source_id where s.jurisdiction='us-wa' order by o.source_id,o.object_key`,
  );
  const bySource = new Map();
  for (const row of db.rows) {
    if (!bySource.has(row.source_id)) bySource.set(row.source_id, new Map());
    bySource.get(row.source_id).set(row.object_key, Number(row.byte_length));
  }
  const results = [];
  for (const [sourceId, dbObjects] of bySource) {
    const r2Objects = new Map();
    let token;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix}/authority-index/us-state/${sourceId}/`, ContinuationToken: token }));
      for (const object of page.Contents || []) r2Objects.set(object.Key, Number(object.Size));
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    const missing = [...dbObjects].filter(([key]) => !r2Objects.has(key));
    const extra = [...r2Objects].filter(([key]) => !dbObjects.has(key));
    const sizeMismatch = [...dbObjects].filter(([key, size]) => r2Objects.has(key) && r2Objects.get(key) !== size);
    results.push({
      sourceId,
      dbCount: dbObjects.size,
      r2Count: r2Objects.size,
      dbBytes: [...dbObjects.values()].reduce((a, b) => a + b, 0),
      r2Bytes: [...r2Objects.values()].reduce((a, b) => a + b, 0),
      missing: missing.length,
      extra: extra.length,
      sizeMismatch: sizeMismatch.length,
    });
  }
  const failures = results.filter((row) => row.missing || row.extra || row.sizeMismatch || row.dbCount !== row.r2Count || row.dbBytes !== row.r2Bytes);
  console.log(JSON.stringify({ completed: failures.length === 0, sources: results.length, failures, results }));
  if (failures.length) process.exitCode = 1;
} finally {
  await pool.end();
}
