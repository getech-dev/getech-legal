// corpus-audit.mjs — per-source integrity audit, run INSIDE the worker container.
// Implements the checks the verification checklist requires:
//   A4  COUNT(DISTINCT stable_id) == COUNT(*)
//   A4b COUNT(DISTINCT sha256)    == COUNT(*)  — scoped PER SOURCE, never across
//       sources (WA archive/current legitimately share bytes).
// Usage: node corpus-audit.mjs [source-id ...]   (no args = every source)
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const want = process.argv.slice(2);

const { rows } = await pool.query(
  `select source_id,
          count(*)::int                    as objects,
          count(distinct stable_id)::int   as stable_ids,
          count(distinct sha256)::int      as shas,
          sum(byte_length)::bigint         as bytes
     from authority_raw_objects
    ${want.length ? "where source_id = any($1)" : ""}
    group by source_id
    order by source_id`,
  want.length ? [want] : []
);

let bad = 0;
console.log(
  "source".padEnd(30),
  "objs".padStart(6),
  "stable".padStart(7),
  "sha".padStart(7),
  "MB".padStart(8),
  " verdict"
);
for (const r of rows) {
  const dupId = r.objects - r.stable_ids;
  const dupSha = r.objects - r.shas;
  const ok = dupId === 0 && dupSha === 0;
  if (!ok) bad++;
  console.log(
    r.source_id.padEnd(30),
    String(r.objects).padStart(6),
    String(r.stable_ids).padStart(7),
    String(r.shas).padStart(7),
    (Number(r.bytes) / 1e6).toFixed(1).padStart(8),
    ok ? " OK" : ` FAIL dup_stable_id=${dupId} dup_sha256=${dupSha}`
  );
}
console.log(`\n${rows.length} source(s), ${bad} failing`);
await pool.end();
process.exit(bad ? 1 : 0);
