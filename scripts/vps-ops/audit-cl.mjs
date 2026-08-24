// Diagnostic: how many Washington opinions CourtListener reports, with and
// without the 2013 cutoff.
//
// Reserves from the SAME shared budget the application uses
// (provider_rate_reservations, migration 012) so these requests are counted
// against the account rather than spent invisibly. Runs under plain node, so it
// talks to the table directly instead of importing the TypeScript limiter — the
// grant test is only a row count, which is the easy half of the window rule.
// It REFUSES rather than waits: a diagnostic should not sit on a connection for
// an hour, and "no room in the hourly budget" is a useful answer by itself.
import pg from 'pg';

const CAPS = [
  { label: 'per-minute', max: Number(process.env.COURTLISTENER_REQUESTS_PER_MINUTE ?? 9), ms: 60_500 },
  { label: 'hourly', max: Number(process.env.COURTLISTENER_REQUESTS_PER_HOUR ?? 70), ms: 3_600_500 },
  { label: 'daily', max: Number(process.env.COURTLISTENER_REQUESTS_PER_DAY ?? 285), ms: 86_400_500 },
];

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: 'audit-cl' });

/** Returns null when granted, or the label of the cap that is full. */
async function reserve() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("select pg_advisory_xact_lock(hashtext('courtlistener')::bigint)");
    for (const cap of CAPS) {
      const { rows } = await client.query(
        `select count(*)::int n from provider_rate_reservations
          where provider = 'courtlistener' and started_at > now() - ($1::bigint * interval '1 millisecond')`,
        [cap.ms],
      );
      if (rows[0].n >= cap.max) { await client.query('COMMIT'); return cap.label; }
    }
    await client.query("insert into provider_rate_reservations (provider) values ('courtlistener')");
    await client.query('COMMIT');
    return null;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

const base = 'https://www.courtlistener.com/api/rest/v4/search/';
const headers = { Authorization: 'Token ' + process.env.COURTLISTENER_API_TOKEN };
for (const court of ['wash', 'washctapp']) {
  for (const qs of ['type=o&court=' + court + '&filed_after=2013-02-22', 'type=o&court=' + court]) {
    const full = await reserve();
    if (full) { console.log(JSON.stringify({ court, qs, skipped: `${full} budget is full` })); continue; }
    const r = await fetch(base + '?' + qs, { headers });
    let j = {};
    try { j = await r.json() } catch {};
    console.log(JSON.stringify({ court, qs, status: r.status, count: j.count, keys: Object.keys(j).slice(0, 8), detail: j.detail }));
  }
}
await pool.end();
