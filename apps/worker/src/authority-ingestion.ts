import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { database } from "@getech/database";
import {
  NewYorkOpenLegislationAdapter,
  WashingtonRcwAdapter,
  authorityObjectKey,
  type AuthoritySourceId,
  type DownloadedAuthorityArtifact,
  type StateAuthorityAdapter,
} from "@getech/research/state-law";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

type AuthorityJobPayload = {
  sourceId: AuthoritySourceId;
  identifiers: string[];
  runKind?: "fixture" | "backfill" | "incremental";
  storage?: "local" | "r2";
};

type RawStorage = { put(download: DownloadedAuthorityArtifact): Promise<string> };

class LocalRawStorage implements RawStorage {
  constructor(private readonly root: string, private readonly prefix: string) {}

  async put(download: DownloadedAuthorityArtifact): Promise<string> {
    const objectKey = authorityObjectKey(download, this.prefix);
    const resolvedRoot = path.resolve(this.root);
    const target = path.resolve(resolvedRoot, ...objectKey.split("/"));
    if (target !== resolvedRoot && !target.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error("Authority local path escaped its configured root.");
    await mkdir(path.dirname(target), { recursive: true });
    try {
      await writeFile(target, download.bytes, { flag: "wx" });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    }
    return objectKey;
  }
}

class R2RawStorage implements RawStorage {
  private readonly client: S3Client;
  constructor(private readonly bucket: string, endpoint: string, accessKeyId: string, secretAccessKey: string, private readonly prefix: string) {
    this.client = new S3Client({ region: "auto", endpoint, credentials: { accessKeyId, secretAccessKey } });
  }

  async put(download: DownloadedAuthorityArtifact): Promise<string> {
    const objectKey = authorityObjectKey(download, this.prefix);
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      Body: download.bytes,
      ContentType: download.contentType,
      Metadata: { sha256: download.sha256, revision: download.revisionId, source: download.artifact.sourceId },
    }));
    return objectKey;
  }
}

function storageFor(mode?: "local" | "r2"): RawStorage {
  const configured = process.env.AUTHORITY_STORAGE;
  if (configured && configured !== "local" && configured !== "r2") throw new Error("AUTHORITY_STORAGE must be local or r2.");
  if (process.env.NODE_ENV === "production" && !configured && !mode) throw new Error("AUTHORITY_STORAGE=r2 is required in production.");
  const selected = mode ?? configured ?? "local";
  if (process.env.NODE_ENV === "production" && selected === "local" && process.env.AUTHORITY_ALLOW_LOCAL_FIXTURES !== "true") {
    throw new Error("Local authority storage is disabled in production.");
  }
  const prefix = (process.env.CLOUDFLARE_R2_PREFIX || "getech-legal").replace(/^\/+|\/+$/g, "");
  if (selected === "local") {
    return new LocalRawStorage(process.env.AUTHORITY_LOCAL_DIR || path.resolve(".authority-fixtures"), prefix);
  }
  const endpoint = process.env.CLOUDFLARE_R2_ENDPOINT;
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  const bucket = process.env.CLOUDFLARE_R2_BUCKET;
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) throw new Error("R2 authority storage is selected but its endpoint, credentials, or bucket are missing.");
  return new R2RawStorage(bucket, endpoint, accessKeyId, secretAccessKey, prefix);
}

function adapterFor(sourceId: AuthoritySourceId): StateAuthorityAdapter {
  const userAgent = process.env.AUTHORITY_USER_AGENT || "GE-Tech-Authority-Index/0.1 (internal archival)";
  if (sourceId === "us-wa-rcw") return new WashingtonRcwAdapter(globalThis.fetch, userAgent);
  return new NewYorkOpenLegislationAdapter(process.env.NYS_OPENLEG_API_KEY || "", globalThis.fetch, userAgent);
}

function parsePayload(value: unknown): AuthorityJobPayload {
  if (!value || typeof value !== "object") throw new Error("Authority job payload must be an object.");
  const payload = value as Partial<AuthorityJobPayload>;
  if (payload.sourceId !== "us-wa-rcw" && payload.sourceId !== "us-ny-openleg-laws") throw new Error("Unsupported authority sourceId.");
  if (!Array.isArray(payload.identifiers) || !payload.identifiers.every((item) => typeof item === "string")) throw new Error("Authority identifiers must be a string array.");
  if (payload.storage && payload.storage !== "local" && payload.storage !== "r2") throw new Error("Authority storage must be local or r2.");
  if (payload.runKind && !["fixture", "backfill", "incremental"].includes(payload.runKind)) throw new Error("Invalid authority runKind.");
  return payload as AuthorityJobPayload;
}

