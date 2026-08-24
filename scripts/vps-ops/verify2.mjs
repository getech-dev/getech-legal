import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'verify2'});
const a=await pool.query("select count(*)::int objs, count(distinct sha256)::int shas from authority_raw_objects o join authority_sources s on s.id=o.source_id where s.adapter='archetype-runner'");
console.log('archetype-runner totals:',JSON.stringify(a.rows[0]));
const de=await pool.query("select id,adapter,count(o.id)::int n from authority_sources s left join authority_raw_objects o on o.source_id=s.id where s.jurisdiction='us-de' group by 1,2 order by 1");
console.log('DE:'); for(const r of de.rows) console.log('  ',JSON.stringify(r));
const tx=await pool.query("select id,adapter,count(o.id)::int n from authority_sources s left join authority_raw_objects o on o.source_id=s.id where s.jurisdiction='us-tx' group by 1,2 order by 1");
console.log('TX:'); for(const r of tx.rows) console.log('  ',JSON.stringify(r));
// Is identical content always a defect? Check the DE admin-code pairs.
const d=await pool.query(`select left(sha256,10) sha, byte_length, array_agg(stable_id order by stable_id) ids
  from authority_raw_objects where source_id='us-de-admin-code'
  group by 1,2 having count(*)>1`);
console.log('DE admin-code identical-content groups:'); for(const r of d.rows) console.log('  ',JSON.stringify(r));
const w=await pool.query(`select left(sha256,10) sha, byte_length, array_agg(stable_id order by stable_id) ids
  from authority_raw_objects where source_id='us-wa-executive-orders'
  group by 1,2 having count(*)>1`);
console.log('WA exec-order identical-content groups:'); for(const r of w.rows) console.log('  ',JSON.stringify(r));
await pool.end();
