import type { ProviderId } from "../types";
import type { ReusePermission, StoragePermission } from "./types";

type StoragePolicy = {
  storagePermission: StoragePermission;
  reusePermission: ReusePermission;
};

const OPEN_PRIMARY = new Set<ProviderId>([
  "govinfo",
  "ecfr",
  "federalregister",
  "legislation",
  "findcaselaw",
  "openuslaw",
  "eurlex",
  "scotcourts",
  "judiciaryni",
]);

/**
 * Persistence is intentionally stricter than retrieval. A provider being safe
 * to call does not automatically grant permission to warehouse its text across
 * matters. Unknown and contract-limited providers therefore retain metadata
 * only until their licence entry is upgraded explicitly.
 */
export function authorityStoragePolicy(provider: ProviderId): StoragePolicy {
  return OPEN_PRIMARY.has(provider)
    ? { storagePermission: "full-text-and-derived", reusePermission: "cross-matter" }
    : { storagePermission: "metadata-only", reusePermission: "same-run" };
}
