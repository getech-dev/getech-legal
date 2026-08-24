/**
 * Verify the coordination session's reported fixes, and test their correction
 * to the duplicate-content gate.
 *
 * Their point: `count(*) == count(distinct sha256)` run CORPUS-WIDE flags
 * legitimate duplicates, because an archive corpus and a current corpus
 * correctly share bytes for anything unchanged between snapshots. The gate must
 * be scoped per source. Checking whether my own implementation had that flaw.
 */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "verify-claims" });

const claims = await pool.query(
  `select s.id, count(o.id)::int objects, count(distinct o.sha256)::int shas
   from authority_sources s left join authority_raw_objects o on o.source_id = s.id
   where s.id in ('us-sc-code','us-tx-court-rules','us-nv-nrs','us-or-ors','us-ri-statutes','us-ny-court-rules')
   group by 1 order by 1`);
console.log("== reported fixes ==");
for (const r of claims.rows) console.log(`   ${r.id.padEnd(22)} ${String(r.objects).padStart(6)} objects  ${r.shas} distinct sha`);

// Their claim: corpus-wide, ignoring source, produces false positives.
const wide = await pool.query(
  `select count(*)::int total, count(distinct sha256)::int distinct_sha from authority_raw_objects`);
console.log("\n== gate run CORPUS-WIDE (their warning) ==");
console.log(`   objects=${wide.rows[0].total} distinct_sha=${wide.rows[0].distinct_sha} ` +
            `=> would flag ${wide.rows[0].total - wide.rows[0].distinct_sha} "duplicates"`);

// Where does that cross-source overlap actually live?
const cross = await pool.query(
  `select array_agg(distinct source_id order by source_id) sources, count(*)::int n
   from authority_raw_objects
   where sha256 in (select sha256 from authority_raw_objects group by sha256 having count(distinct source_id) > 1)
   group by sha256 having count(distinct source_id) > 1 limit 5`);
console.log("\n== sample cross-source identical content ==");
for (const r of cross.rows) console.log("   ", JSON.stringify(r));
const pairCount = await pool.query(
  `select count(*)::int n from (select sha256 from authority_raw_objects
     group by sha256 having count(distinct source_id) > 1) x`);
console.log(`   distinct contents shared across sources: ${pairCount.rows[0].n}`);

// My implementation, scoped per source - the correct form.
const scoped = await pool.query(
  `select source_id, count(*)::int objects, count(distinct sha256)::int shas
   from authority_raw_objects group by 1 having count(*) <> count(distinct sha256) order by 1`);
console.log(`\n== gate run PER SOURCE (my implementation): ${scoped.rowCount || "NONE"} flagged ==`);
for (const r of scoped.rows) console.log("   ", JSON.stringify(r));
await pool.end();
