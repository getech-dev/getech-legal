import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import pg from "pg";
const { Pool } = pg;
const need=(n)=>process.env[n]||(()=>{throw Error(`${n} required`)})();
const jurisdiction=need("JURISDICTION"), prefix=(process.env.CLOUDFLARE_R2_PREFIX||"getech-legal").replace(/^\/+|\/+$/g,"");
const pool=new Pool({connectionString:need("DATABASE_URL"),application_name:"authority-storage-audit"});
const bucket=need("CLOUDFLARE_R2_BUCKET"),s3=new S3Client({region:"auto",endpoint:need("CLOUDFLARE_R2_ENDPOINT"),credentials:{accessKeyId:need("CLOUDFLARE_R2_ACCESS_KEY_ID"),secretAccessKey:need("CLOUDFLARE_R2_SECRET_ACCESS_KEY")}});
try{
 const db=await pool.query(`select o.source_id,o.object_key,o.byte_length from authority_raw_objects o join authority_sources s on s.id=o.source_id where s.jurisdiction=$1 order by o.source_id,o.object_key`,[jurisdiction]);
 const sources=await pool.query(`select id,corpus_type,automation_status from authority_sources where jurisdiction=$1 order by id`,[jurisdiction]);
 const by=new Map(sources.rows.map(s=>[s.id,new Map()])); for(const row of db.rows){if(!by.has(row.source_id))by.set(row.source_id,new Map());by.get(row.source_id).set(row.object_key,Number(row.byte_length));}
 const results=[]; for(const [sourceId,dbObjects] of by){const r2=new Map();let token;do{const page=await s3.send(new ListObjectsV2Command({Bucket:bucket,Prefix:`${prefix}/authority-index/us-state/${sourceId}/`,ContinuationToken:token}));for(const o of page.Contents||[])r2.set(o.Key,Number(o.Size));token=page.IsTruncated?page.NextContinuationToken:undefined;}while(token);const missing=[...dbObjects].filter(([k])=>!r2.has(k)),extra=[...r2].filter(([k])=>!dbObjects.has(k)),sizeMismatch=[...dbObjects].filter(([k,n])=>r2.has(k)&&r2.get(k)!==n);results.push({sourceId,dbCount:dbObjects.size,r2Count:r2.size,dbBytes:[...dbObjects.values()].reduce((a,b)=>a+b,0),r2Bytes:[...r2.values()].reduce((a,b)=>a+b,0),missing:missing.length,extra:extra.length,sizeMismatch:sizeMismatch.length});}
 const failures=results.filter(x=>x.missing||x.extra||x.sizeMismatch||x.dbCount!==x.r2Count||x.dbBytes!==x.r2Bytes);console.log(JSON.stringify({completed:failures.length===0,jurisdiction,registeredSources:sources.rows,failures,results}));if(failures.length)process.exitCode=1;
}finally{await pool.end();}
