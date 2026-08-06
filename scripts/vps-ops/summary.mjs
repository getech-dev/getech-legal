import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,application_name:'state-summary'});
const r=await pool.query(`select s.jurisdiction, s.id, s.corpus_type, count(o.id)::int objects,
  coalesce(sum(o.byte_length),0)::bigint bytes, max(o.retrieved_at)::date last_retrieved
  from authority_sources s left join authority_raw_objects o on o.source_id=s.id
  group by 1,2,3 order by 1,2`);
let cur='';
for(const x of r.rows){ if(x.jurisdiction!==cur){cur=x.jurisdiction;console.log('\n== '+cur);} 
  console.log(`   ${x.id.padEnd(30)} ${x.corpus_type.padEnd(12)} ${String(x.objects).padStart(6)} objs  ${(Number(x.bytes)/1e6).toFixed(1).padStart(8)} MB  ${x.last_retrieved||'-'}`); }
const cl=await pool.query("select count(*)::int n from authority_sources where corpus_type='case-law'");
console.log('\ncase-law sources:', cl.rows[0].n);
const runs=await pool.query("select source_id,status,count(*)::int n from authority_crawl_runs group by 1,2 having status<>'completed' order by 1");
console.log('non-completed crawl runs:', JSON.stringify(runs.rows));
await pool.end();
