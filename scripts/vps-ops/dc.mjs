import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'dupe-check'});
const r=await pool.query(`select left(sha256,10) sha, byte_length, content_type,
   array_agg(stable_id order by stable_id) ids, array_agg(source_url order by stable_id) urls
   from authority_raw_objects where source_id='us-de-session-laws'
   group by 1,2,3 having count(*)>1 order by 2`);
console.log('duplicate-content groups:', r.rowCount);
for(const x of r.rows) console.log(JSON.stringify(x,null,1));
await pool.end();
