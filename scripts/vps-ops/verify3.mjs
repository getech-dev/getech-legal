import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'verify3'});
const de=await pool.query("select s.id, s.adapter, count(o.id)::int n from authority_sources s left join authority_raw_objects o on o.source_id=s.id where s.jurisdiction in ('us-de','us-tx') group by 1,2 order by 1");
for(const r of de.rows) console.log(' ',r.id.padEnd(24), (r.adapter||'-').padEnd(30), r.n);
const d=await pool.query(`select left(sha256,10) sha, byte_length, array_agg(stable_id order by stable_id) ids
  from authority_raw_objects where source_id='us-de-admin-code' group by 1,2 having count(*)>1`);
console.log('DE admin-code identical-content groups:'); for(const r of d.rows) console.log('  ',JSON.stringify(r));
const w=await pool.query(`select left(sha256,10) sha, byte_length, array_agg(stable_id order by stable_id) ids
  from authority_raw_objects where source_id='us-wa-executive-orders' group by 1,2 having count(*)>1`);
console.log('WA exec-order identical-content groups:'); for(const r of w.rows) console.log('  ',JSON.stringify(r));
await pool.end();
