import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadEnvFile } from "node:process";
import {
  NewYorkOpenLegislationAdapter,
  WashingtonRcwAdapter,
  authorityObjectKey,
  type StateAuthorityAdapter,
} from "../src/state-law";

try {
  loadEnvFile(".env.local");
} catch (error) {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code !== "ENOENT") throw error;
}

async function main(): Promise<void> {
  const [source, identifier] = process.argv.slice(2);
  if (!source || !identifier || !["wa", "ny"].includes(source)) {
    throw new Error("Usage: npm run fixture:state-law -- <wa|ny> <RCW-citation|NY-law-ID>");
  }

  const userAgent = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (internal archival fixture)";
  const adapter: StateAuthorityAdapter = source === "wa"
    ? new WashingtonRcwAdapter(globalThis.fetch, userAgent)
    : new NewYorkOpenLegislationAdapter(process.env.NYS_OPENLEG_API_KEY || "", globalThis.fetch, userAgent);
  const artifact = adapter.enumerate([identifier])[0];
  if (!artifact) throw new Error("Adapter returned no artifact.");
  const result = await adapter.download(artifact);
  if (result.status !== "downloaded") throw new Error("A fixture download unexpectedly returned unchanged without a local prior object.");

  const root = path.resolve(process.env.AUTHORITY_LOCAL_DIR || ".authority-fixtures");
  const objectKey = authorityObjectKey(result, process.env.CLOUDFLARE_R2_PREFIX || "getech-legal");
  const target = path.resolve(root, ...objectKey.split("/"));
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) throw new Error("Fixture path escaped AUTHORITY_LOCAL_DIR.");
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await writeFile(target, result.bytes, { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  }

  console.log(JSON.stringify({
    sourceId: result.artifact.sourceId,
    stableId: result.artifact.stableId,
    sourceUrl: result.artifact.sourceUrl,
    objectKey,
    localPath: target,
    bytes: result.bytes.byteLength,
    sha256: result.sha256,
    contentType: result.contentType,
    retrievedAt: result.retrievedAt,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
