const API="https://regulations.delaware.gov/api/AdminCode/";
async function json(path,body){let last;for(let i=0;i<12;i++)try{const r=await fetch(API+path,{method:body?"POST":"GET",headers:body?{"content-type":"application/json"}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});if(!r.ok){const e=Error(`${r.status} ${path}`);e.status=r.status;throw e;}return await r.json();}catch(e){last=e;await new Promise(r=>setTimeout(r,e.status===403?20000:1000*(i+1)));}throw last;}
const titles=await json("titles"),routes=[];let activeHtml=0,repealedHtml=0;
function walk(nodes){for(const n of nodes||[]){if(n.publicSiteRegulationUniqueUrl&&n.hasHtml){routes.push(n.publicSiteRegulationUniqueUrl);n.isRepealed?repealedHtml++:activeHtml++;}walk(n.units);}}
for(const title of titles)walk((await json("title",{regulationUrl:title.publicSiteRegulationUniqueUrl})).regulatoryUnits);
if(process.env.COUNT_ONLY){process.stdout.write(JSON.stringify({titles:titles.length,htmlRoutes:routes.length,activeHtml,repealedHtml}));process.exit(0);}
const out=new Array(routes.length);let next=0;
async function worker(){for(;;){const i=next++;if(i>=routes.length)return;const route=routes[i],detail=await json("regulation",{regulationUrl:route}),parts=route.split("/").filter(Boolean);out[i]=detail.pdfId?{url:`${API}${parts[1]}/${parts.at(-1)}/${detail.pdfId}`,stable:`${parts[1]}/regulation/${parts.at(-1)}`}:null;await new Promise(r=>setTimeout(r,350));}}
await worker();
const downloadable=out.filter(Boolean);if(downloadable.length<1000)throw Error(`Unexpected inventory ${downloadable.length}/${routes.length}`);
process.stdout.write(JSON.stringify(downloadable));
