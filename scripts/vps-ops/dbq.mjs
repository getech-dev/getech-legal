import pg from 'pg';
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: 'schema-probe' });
const q = async (label, sql, params=[]) => { const r = await pool.query(sql, params); console.log('==', label); console.log(JSON.stringify(r.rows, null, 1)); };
await q('corpus_types', "select corpus_type, count(*)::int n from authority_sources group by 1 order by 1");
await q('constraints', "select conname, pg_get_constraintdef(oid) def from pg_constraint where conrelid='authority_sources'::regclass");
await q('de_sources', "select s.id, s.corpus_type, count(o.id)::int objects, coalesce(sum(o.byte_length),0)::bigint bytes from authority_sources s left join authority_raw_objects o on o.source_id=s.id where s.jurisdiction='us-de' group by 1,2 order by 1");
await q('all_jurisdictions', "select jurisdiction, count(*)::int sources from authority_sources group by 1 order by 1");
await pool.end();
