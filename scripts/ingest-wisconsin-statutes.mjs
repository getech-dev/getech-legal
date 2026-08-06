import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";
const { Pool } = pg;
const MODE = process.env.MODE || "statutes";
const ID = MODE === "regulations" ? "us-wi-admin-code" : MODE === "court-rules" ? "us-wi-supreme-court-rules" : MODE === "acts" ? "us-wi-session-laws" : "us-wi-statutes";
const ROOT = MODE === "regulations" ? "https://docs.legis.wisconsin.gov/code/admin_code" : MODE === "court-rules" ? "https://www.wicourts.gov/supreme/sc_rules.jsp" : MODE === "acts" ? "https://docs.legis.wisconsin.gov/document/acts/2025/top" : "https://docs.legis.wisconsin.gov/statutes/statutes";
const need = (n) => process.env[n] || (() => { throw Error(`${n} required`); })();
const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const pool = new Pool({ connectionString: need("DATABASE_URL"), max: 3, application_name: ID });
const bucket = need("CLOUDFLARE_R2_BUCKET");
const s3 = new S3Client({ region: "auto", endpoint: need("CLOUDFLARE_R2_ENDPOINT"), credentials: { accessKeyId: need("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: need("CLOUDFLARE_R2_SECRET_ACCESS_KEY") } });
const fetchBytes = async (url) => { let last; for (let i=0;i<5;i++) try { const r=await fetch(url,{signal:AbortSignal.timeout(120000)}); if(!r.ok) throw Error(`${r.status} ${url}`); return new Uint8Array(await r.arrayBuffer()); } catch(e) { last=e; await new Promise(r=>setTimeout(r,1000*(i+1))); } throw last; };
try {
  const html = new TextDecoder().decode(await fetchBytes(ROOT));
  let urls;
  if (MODE === "acts") {
    urls=[...new Set([...html.matchAll(/href=["']([^"']+)["']/gi)].map(m=>new URL(m[1],ROOT).toString()).filter(u=>/^https:\/\/docs\.legis\.wisconsin\.gov\/document\/acts\/2025\/\d+\.pdf$/i.test(u)))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})); if(urls.length<1)throw Error('No current Wisconsin acts');
  } else if (MODE === "court-rules") {
    const chapters=['10','11','12','13','14','20A','20B','21','22','23','30','31','32','33','35','36','40','50','60','61','62','63','68','70','71','72','73','74','75','80','81','82','98','99'];
    urls=chapters.map(ch=>`https://www.wicourts.gov/sc/rules/chap${ch}.pdf`);
  } else if (MODE === "regulations") {
    const agencies=[...new Set([...html.matchAll(/href=["']([^"']+)["']/gi)].map(m=>new URL(m[1],ROOT).toString()).filter(u=>/^https:\/\/docs\.legis\.wisconsin\.gov\/document\/administrativecode\/[^/#]+$/i.test(u)).filter(u=>!/\/(?:published|using|differences|emr_notification)$/i.test(u)))];
    const all=[]; for(let i=0;i<agencies.length;i++){const page=new TextDecoder().decode(await fetchBytes(agencies[i]));all.push(...[...page.matchAll(/href=["']([^"']+\.pdf)["']/gi)].map(m=>new URL(m[1],agencies[i]).toString()).filter(u=>/\/document\/administrativecode\//i.test(u)));console.log(JSON.stringify({inventoryAgency:i+1,totalAgencies:agencies.length,found:all.length}));}
    urls=[...new Set(all)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})); if(urls.length<500)throw Error(`Unexpected Wisconsin administrative code inventory ${urls.length}`);
  } else { urls=[...new Set([...html.matchAll(/href=["']([^"']+)["']/gi)].map(m=>new URL(m[1],ROOT).toString()).filter(u=>/^https:\/\/docs\.legis\.wisconsin\.gov\/document\/statutes\/[^/]+\.pdf$/i.test(u)))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})); if(urls.length<300)throw Error(`Unexpected Wisconsin statute inventory ${urls.length}`); }
  const corpus=MODE==='regulations'?'regulation':MODE==='court-rules'?'court-rule':MODE==='acts'?'session-law':'statute', note=MODE==='regulations'?'Complete chapter-level PDFs enumerated from every agency in the official current administrative code index.':MODE==='court-rules'?'Current statewide Supreme Court Rules chapter PDFs from Wisconsin Court System.':MODE==='acts'?'Current biennium enacted acts retained as statutory provenance.':'Complete chapter-level PDFs enumerated by the official current statutes index.';
  await pool.query(`insert into authority_sources(id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at) values($1,'us-wi',$3,'Wisconsin Legislature',$2,'wisconsin-legislature-pdf-index','cleared','Wisconsin Legislature','Continuous',$4,current_date) on conflict(id) do update set automation_status='cleared',history_note=excluded.history_note,last_reviewed_at=current_date,updated_at=now()`,[ID,ROOT,corpus,note]);
  await pool.query(`update authority_crawl_runs set status='failed',finished_at=now() where source_id=$1 and status='running'`,[ID]);
  const run=(await pool.query(`insert into authority_crawl_runs(source_id,run_kind,artifacts_planned) values($1,'backfill',$2) returning id`,[ID,urls.length])).rows[0].id;
  for (let i=0;i<urls.length;i++) {
    const url=urls[i], chapter=decodeURIComponent(new URL(url).pathname.split('/').at(-1)).replace(/\.pdf$/i,''), stable=`chapter/${encodeURIComponent(chapter)}/pdf`;
    const prior=await pool.query(`select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 limit 1`,[ID,stable]);
    if(prior.rowCount){const h=await s3.send(new HeadObjectCommand({Bucket:bucket,Key:prior.rows[0].object_key}));if(Number(h.ContentLength)!==Number(prior.rows[0].byte_length))throw Error(`R2 mismatch ${stable}`);await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1 where id=$1`,[run]);continue;}
    const bytes=await fetchBytes(url); if(bytes.length<1000||new TextDecoder().decode(bytes.slice(0,4))!=="%PDF")throw Error(`Invalid PDF ${url}`);
    const sha=createHash('sha256').update(bytes).digest('hex'),rev=createHash('sha256').update(`${ID}\0${stable}\0${sha}`).digest('hex'),key=`${prefix}/authority-index/us-state/${ID}/${stable}/${rev}.pdf`;
    await s3.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:'application/pdf',Metadata:{sha256:sha,source:ID}}));
    const head=await s3.send(new HeadObjectCommand({Bucket:bucket,Key:key})); if(Number(head.ContentLength)!==bytes.length)throw Error(`Upload mismatch ${stable}`);
    await pool.query(`insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,retrieved_at,crawl_run_id,metadata) values($1,$2,$3,$4,$5,$6,$7,'application/pdf',now(),$8,$9::jsonb) on conflict(source_id,stable_id,sha256) do nothing`,[ID,stable,rev,url,key,sha,bytes.length,run,JSON.stringify({chapter,format:'pdf'})]);
    await pool.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb where id=$1`,[run,JSON.stringify({nextIndex:i+1})]); console.log(JSON.stringify({completed:i+1,total:urls.length,chapter,bytes:bytes.length}));
  }
  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now() where id=$1`,[run]); console.log(JSON.stringify({completed:true,sourceId:ID,artifacts:urls.length,runId:run}));
} finally { await pool.end(); }
