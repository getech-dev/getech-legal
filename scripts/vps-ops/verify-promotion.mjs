// Independent verifier: every staged file must exist in authority_raw_objects
// as (source_id, stable_id, sha256). Read-only. No credentials read or printed.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import pg from "pg";

const ROOT = process.argv[2] || "/staging";
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const base = path.join(ROOT, process.env.CLOUDFLARE_R2_PREFIX || "getech-legal", "authority-index", "us-state");

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p); else yield p;
  }
}

const sources = (await readdir(base)).sort();
let grandMissing = 0;
const summary = [];

for (const sid of sources) {
  const rows = (await pool.query(
    "select stable_id, sha256, byte_length from authority_raw_objects where source_id=$1", [sid])).rows;
  const have = new Set(rows.map((r) => r.stable_id + " " + r.sha256));

  let files = 0, missing = 0, stagedBytes = 0;
  const examples = [];
  for await (const file of walk(path.join(base, sid))) {
    files++;
    const buf = await readFile(file);
    stagedBytes += buf.length;
    const sha = createHash("sha256").update(buf).digest("hex");
    const stable = path.relative(path.join(base, sid), file).split(path.sep).slice(0, -1).join("/");
    if (!have.has(stable + " " + sha)) {
      missing++;
      if (examples.length < 5) examples.push(stable);
    }
  }
  grandMissing += missing;
  const dbBytes = rows.reduce((a, r) => a + Number(r.byte_length), 0);
  summary.push({ source: sid, staged_files: files, db_rows: rows.length, missing_in_db: missing, staged_bytes: stagedBytes, db_bytes: dbBytes, examples });
  console.log(
    (missing === 0 ? "OK   " : "MISS ") + sid +
    ": staged=" + files + " db_rows=" + rows.length + " missing=" + missing +
    (examples.length ? " e.g. " + examples.join(", ") : "")
  );
}

console.log("");
console.log("VERDICT: " + (grandMissing === 0
  ? "every staged file is present in the corpus, matched by content hash"
  : grandMissing + " staged file(s) NOT in corpus"));
console.log(JSON.stringify({ summary, safe_to_delete_staging: grandMissing === 0 }, null, 2));
await pool.end();
process.exit(grandMissing === 0 ? 0 : 1);
