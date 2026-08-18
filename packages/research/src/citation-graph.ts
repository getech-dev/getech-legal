import type { LegalSource } from "./types";
import {
  fetchOpinionText,
  resolveCitedAuthorities,
  searchCitingOpinions,
} from "./providers/courtlistener";

export type CitationGraphEdge = {
  fromSourceId: string;
  toSourceId: string;
  relation: "cites" | "cited-by";
};

export type CitationGraphStopReason =
  | "complete"
  | "no-eligible-seeds"
  | "call-budget"
  | "provider-failed"
  | "aborted";

export type CitationGraphReceipt = {
  version: "citation-graph-v1";
  seeds: string[];
  nodes: string[];
  edges: CitationGraphEdge[];
  calls: number;
  cacheHits: number;
  deduplicated: number;
  fullTextResolved: number;
  stopReason: CitationGraphStopReason;
  detail?: string;
};

export type CitationGraphResult = {
  sources: LegalSource[];
  receipt: CitationGraphReceipt;
};

export type CitationGraphOptions = {
  maxSeeds?: number;
  maxCitedPerSeed?: number;
  maxCitingPerSeed?: number;
  maxFullText?: number;
  maxCalls?: number;
};

type CitationGraphAdapters = {
  cited: typeof resolveCitedAuthorities;
  citing: typeof searchCitingOpinions;
  fullText: typeof fetchOpinionText;
};

const DEFAULTS: Required<CitationGraphOptions> = {
  maxSeeds: 3,
  maxCitedPerSeed: 4,
  maxCitingPerSeed: 4,
  maxFullText: 4,
  maxCalls: 10,
};

const textCache = new Map<string, string>();

/** Test/operator reset. No provider quota or durable cooldown is reset here. */
export function resetCitationGraphTextCache(): void {
  textCache.clear();
}

function fullTextKey(source: LegalSource): string | undefined {
  return source.providerDocumentId && /^\d+$/.test(source.providerDocumentId)
    ? `opinion:${source.providerDocumentId}`
    : source.providerClusterId && /^\d+$/.test(source.providerClusterId)
      ? `cluster:${source.providerClusterId}`
      : undefined;
}

function eligible(source: LegalSource): boolean {
  return source.provider === "courtlistener" &&
    source.type === "case" &&
    Boolean(source.providerDocumentId && /^\d+$/.test(source.providerDocumentId)) &&
    source.excerpt.trim().length > 700;
}

/**
 * One bounded graph layer. Every adapter uses CourtListener's sole guarded
 * egress; this orchestrator adds no raw fetch and has no limiter bypass.
 */
export async function expandCitationGraph(
  input: readonly LegalSource[],
  options: CitationGraphOptions = {},
  signal?: AbortSignal,
  adapters: CitationGraphAdapters = {
    cited: resolveCitedAuthorities,
    citing: searchCitingOpinions,
    fullText: fetchOpinionText,
  },
): Promise<CitationGraphResult> {
  const limits = { ...DEFAULTS, ...options };
  const seeds = input.filter(eligible).slice(0, limits.maxSeeds);
  const receipt: CitationGraphReceipt = {
    version: "citation-graph-v1",
    seeds: seeds.map((source) => source.id),
    nodes: [],
    edges: [],
    calls: 0,
    cacheHits: 0,
    deduplicated: 0,
    fullTextResolved: 0,
    stopReason: seeds.length === 0 ? "no-eligible-seeds" : "complete",
  };
  if (seeds.length === 0) return { sources: [], receipt };

  const candidates: LegalSource[] = [];
  const seen = new Set(input.map((source) => source.id));
  const add = (seed: LegalSource, source: LegalSource, relation: CitationGraphEdge["relation"]): void => {
    if (source.id === seed.id || seen.has(source.id)) {
      receipt.deduplicated += 1;
      return;
    }
    seen.add(source.id);
    candidates.push({ ...source, retrievalMode: "citation-graph" });
    receipt.edges.push(relation === "cites"
      ? { fromSourceId: seed.id, toSourceId: source.id, relation }
      : { fromSourceId: source.id, toSourceId: seed.id, relation });
  };

  try {
    for (const seed of seeds) {
      if (signal?.aborted) {
        receipt.stopReason = "aborted";
        break;
      }
      if (receipt.calls + 2 > limits.maxCalls) {
        receipt.stopReason = "call-budget";
        break;
      }
      const [cited, citing] = await Promise.all([
        adapters.cited(seed.excerpt, limits.maxCitedPerSeed, signal),
        adapters.citing(seed.providerDocumentId!, limits.maxCitingPerSeed, signal),
      ]);
      receipt.calls += 2;
      for (const source of cited) add(seed, source, "cites");
      for (const source of citing) add(seed, source, "cited-by");
    }

    for (const source of candidates) {
      if (receipt.fullTextResolved >= limits.maxFullText) break;
      const key = fullTextKey(source);
      if (!key) continue;
      let text = textCache.get(key);
      if (text !== undefined) {
        receipt.cacheHits += 1;
      } else {
        if (receipt.calls >= limits.maxCalls) {
          receipt.stopReason = "call-budget";
          break;
        }
        text = await adapters.fullText(source.id, signal, source.providerDocumentId);
        receipt.calls += 1;
        textCache.set(key, text);
      }
      if (text.trim().length <= 700) continue;
      source.excerpt = text;
      source.textCompleteness = "full";
      receipt.fullTextResolved += 1;
    }
  } catch (error) {
    receipt.stopReason = signal?.aborted ? "aborted" : "provider-failed";
    receipt.detail = error instanceof Error ? error.message.slice(0, 140) : "citation graph provider failure";
  }

  receipt.nodes = candidates.map((source) => source.id);
  return { sources: candidates, receipt };
}
