const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
(async()=>{
  const r=await p.query("select id,source_id,started_at from authority_crawl_runs where status='running' and started_at < now() - interval '2 hours' order by started_at");
  console.log("  stale 'running' runs:",r.rows.length);
  r.rows.forEach(x=>console.log("    "+x.source_id.padEnd(24),String(x.started_at).slice(0,19)));
  if(r.rows.length){
    const q=await p.query("update authority_crawl_runs set status='failed', finished_at=now(), updated_at=now() where status='running' and started_at < now() - interval '2 hours'");
    console.log("  finalised as failed:",q.rowCount);
  }
  const s=await p.query("select status, count(*)::int c from authority_crawl_runs group by 1 order by 2 desc");
  console.log("  run-table state now:", s.rows.map(x=>x.status+"="+x.c).join(" "));
  await p.end();
})().catch(e=>{console.error("  ERR",e.message);process.exit(1);});
