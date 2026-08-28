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

/**
 * An authority this run found and could not afford to read.
 *
 * Every field here comes from what the PROVIDER returned for a real record —
 * its own document id, case name and citation. Nothing is inferred from the
 * text of another opinion, because a citation seen inside a decision has not
 * been confirmed to exist as cited, and a legal memo is the last place to
 * print one that has not.
 *
 * These are leads. They are deliberately kept out of `sources` so they cannot
 * reach the evidence set, the footnotes or verification; the only thing they
 * are allowed to do is be disclosed.
 */
export type DeferredAuthority = {
  sourceId: string;
  citation?: string;
  title?: string;
  court?: string;
  /** The retrieved authority whose citations led here. */
  viaSourceId: string;
  relation: CitationGraphEdge["relation"];
  /** Which ceiling stopped it: the per-run call budget or the full-text cap. */
  reason: "call-budget" | "full-text-budget";
};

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
  /** Identified, never read. Named in the memo as leads, never as authority. */
  deferred: DeferredAuthority[];
  /**
   * Eligible seeds the run never expanded because maxSeeds was reached.
   *
   * `slice(0, maxSeeds)` used to drop these with no record at all, so a run
   * that examined two of nine reviewed anchors looked identical to one that
   * examined everything there was.
   */
  seedsNotExpanded: number;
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
  const eligibleSeeds = input.filter(eligible);
  const seeds = eligibleSeeds.slice(0, limits.maxSeeds);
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
    deferred: [],
    seedsNotExpanded: Math.max(0, eligibleSeeds.length - seeds.length),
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

    // A ceiling reached here used to `break`, leaving every remaining candidate
    // textless and anonymous: it stayed in `sources`, failed isSubstantive
    // downstream, and disappeared. The run had found a real authority, paid a
    // call to identify it, and then said nothing about it. Each one is now
    // recorded with the ceiling that stopped it, so the memo can say what it
    // would have read with more budget.
    const defer = (source: LegalSource, reason: DeferredAuthority["reason"]): void => {
      const edge = receipt.edges.find((candidate) =>
        candidate.toSourceId === source.id || candidate.fromSourceId === source.id);
      receipt.deferred.push({
        sourceId: source.id,
        citation: source.citation,
        title: source.title,
        court: source.court,
        viaSourceId: edge
          ? (edge.relation === "cites" ? edge.fromSourceId : edge.toSourceId)
          : "",
        relation: edge?.relation ?? "cites",
        reason,
      });
    };

    for (const [index, source] of candidates.entries()) {
      if (receipt.fullTextResolved >= limits.maxFullText) {
        for (const rest of candidates.slice(index)) defer(rest, "full-text-budget");
        break;
      }
      const key = fullTextKey(source);
      if (!key) continue;
      let text = textCache.get(key);
      if (text !== undefined) {
        receipt.cacheHits += 1;
      } else {
        if (receipt.calls >= limits.maxCalls) {
          receipt.stopReason = "call-budget";
          for (const rest of candidates.slice(index)) defer(rest, "call-budget");
          break;
        }
        text = await adapters.fullText(source.id, signal, source.providerDocumentId);
        receipt.calls += 1;
        textCache.set(key, text);
      }
      // Read and found too thin to quote. Not deferred: nothing more would be
      // learned by reading it again with a larger budget.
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
