import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'src-scan'});
const r=await pool.query(`select s.jurisdiction, s.id, s.corpus_type, s.adapter, s.automation_status,
   count(o.id)::int objects, coalesce(sum(o.byte_length),0)::bigint bytes,
   min(o.retrieved_at) first_obj
   from authority_sources s left join authority_raw_objects o on o.source_id=s.id
   group by 1,2,3,4,5 order by min(o.retrieved_at) nulls last`);
console.log('total sources:', r.rowCount);
for(const x of r.rows) console.log(` ${x.jurisdiction}  ${x.id.padEnd(26)} ${String(x.objects).padStart(6)} objs  ${x.adapter||'-'}  ${x.first_obj?new Date(x.first_obj).toISOString().slice(0,16):'never'}`);
await pool.end();
