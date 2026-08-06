import { writeFile } from "node:fs/promises";
let raw="";for await(const chunk of process.stdin)raw+=chunk;
const items=JSON.parse(raw);if(!Array.isArray(items)||items.length<1000)throw Error(`Invalid manifest ${items?.length}`);
await writeFile("/tmp/de-regulation-manifest.json",JSON.stringify(items));
console.log(JSON.stringify({saved:true,items:items.length,path:"/tmp/de-regulation-manifest.json"}));
