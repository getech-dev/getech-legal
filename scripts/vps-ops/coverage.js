const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
(async()=>{
 const r=await p.query("select s.jurisdiction j, s.corpus_type t, count(o.*)::int n from authority_sources s left join authority_raw_objects o on o.source_id=s.id group by 1,2 having count(o.*)>0 order by 1,2");
 const m={};
 r.rows.forEach(x=>{ if(!m[x.j]) m[x.j]={}; m[x.j][x.t]=x.n; });
 const cats=["constitution","statute","regulation","register","session-law","court-rule","executive-order","attorney-general-opinion"];
 console.log("  STATE   const  stat  regs  regr  sess rules    EO    AG   done");
 let tot=0;
 Object.keys(m).sort().forEach(j=>{
   const row=cats.map(c=>{const v=m[j][c]; return v?String(v).padStart(6):"     -";}).join("");
   const done=cats.filter(c=>m[j][c]).length; tot+=done;
   console.log("  "+j.padEnd(7)+row+"   "+done+"/8");
 });
 const g=await p.query("select count(distinct source_id)::int s, count(*)::int n, pg_size_pretty(sum(byte_length)) sz from authority_raw_objects");
 console.log("");
 console.log("  TOTAL: "+g.rows[0].s+" sources, "+g.rows[0].n+" objects, "+g.rows[0].sz);
 console.log("  states with any data: "+Object.keys(m).length+" of 51");
 console.log("  category slots filled: "+tot+" of 408 (51 x 8)");
 await p.end();
})().catch(e=>{console.error(e.message);process.exit(1);});
