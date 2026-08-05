import { createHash } from "node:crypto";

export const MAX_AUTHORITY_ARTIFACTS_PER_JOB = 25;
export type AuthoritySourceId = "us-wa-rcw" | "us-ny-openleg-laws";

export type AuthorityArtifact = {
  sourceId: AuthoritySourceId;
  stableId: string;
  sourceUrl: string;
  mediaType: string;
  asOfDate?: string;
};

export type ConditionalRequest = { etag?: string; lastModified?: string };
export type DownloadedAuthorityArtifact = {
  artifact: AuthorityArtifact;
  status: "downloaded";
  bytes: Uint8Array;
  sha256: string;
  revisionId: string;
  retrievedAt: string;
  contentType: string;
  etag?: string;
  lastModified?: string;
  sourceVersion?: string;
};
export type UnchangedAuthorityArtifact = {
  artifact: AuthorityArtifact;
  status: "unchanged";
  retrievedAt: string;
  etag?: string;
  lastModified?: string;
};
export type AuthorityDownload = DownloadedAuthorityArtifact | UnchangedAuthorityArtifact;

export interface StateAuthorityAdapter {
  readonly sourceId: AuthoritySourceId;
  enumerate(identifiers: string[]): AuthorityArtifact[];
  download(artifact: AuthorityArtifact, previous?: ConditionalRequest): Promise<AuthorityDownload>;
}

type Fetch = typeof globalThis.fetch;

function boundedUnique(values: string[], pattern: RegExp, label: string): string[] {
  const normalized = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  if (normalized.length === 0) throw new Error(`${label} requires at least one identifier.`);
  if (normalized.length > MAX_AUTHORITY_ARTIFACTS_PER_JOB) throw new Error(`${label} is limited to ${MAX_AUTHORITY_ARTIFACTS_PER_JOB} artifacts per job.`);
  for (const value of normalized) if (!pattern.test(value)) throw new Error(`Invalid ${label} identifier: ${value}`);
  return normalized;
}

async function fetchArtifact(fetcher: Fetch, artifact: AuthorityArtifact, requestUrl: string, userAgent: string, previous?: ConditionalRequest): Promise<AuthorityDownload> {
  const headers = new Headers({ Accept: artifact.mediaType, "User-Agent": userAgent });
  if (previous?.etag) headers.set("If-None-Match", previous.etag);
  if (previous?.lastModified) headers.set("If-Modified-Since", previous.lastModified);
  let response: Response;
  try {
    response = await fetcher(requestUrl, { headers, redirect: "error", signal: AbortSignal.timeout(30_000) });
  } catch {
    // Never propagate the request URL: New York requires its API key in the
    // query string and undici network errors may echo the complete URL.
    throw new Error(`${artifact.sourceId} request failed for ${artifact.stableId}`);
  }
  const retrievedAt = new Date().toISOString();
  const etag = response.headers.get("etag") ?? undefined;
  const lastModified = response.headers.get("last-modified") ?? undefined;
  if (response.status === 304) return { artifact, status: "unchanged", retrievedAt, etag, lastModified };
  if (!response.ok) throw new Error(`${artifact.sourceId} returned HTTP ${response.status} for ${artifact.stableId}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error(`${artifact.sourceId} returned an empty artifact for ${artifact.stableId}`);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const sourceVersion = response.headers.get("x-source-version") ?? undefined;
  const revisionId = createHash("sha256").update(`${artifact.sourceId}\0${artifact.stableId}\0${sourceVersion ?? ""}\0${sha256}`).digest("hex");
  return { artifact, status: "downloaded", bytes, sha256, revisionId, retrievedAt, contentType: response.headers.get("content-type") ?? artifact.mediaType, etag, lastModified, sourceVersion };
}

export class WashingtonRcwAdapter implements StateAuthorityAdapter {
  readonly sourceId = "us-wa-rcw" as const;
  constructor(private readonly fetcher: Fetch = globalThis.fetch, private readonly userAgent = "GE-Tech-Authority-Index/0.1 (internal archival)") {}

  enumerate(identifiers: string[]): AuthorityArtifact[] {
    return boundedUnique(identifiers, /^\d+[A-Za-z]?(?:\.\d+){1,2}$/, "RCW citation").map((cite) => ({
      sourceId: this.sourceId,
      stableId: `rcw/${cite.toUpperCase()}`,
      sourceUrl: `https://app.leg.wa.gov/RCW/default.aspx?cite=${encodeURIComponent(cite)}`,
      mediaType: "text/html",
    }));
  }

  download(artifact: AuthorityArtifact, previous?: ConditionalRequest): Promise<AuthorityDownload> {
    return fetchArtifact(this.fetcher, artifact, artifact.sourceUrl, this.userAgent, previous);
  }
}

export class NewYorkOpenLegislationAdapter implements StateAuthorityAdapter {
  readonly sourceId = "us-ny-openleg-laws" as const;
  constructor(private readonly apiKey: string, private readonly fetcher: Fetch = globalThis.fetch, private readonly userAgent = "GE-Tech-Authority-Index/0.1 (internal archival)") {
    if (!apiKey.trim()) throw new Error("NYS_OPENLEG_API_KEY is required for New York law downloads.");
  }

  enumerate(identifiers: string[]): AuthorityArtifact[] {
    return boundedUnique(identifiers, /^[A-Z]{2,5}$/, "New York law ID").map((lawId) => ({
      sourceId: this.sourceId,
      stableId: `law/${lawId}`,
      sourceUrl: `https://legislation.nysenate.gov/api/3/laws/${lawId}?full=true`,
      mediaType: "application/json",
    }));
  }

  download(artifact: AuthorityArtifact, previous?: ConditionalRequest): Promise<AuthorityDownload> {
    const url = new URL(artifact.sourceUrl);
    url.searchParams.set("key", this.apiKey);
    return fetchArtifact(this.fetcher, artifact, url.toString(), this.userAgent, previous);
  }
}

export function authorityObjectKey(download: DownloadedAuthorityArtifact, prefix = "getech-legal"): string {
  const cleanPrefix = prefix.replace(/^\/+|\/+$/g, "");
  const stable = download.artifact.stableId.replace(/[^A-Za-z0-9._/-]+/g, "-").replace(/^\/+|\/+$/g, "");
  if (!cleanPrefix || !stable || stable.includes("..")) throw new Error("Unsafe authority object key input.");
  const extension = download.contentType.includes("json") ? "json" : download.contentType.includes("pdf") ? "pdf" : "html";
  return `${cleanPrefix}/authority-index/us-state/${download.artifact.sourceId}/${stable}/${download.revisionId}.${extension}`;
}
