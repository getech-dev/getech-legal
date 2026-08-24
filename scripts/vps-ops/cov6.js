const pg=require("pg");const p=new pg.Pool({connectionString:process.env.DATABASE_URL});
const GROUP={constitution:"1 const+statutes",statute:"1 const+statutes",regulation:"2 regulations",
 "court-rule":"3 court rules","session-law":"4 sess+register",register:"4 sess+register",
 "executive-order":"5 exec orders","attorney-general-opinion":"6 AG opinions"};
const CATS=["1 const+statutes","2 regulations","3 court rules","4 sess+register","5 exec orders","6 AG opinions"];
(async()=>{
 const r=await p.query("select s.jurisdiction j, s.corpus_type t, count(o.*)::int n from authority_sources s join authority_raw_objects o on o.source_id=s.id group by 1,2");
 const m={};
 r.rows.forEach(x=>{const g=GROUP[x.t]; if(!g)return; if(!m[x.j])m[x.j]={}; m[x.j][g]=(m[x.j][g]||0)+x.n;});
 console.log("  STATE    stat+const   regs   rules  sess+reg     EO      AG   done");
 let filled=0;
 Object.keys(m).sort().forEach(j=>{
   const row=CATS.map(c=>{const v=m[j][c];return v?String(v).padStart(8):"       -";}).join("");
   const d=CATS.filter(c=>m[j][c]).length; filled+=d;
   console.log("  "+j.padEnd(8)+row+"   "+d+"/6");
 });
 console.log("");
 console.log("  states with data: "+Object.keys(m).length+" of 51");
 console.log("  CATEGORY SLOTS: "+filled+" of 306 (51 x 6)  = "+(100*filled/306).toFixed(1)+"%");
 const done=Object.keys(m).filter(j=>CATS.every(c=>m[j][c]));
 console.log("  states COMPLETE on all 6: "+(done.length?done.join(", "):"none")+"  ("+done.length+")");
 await p.end();
})().catch(e=>{console.error(e.message);process.exit(1);});
