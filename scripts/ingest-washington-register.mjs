import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const ID = "us-wa-register";
const INDEX = "https://lawfilesext.leg.wa.gov/law/wsr/wsrbyissue.htm";
const PREFIX = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
const UA = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (public-law archive; ife@getech.dev)";
const env = (name) => process.env[name] || (() => { throw new Error(`${name} is required`); })();
const pool = new Pool({ connectionString: env("DATABASE_URL"), max: 4, application_name: "washington-register" });
const s3 = new S3Client({ region: "auto", endpoint: env("CLOUDFLARE_R2_ENDPOINT"), credentials: { accessKeyId: env("CLOUDFLARE_R2_ACCESS_KEY_ID"), secretAccessKey: env("CLOUDFLARE_R2_SECRET_ACCESS_KEY") } });
const bucket = env("CLOUDFLARE_R2_BUCKET");

async function fetchBytes(url) {
  const response = await fetch(url.replace(/^http:/, "https:"), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`${response.status} from ${url}`);
  return { bytes: new Uint8Array(await response.arrayBuffer()), type: response.headers.get("content-type") || "application/octet-stream", finalUrl: response.url };
}

try {
  const index = await fetchBytes(INDEX);
  const html = new TextDecoder().decode(index.bytes);
  const artifacts = [...new Set([...html.matchAll(/href\s*=\s*(?:["']([^"']+)["']|([^\s>]+))/gi)].map((m) => new URL(m[1] || m[2], INDEX).toString().replace(/^http:/, "https:")))]
    .filter((url) => /\/law\/wsr\/(?:\d{4}\/\d{2}\/\d{2}-\d{2}\.(?:htm|pdf)|1978-1996\/\d{2}-\d{2}\.pdf|82-20WsrIssue\.htm)$/i.test(new URL(url).pathname))
    .map((url) => ({ url, issue: new URL(url).pathname.match(/(\d{2}-\d{2})(?:\.htm|\.pdf|WsrIssue\.htm)$/i)?.[1] }))
    .filter((x) => x.issue).sort((a,b) => a.issue.localeCompare(b.issue));
  if (artifacts.length < 1_100) throw new Error(`Register inventory unexpectedly small: ${artifacts.length}`);
  await pool.query(`insert into authority_sources (id,jurisdiction,corpus_type,publisher,official_url,adapter,automation_status,attribution,cadence,history_note,last_reviewed_at)
    values ($1,'us-wa','register','Washington State Legislature, Code Reviser',$2,'washington-register-issues','cleared','Washington State Register','Twice monthly','Official issue archive beginning in 1978.',current_date)
    on conflict(id) do update set official_url=excluded.official_url,last_reviewed_at=current_date,updated_at=now()`,[ID,INDEX]);
  const run=(await pool.query(`insert into authority_crawl_runs(source_id,run_kind,artifacts_planned,checkpoint) values($1,'backfill',$2,'{}') returning id`,[ID,artifacts.length])).rows[0].id;
  let cursor = 0;
  async function ingestWorker() {
   while (true) {
    const i = cursor++;
    if (i >= artifacts.length) return;
    const a=artifacts[i]; const year=Number(a.issue.slice(0,2)) >= 78 ? `19${a.issue.slice(0,2)}` : `20${a.issue.slice(0,2)}`; const stable=`issue/${year}/${a.issue}`;
    const prior=await pool.query(`select object_key,byte_length from authority_raw_objects where source_id=$1 and stable_id=$2 order by retrieved_at desc limit 1`,[ID,stable]);
    if(prior.rowCount){const h=await s3.send(new HeadObjectCommand({Bucket:bucket,Key:prior.rows[0].object_key}));if(Number(h.ContentLength)!==Number(prior.rows[0].byte_length))throw new Error(`R2 mismatch ${stable}`);await pool.query(`update authority_crawl_runs set artifacts_unchanged=artifacts_unchanged+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`,[run,JSON.stringify({nextIndex:i+1})]);continue;}
    const {bytes,type,finalUrl}=await fetchBytes(a.url); if(bytes.length<200)throw new Error(`Invalid issue ${stable}`);
    const pdf=new TextDecoder().decode(bytes.slice(0,4))==="%PDF"; const ext=pdf?"pdf":"html"; if(!pdf&&!new TextDecoder().decode(bytes.slice(0,500)).match(/<(!doctype|html)/i))throw new Error(`Unexpected format ${stable}`);
    const sha=createHash("sha256").update(bytes).digest("hex");const rev=createHash("sha256").update(`${ID}\0${stable}\0${sha}`).digest("hex");const key=`${PREFIX}/authority-index/us-state/${ID}/${year}/${a.issue}/${rev}.${ext}`;
    await s3.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:pdf?"application/pdf":"text/html",Metadata:{sha256:sha,source:ID,issue:a.issue}}));const head=await s3.send(new HeadObjectCommand({Bucket:bucket,Key:key}));if(Number(head.ContentLength)!==bytes.length)throw new Error(`Upload mismatch ${stable}`);
    await pool.query(`insert into authority_raw_objects(source_id,stable_id,revision_id,source_url,object_key,sha256,byte_length,content_type,source_version,retrieved_at,crawl_run_id,metadata) values($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10,$11::jsonb) on conflict(source_id,stable_id,sha256) do nothing`,[ID,stable,rev,finalUrl,key,sha,bytes.length,pdf?"application/pdf":"text/html",a.issue,run,JSON.stringify({issue:a.issue,year:Number(year),official:true})]);
    await pool.query(`update authority_crawl_runs set artifacts_downloaded=artifacts_downloaded+1,checkpoint=$2::jsonb,updated_at=now() where id=$1`,[run,JSON.stringify({nextIndex:i+1})]);if((i+1)%25===0)console.log(JSON.stringify({completed:i+1,total:artifacts.length}));
   }
  }
  await Promise.all(Array.from({ length: 6 }, () => ingestWorker()));
  await pool.query(`update authority_crawl_runs set status='completed',finished_at=now(),updated_at=now() where id=$1`,[run]);console.log(JSON.stringify({completed:true,runId:run,artifacts:artifacts.length}));
} finally { await pool.end(); }
