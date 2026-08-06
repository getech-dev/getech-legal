/** Diagnose the reported us-tx-ag-opinions failed runs, and audit automation_status corpus-wide. */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "run-diagnosis" });

const runs = await pool.query(
  `select id, status, artifacts_planned, artifacts_downloaded, artifacts_unchanged,
          started_at, finished_at, checkpoint
   from authority_crawl_runs where source_id='us-tx-ag-opinions' order by started_at`);
console.log(`== us-tx-ag-opinions runs: ${runs.rowCount} ==`);
for (const r of runs.rows) {
  console.log(`  ${String(r.status).padEnd(10)} planned=${r.artifacts_planned} dl=${r.artifacts_downloaded} ` +
              `unchanged=${r.artifacts_unchanged} started=${new Date(r.started_at).toISOString().slice(11, 19)} ` +
              `finished=${r.finished_at ? new Date(r.finished_at).toISOString().slice(11, 19) : "-"}`);
}

const live = await pool.query(
  `select count(*)::int objects from authority_raw_objects where source_id='us-tx-ag-opinions'`);
console.log(`  objects actually in corpus: ${live.rows[0].objects}`);

console.log("\n== automation_status across all sources ==");
const st = await pool.query(
  `select automation_status, count(*)::int n, array_agg(id order by id) ids
   from authority_sources group by 1 order by 2 desc`);
for (const r of st.rows) {
  console.log(`  ${String(r.automation_status).padEnd(10)} ${String(r.n).padStart(3)}  ${r.ids.slice(0, 8).join(", ")}${r.ids.length > 8 ? " …" : ""}`);
}
await pool.end();
