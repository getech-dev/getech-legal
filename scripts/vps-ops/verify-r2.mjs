// Read-only R2 verification: for a random sample of DB rows per source,
// HeadObject in R2 and confirm the stored byte length matches the DB record.
// Never prints credential values.
import { S3Client, HeadObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";

const SOURCES = [
  "us-fl-session-laws", "us-nv-nrs", "us-ny-executive-orders", "us-ny-session-laws",
  "us-or-ors", "us-ri-statutes", "us-sc-code", "us-tx-court-rules",
];
const SAMPLE = Number(process.env.SAMPLE_N || 8);

const need = (k) => { const v = process.env[k]; if (!v) throw new Error("missing env " + k); return v; };
const bucket = need("CLOUDFLARE_R2_BUCKET");
const s3 = new S3Client({
  region: "auto",
  endpoint: need("CLOUDFLARE_R2_ENDPOINT"),
  credentials: { accessKeyId: need("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: need("CLOUDFLARE_R2_SECRET_ACCESS_KEY") },
});
const pool = new pg.Pool({ connectionString: need("DATABASE_URL") });

let totalChecked = 0, totalBad = 0;
for (const sid of SOURCES) {
  const rows = (await pool.query(
    "select object_key, byte_length from authority_raw_objects where source_id=$1 order by random() limit $2",
    [sid, SAMPLE])).rows;
  let ok = 0, bad = 0, missing = 0;
  for (const r of rows) {
    try {
      const h = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: r.object_key }));
      if (Number(h.ContentLength) === Number(r.byte_length)) ok++;
      else { bad++; console.log("  SIZE MISMATCH " + r.object_key + " r2=" + h.ContentLength + " db=" + r.byte_length); }
    } catch (e) {
      missing++;
      console.log("  MISSING IN R2 " + r.object_key + " (" + e.name + ")");
    }
  }
  totalChecked += rows.length; totalBad += bad + missing;
  console.log((bad + missing === 0 ? "OK   " : "FAIL ") + sid + ": sampled=" + rows.length + " byte_match=" + ok + " mismatch=" + bad + " missing=" + missing);
}
console.log("");
console.log("R2 SPOT CHECK: checked=" + totalChecked + " problems=" + totalBad);
await pool.end();
process.exit(totalBad === 0 ? 0 : 1);
