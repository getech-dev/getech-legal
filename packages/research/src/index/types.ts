import type { Jurisdiction, LegalSource, ProviderId, SourceType } from "../types";
import type { LegalSystem } from "../legal-system";

export type StoragePermission = "metadata-only" | "full-text" | "full-text-and-derived";
export type ReusePermission = "same-run" | "same-customer" | "cross-matter";

export type AuthorityIdentity = {
  canonicalKey: string;
  provider: ProviderId;
  providerRecordId: string;
  jurisdiction: Jurisdiction;
  legalSystems: LegalSystem[];
  type: SourceType;
  canonicalCitation?: string;
};

export type AuthorityVersionInput = {
  identity: AuthorityIdentity;
  source: LegalSource;
  contentHash: string;
  metadataHash: string;
  asOfDate?: string;
  validFrom?: string;
  validTo?: string;
  storagePermission: StoragePermission;
  reusePermission: ReusePermission;
};

export type IndexedAuthority = {
  authorityId: string;
  versionId: string;
  canonicalKey: string;
  contentHash: string;
  source: LegalSource;
  lastCheckedAt: string;
};

export type AuthorityAlias = {
  family: string;
  normalizedValue: string;
  displayValue: string;
};

export type RunAuthorityInput = {
  runId: string;
  versionId: string;
  issueIds: string[];
  chunkIds: string[];
  retrievalSource: "cache" | "revalidated-cache" | "live";
  selectionScore?: number;
  authorityWeight?: number;
};
