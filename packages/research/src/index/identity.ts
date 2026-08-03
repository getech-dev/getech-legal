import { createHash } from "node:crypto";
import { systemOf } from "../legal-system";
import type { LegalSource } from "../types";
import type { AuthorityAlias, AuthorityIdentity } from "./types";

function normalized(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[§¶]/g, " section ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
}

function providerRecordId(source: LegalSource): string {
  const id = source.id.trim();
  if (!id) throw new Error("Authority source id is required.");
  return id;
}

/**
 * Provider-native stable IDs are the identity floor. Citation aliases improve
 * resolution but never merge records on their own: two cases can share party
 * names, and legislation can reuse headings across versions.
 */
export function authorityIdentity(source: LegalSource): AuthorityIdentity {
  const recordId = providerRecordId(source);
  return {
    canonicalKey: `${source.jurisdiction}:${source.provider}:${normalized(recordId)}`,
    provider: source.provider,
    providerRecordId: recordId,
    jurisdiction: source.jurisdiction,
    legalSystems: systemOf(source).systems,
    type: source.type,
    canonicalCitation: source.citation?.trim() || undefined,
  };
}

export function aliasesForAuthority(source: LegalSource): AuthorityAlias[] {
  const aliases: AuthorityAlias[] = [];
  const add = (family: string, value: string | undefined): void => {
    const displayValue = value?.trim();
    if (!displayValue) return;
    const normalizedValue = normalized(displayValue);
    if (!normalizedValue || aliases.some((alias) => alias.family === family && alias.normalizedValue === normalizedValue)) return;
    aliases.push({ family, normalizedValue, displayValue });
  };
  add("provider-id", `${source.provider}:${source.id}`);
  add("citation", source.citation);
  add("official-url", source.url);
  return aliases;
}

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

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function authorityHashes(source: LegalSource): { contentHash: string; metadataHash: string } {
  return {
    contentHash: sha256(source.excerpt.trim()),
    metadataHash: sha256(stableJson({
      provider: source.provider,
      jurisdiction: source.jurisdiction,
      type: source.type,
      title: source.title,
      citation: source.citation,
      court: source.court,
      date: source.date,
      url: source.url,
      extent: source.extent,
      citedBy: source.citedBy,
      precedentialStatus: source.precedentialStatus,
    })),
  };
}