export async function executeAuthorityJob(job: { id: string; payload: unknown; attempts?: number; max_attempts?: number }): Promise<unknown> {
  const payload = parsePayload(job.payload);
  const runKind = payload.runKind ?? "fixture";
  if (runKind === "backfill" && process.env.AUTHORITY_BACKFILL_ENABLED !== "true") throw new Error("Nationwide or source backfill is disabled. Set AUTHORITY_BACKFILL_ENABLED=true only for an approved bounded run.");
  const adapter = adapterFor(payload.sourceId);
  const artifacts = adapter.enumerate(payload.identifiers);
  const storage = storageFor(payload.storage);

  const runResult = await database().query<{ id: string; checkpoint: { nextIndex?: number } }>(
    `insert into authority_crawl_runs (source_id, job_id, run_kind, artifacts_planned)
     values ($1, $2, $3, $4)
     on conflict (job_id) do update set updated_at=now()
     returning id, checkpoint`,
    [payload.sourceId, job.id, runKind, artifacts.length],
  );
  const run = runResult.rows[0];
  if (!run) throw new Error("Authority crawl run could not be created.");
  const startIndex = Math.max(0, Number(run.checkpoint?.nextIndex ?? 0));

  for (let index = startIndex; index < artifacts.length; index += 1) {
    const artifact = artifacts[index]!;
    try {
      const previous = await database().query<{ etag: string | null; last_modified: string | null }>(
        `select etag, last_modified from authority_raw_objects where source_id=$1 and stable_id=$2 order by retrieved_at desc limit 1`,
        [payload.sourceId, artifact.stableId],
      );
      const last = previous.rows[0];
      const result = await adapter.download(artifact, { etag: last?.etag ?? undefined, lastModified: last?.last_modified ?? undefined });
      if (result.status === "unchanged") {
        await database().query(
          `update authority_crawl_runs set checkpoint=$2::jsonb, artifacts_unchanged=artifacts_unchanged+1, updated_at=now() where id=$1`,
          [run.id, JSON.stringify({ nextIndex: index + 1 })],
        );
      } else {
        const objectKey = await storage.put(result);
        const client = await database().connect();
        try {
          await client.query("BEGIN");
          const inserted = await client.query(
            `insert into authority_raw_objects (
               source_id, stable_id, revision_id, source_url, object_key, sha256, byte_length,
               content_type, etag, last_modified, source_version, as_of_date, retrieved_at, crawl_run_id
             ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
             on conflict (source_id, stable_id, sha256) do nothing returning id`,
            [payload.sourceId, artifact.stableId, result.revisionId, artifact.sourceUrl, objectKey, result.sha256,
             result.bytes.byteLength, result.contentType, result.etag ?? null, result.lastModified ?? null,
             result.sourceVersion ?? null, artifact.asOfDate ?? null, result.retrievedAt, run.id],
          );
          const counter = inserted.rowCount === 1 ? "artifacts_downloaded" : "artifacts_unchanged";
          await client.query(
            `update authority_crawl_runs set checkpoint=$2::jsonb, ${counter}=${counter}+1, updated_at=now() where id=$1`,
            [run.id, JSON.stringify({ nextIndex: index + 1 })],
          );
          await client.query("COMMIT");
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown authority download failure";
      await database().query(
        `insert into authority_crawl_failures (crawl_run_id, stable_id, source_url, error_code, message, retryable, attempt)
         values ($1,$2,$3,$4,$5,true,$6)`,
        [run.id, artifact.stableId, artifact.sourceUrl, "download_failed", message.slice(0, 2000), job.attempts ?? 1],
      );
      const finalAttempt = Number(job.attempts ?? 0) + 1 >= Number(job.max_attempts ?? 3);
      if (finalAttempt) {
        await database().query(
          `update authority_crawl_runs set status=case when artifacts_downloaded+artifacts_unchanged>0 then 'partial' else 'failed' end,
             artifacts_failed=artifacts_failed+1, finished_at=now(), updated_at=now() where id=$1`,
          [run.id],
        );
      }
      // Do not advance the checkpoint. The queue retries this exact artifact;
      // already committed predecessors remain idempotently complete.
      throw new Error(`${payload.sourceId} ingestion stopped at ${artifact.stableId}: ${message}`);
    }
  }

  const final = await database().query<{ artifacts_downloaded: number; artifacts_unchanged: number; artifacts_failed: number }>(
    `update authority_crawl_runs set status=case when artifacts_failed>0 then 'partial' else 'completed' end,
       finished_at=now(), updated_at=now() where id=$1
     returning artifacts_downloaded, artifacts_unchanged, artifacts_failed`,
    [run.id],
  );
  return { ok: true, runId: run.id, sourceId: payload.sourceId, ...final.rows[0] };
}
