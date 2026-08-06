/** Precise done-vs-remaining for Delaware and Texas across the six categories. */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "de-tx-status" });

const rows = await pool.query(
  `select s.jurisdiction, s.id, s.corpus_type, s.automation_status,
          count(o.id)::int objects, coalesce(sum(o.byte_length),0)::bigint bytes,
          count(distinct o.sha256)::int shas
   from authority_sources s left join authority_raw_objects o on o.source_id = s.id
   where s.jurisdiction in ('us-de','us-tx')
   group by 1,2,3,4 order by 1,2`);

let cur = "";
for (const r of rows.rows) {
  if (r.jurisdiction !== cur) { cur = r.jurisdiction; console.log(`\n===== ${cur} =====`); }
  const dupes = r.objects - r.shas;
  console.log(`  ${r.id.padEnd(24)} ${r.corpus_type.padEnd(25)} ${String(r.objects).padStart(6)} objs  ` +
              `${(Number(r.bytes) / 1e6).toFixed(1).padStart(9)} MB  ${r.automation_status}` +
              `${dupes ? `  DUPES=${dupes}` : ""}`);
}

console.log("\n===== crawl runs (latest per source) =====");
const runs = await pool.query(
  `select distinct on (source_id) source_id, status, artifacts_planned, artifacts_downloaded,
          artifacts_unchanged, started_at
   from authority_crawl_runs
   where source_id like 'us-de%' or source_id like 'us-tx%'
   order by source_id, started_at desc`);
for (const r of runs.rows) {
  console.log(`  ${r.source_id.padEnd(24)} ${String(r.status).padEnd(10)} planned=${String(r.artifacts_planned).padStart(6)} ` +
              `dl=${String(r.artifacts_downloaded).padStart(6)} unchanged=${r.artifacts_unchanged}`);
}

console.log("\n===== scope check =====");
const cl = await pool.query(
  `select count(*)::int n from authority_sources where corpus_type='case-law' and jurisdiction in ('us-de','us-tx')`);
console.log(`  case-law sources in DE/TX: ${cl.rows[0].n}`);
await pool.end();
