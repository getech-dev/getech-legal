// CanLII — authenticated Canadian case metadata and citator service.
// The API does not offer full-text search. A2AJ supplies searchable judgment
// text; CanLII confirms identity and adds canonical metadata.

import type { LegalSource } from "../types";

const BASE = "https://api.canlii.org/v1";
const TIMEOUT_MS = 10_000;

function key(): string | undefined {
  return process.env.CANLII_API_KEY;
}

type CanliiCase = {
  databaseId?: string;
  caseId?: { en?: string } | string;
  title?: string;
  citation?: string;
  url?: string;
  decisionDate?: string;
};

type CanliiError = { error?: string; message?: string; contentLength?: number };

export type CanliiCitationTarget = { databaseId: string; caseId: string };

export type CanliiCitationCheck = {
  status: "confirmed" | "not_found" | "unverified";
  target?: CanliiCitationTarget;
  case?: Pick<CanliiCase, "title" | "citation" | "url" | "decisionDate">;
};

/** Explicit mappings prevent an unsupported court from becoming a false 404. */
const DATABASE_BY_COURT_CODE: Record<string, string> = {
  BCCA: "bcca",
  BCSC: "bcsc",
  CART: "cart-crac",
  CHRT: "chrt",
  CIRB: "cirb",
  CITT: "citt-tcce",
  CMAC: "cmac-cacm",
  "COMP TRIB": "cact",
  CT: "cact",
  FC: "fct",
  FCA: "fca",
  FPSLREB: "pslreb",
  NSCA: "nsca",
  NSFC: "nsfc",
  NSPC: "nspc",
  NSSC: "nssc",
  NSSM: "nssm",
  OHSTC: "ohstc",
  OIC: "oic",
  ONCA: "onca",
  PSDPT: "capsdpt",
  SCC: "csc-scc",
  SCT: "sct-trp",
  SST: "sst-tss",
  TATC: "tatc",
  TCC: "cci-tcc",
  YKCA: "ykca",
};

function caseIdOf(c: CanliiCase): string {
  if (typeof c.caseId === "string") return c.caseId;
  return c.caseId?.en ?? "";
}

/** Convert a neutral citation into an exact CanLII lookup target, or decline. */
export function canliiTargetForCitation(
  citation: string,
  collection?: string,
): CanliiCitationTarget | null {
  const clean = citation.replace(/\s*\(CanLII\)\s*/gi, " ").trim();
  const matches = [
    ...clean.matchAll(
      /\b((?:19|20)\d{2})\s+([A-Z][A-Z0-9]*(?:\s+[A-Z][A-Z0-9]*)?)\s+([A-Z0-9][A-Z0-9-]*)\b/gi,
    ),
  ];
  if (matches.length === 0) return null;

  const preferred = (collection ?? "").trim().toUpperCase();
  const match =
    matches.find((candidate) => {
      const code = candidate[2].replace(/\s+/g, " ").toUpperCase();
      return (
        preferred !== "" &&
        (code === preferred ||
          DATABASE_BY_COURT_CODE[code] === DATABASE_BY_COURT_CODE[preferred])
      );
    }) ??
    matches.find(
      (candidate) =>
        DATABASE_BY_COURT_CODE[candidate[2].replace(/\s+/g, " ").toUpperCase()],
    );
  if (!match) return null;

  const code = match[2].replace(/\s+/g, " ").toUpperCase();
  const databaseId = DATABASE_BY_COURT_CODE[preferred] ?? DATABASE_BY_COURT_CODE[code];
  if (!databaseId) return null;
  return {
    databaseId,
    caseId: match[0].toLowerCase().replace(/[^a-z0-9]+/g, ""),
  };
}

/** Check response bodies before status because CanLII can report errors in JSON. */
async function readJson<T>(res: Response, what: string): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & CanliiError) | null;
  if (body && typeof body === "object" && typeof body.error === "string") {
    if (body.error === "TOO_LONG") {
      const size =
        typeof body.contentLength === "number" ? `${body.contentLength} bytes` : "payload";
      throw new Error(
        `CanLII ${what}: ${size} exceeds the 10MB API ceiling — lower resultCount or use Range requests`,
      );
    }
    throw new Error(`CanLII ${what}: ${body.error}`);
  }
  if (!res.ok) throw new Error(`CanLII ${what} HTTP ${res.status}`);
  if (body === null) throw new Error(`CanLII ${what}: response was not JSON`);
  return body as T;
}

