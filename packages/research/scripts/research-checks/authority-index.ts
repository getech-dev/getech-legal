import { authorityHashes, authorityIdentity, aliasesForAuthority } from "../../src/index/identity";
import { usCase, usStatute } from "./fixtures";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const caseIdentity = authorityIdentity(usCase);
assert(caseIdentity.canonicalKey === "us:courtlistener:cl-crown-books", "case identity is not stable");
assert(caseIdentity.legalSystems.includes("us-fed"), "federal case lost its legal system");

const aliases = aliasesForAuthority(usStatute);
assert(aliases.some((alias) => alias.family === "citation" && alias.normalizedValue.includes("11-u-s-c-section-365")), "US Code alias was not normalized");

const first = authorityHashes(usCase);
const metadataOnly = authorityHashes({ ...usCase, citedBy: 99 });
assert(first.contentHash === metadataOnly.contentHash, "metadata changed the content version hash");
assert(first.metadataHash !== metadataOnly.metadataHash, "metadata change was not versioned");

const textChanged = authorityHashes({ ...usCase, excerpt: `${usCase.excerpt} changed` });
assert(first.contentHash !== textChanged.contentHash, "text change did not create a new content hash");

console.log("authority index identity checks passed");
