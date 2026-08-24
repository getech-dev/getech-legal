/**
 * Re-status self-certified sources from 'cleared' to 'candidate'.
 *
 * Owner-authorised 2026-08-06. Every one of these was set to 'cleared' by the
 * ingester that crawled it - no human ever reviewed them - so 'cleared' was a
 * claim the system made about itself. 'candidate' is the truthful value until a
 * person reviews the source's permission posture.
 *
 * Touches authority_sources only. No artifact, no R2 object, and no crawl run is
 * affected. Runs dry unless RESTATUS_CONFIRM=yes.
 */
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: "restatus" });
const confirm = process.env.RESTATUS_CONFIRM === "yes";

const targets = await pool.query(
  `select id, jurisdiction, corpus_type, adapter, automation_status, last_reviewed_at
   from authority_sources where automation_status='cleared' order by jurisdiction, id`);

console.log(`=== ${confirm ? "UPDATING" : "DRY RUN"}: ${targets.rowCount} sources 'cleared' -> 'candidate' ===`);
for (const r of targets.rows) {
  const reviewed = r.last_reviewed_at ? new Date(r.last_reviewed_at).toISOString().slice(0, 10) : "never";
  console.log(`  ${r.jurisdiction}  ${r.id.padEnd(26)} ${String(r.corpus_type).padEnd(26)} last_reviewed_at=${reviewed}`);
}

// last_reviewed_at was also written by the crawler. A source that has never been
// reviewed but carries a review date is a contradiction, so report the count.
const stamped = targets.rows.filter((r) => r.last_reviewed_at).length;
console.log(`\n  of these, ${stamped} carry a last_reviewed_at date written by the crawler, not by a reviewer`);

if (!confirm) {
  console.log("\nDry run only. Set RESTATUS_CONFIRM=yes to apply.");
  await pool.end();
  process.exit(0);
}

const res = await pool.query(
  `update authority_sources set automation_status='candidate', updated_at=now()
   where automation_status='cleared'`);
console.log(`\napplied: ${res.rowCount} rows updated`);

const after = await pool.query(
  `select automation_status, count(*)::int n from authority_sources group by 1 order by 2 desc`);
console.log("resulting distribution:");
for (const r of after.rows) console.log(`   ${String(r.automation_status).padEnd(10)} ${r.n}`);
await pool.end();
