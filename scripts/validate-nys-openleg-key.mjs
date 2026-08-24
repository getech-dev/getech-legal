import fs from "node:fs";

const saved = fs.readFileSync("/tmp/nys-openleg-key.txt", "utf8").trim();
const key = saved.includes("=") ? saved.slice(saved.indexOf("=") + 1).trim() : saved;
const url = new URL("https://legislation.nysenate.gov/api/3/laws");
url.searchParams.set("limit", "1");
url.searchParams.set("key", key);
const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
const body = await response.json();
console.log(JSON.stringify({ status: response.status, success: body.success, total: body.total, responseType: body.responseType }));
if (!response.ok || !body.success) process.exitCode = 1;
