import type { IssueCoverage, LegalSource } from "../types";
import { withAuthorityIndexTransaction } from "./db";
import { authorityHashes, authorityIdentity, sha256 } from "./identity";
import { authorityStoragePolicy } from "./policy";
import { AuthorityIndexStore } from "./store";

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Persist the exact closed authority universe selected by one retrieval run. */
export async function recordResearchReceipt(input: {
  question: string;
  plan: unknown;
  asOfDate?: string;
  sources: readonly LegalSource[];
  issueCoverage: readonly IssueCoverage[];
  retrievalSource?: "cache" | "revalidated-cache" | "live";
  selectedSourceIds?: readonly string[];
}): Promise<{ id: string; limitations: string[] }> {
  return withAuthorityIndexTransaction(async (sql) => {
    const store = new AuthorityIndexStore(sql);
    const runId = await store.createRun({
      questionHash: sha256(input.question.trim()),
      planHash: sha256(stableJson(input.plan)),
      asOfDate: input.asOfDate,
    });
    const issueIdsBySource = new Map<string, string[]>();
    for (const issue of input.issueCoverage) {
      for (const sourceId of issue.sourceIds) {
        const current = issueIdsBySource.get(sourceId) ?? [];
        if (!current.includes(issue.issueId)) current.push(issue.issueId);
        issueIdsBySource.set(sourceId, current);
      }
    }
    const selectedRank = new Map(input.selectedSourceIds?.map((id, index) => [id, index + 1]));
    const metadataOnly: string[] = [];

    for (const source of input.sources) {
      const hashes = authorityHashes(source);
      const policy = authorityStoragePolicy(source.provider);
      if (policy.storagePermission === "metadata-only") metadataOnly.push(source.id);
      const version = await store.putVersion({
        identity: authorityIdentity(source),
        source,
        ...hashes,
        asOfDate: input.asOfDate,
        ...policy,
      });
      const rank = selectedRank.get(source.id);
      await store.attachToRun({
        runId,
        versionId: version.versionId,
        issueIds: issueIdsBySource.get(source.id) ?? [],
        chunkIds: [],
        retrievalSource: input.retrievalSource ?? "live",
        selectionScore: rank ? 1 / rank : undefined,
      });
    }
    return {
      id: runId,
      limitations: metadataOnly.length
        ? [`${metadataOnly.length} authority text${metadataOnly.length === 1 ? " is" : "s are"} hash-verifiable but not retained under provider storage policy.`]
        : [],
    };
  });
}