function apiUrl(path: string): string {
  const k = key();
  if (!k) throw new Error("not_connected");
  const separator = path.includes("?") ? "&" : "?";
  return `${BASE}/${path}${separator}api_key=${encodeURIComponent(k)}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// CanLII's issued plan permits one in-flight request and two request starts per
// second. The queue is process-wide, so concurrent research runs in this server
// instance cannot violate either limit.
let requestQueue: Promise<void> = Promise.resolve();
let lastRequestStartedAt = 0;

function scheduledFetch(path: string): Promise<Response> {
  const run = requestQueue.then(async () => {
    const wait = Math.max(0, 500 - (Date.now() - lastRequestStartedAt));
    if (wait > 0) await delay(wait);
    lastRequestStartedAt = Date.now();
    return fetch(apiUrl(path), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  });
  requestQueue = run.then(() => undefined, () => undefined);
  return run;
}

/** Retry transport/5xx once. A 429 returns immediately to avoid rate amplification. */
async function request(path: string): Promise<Response | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await scheduledFetch(path);
      let transientBody = false;
      if (response.ok) {
        const preview = (await response.clone().json().catch(() => null)) as CanliiError | null;
        transientBody = Boolean(
          preview?.error && /rate|limit|tempor|unavailable|timeout/i.test(preview.error),
        );
      }
      const transientStatus = response.status >= 500;
      if (!transientStatus && !transientBody) return response;
      if (attempt === 1) return response;
      const retryAfter = Number(response.headers.get("retry-after"));
      await delay(Number.isFinite(retryAfter) ? Math.min(retryAfter * 1000, 2_000) : 300 * (attempt + 1));
    } catch {
      if (attempt === 1) return null;
      await delay(300 * (attempt + 1));
    }
  }
  return null;
}

/**
 * Confirm and canonicalise an A2AJ citation against CanLII metadata.
 * Only an explicit 404 for a deterministic target means not found. Network,
 * permission, shape, and mapping uncertainty all remain unverified.
 */
export async function checkCanliiCitation(
  citation: string,
  collection?: string,
): Promise<CanliiCitationCheck> {
  if (!key()) return { status: "unverified" };
  const target = canliiTargetForCitation(citation, collection);
  if (!target) return { status: "unverified" };

  const response = await request(`caseBrowse/en/${target.databaseId}/${target.caseId}/`);
  if (!response) return { status: "unverified", target };
  if (response.status === 404) return { status: "not_found", target };

  let detail: CanliiCase;
  try {
    detail = await readJson<CanliiCase>(response, "caseBrowse");
  } catch {
    return { status: "unverified", target };
  }
  const returnedCaseId = typeof detail.caseId === "string" ? detail.caseId : "";
  const returnedDatabase = (detail.databaseId ?? "").toLowerCase();
  if (
    returnedCaseId.toLowerCase() !== target.caseId ||
    returnedDatabase !== target.databaseId
  ) {
    return { status: "unverified", target };
  }

  return {
    status: "confirmed",
    target,
    case: {
      title: detail.title,
      citation: detail.citation,
      url: detail.url,
      decisionDate: detail.decisionDate,
    },
  };
}

/** Connectivity diagnostic only. It is not query-aware evidence retrieval. */
export async function searchCaCaseLaw(_query: string, limit = 6): Promise<LegalSource[]> {
  if (!key()) throw new Error("not_connected");
  const response = await fetch(
    apiUrl(`caseBrowse/en/csc-scc/?offset=0&resultCount=${Math.min(Math.max(limit, 1), 50)}`),
    { signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  const data = await readJson<{ cases?: CanliiCase[] }>(response, "caseBrowse");
  return (data.cases ?? []).slice(0, limit).map((item, index) => {
    const id = caseIdOf(item) || `x${index}`;
    return {
      id: `can-${id}`,
      provider: "canlii" as const,
      jurisdiction: "ca" as const,
      type: "case" as const,
      title: item.title || "Untitled decision",
      citation: item.citation,
      court: "Supreme Court of Canada",
      url: item.url || `https://www.canlii.org/en/ca/scc/doc/${id}/`,
      excerpt: "",
    };
  });
}

export async function resolveNeutralCitation(citation: string): Promise<boolean | null> {
  const result = await checkCanliiCitation(citation);
  if (result.status === "confirmed") return true;
  if (result.status === "not_found") return false;
  return null;
}

export function canliiConnected(): { connected: boolean; detail: string } {
  return key()
    ? { connected: true, detail: "Authenticated — metadata lookup + citator (no full-text search)" }
    : { connected: false, detail: "Awaiting CANLII_API_KEY (developer application)" };
}
