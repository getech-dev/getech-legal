// Renders a saved readiness packet as the blinded judge view: everything the
// rubric is scored against, and nothing else. Scenario authorNotes never enter
// a packet, so they cannot leak here; prior scores are deliberately not read.
//
//   npx tsx scripts/research-checks/packet-digest.ts <set> <scenario-id> [--full]
//
// Default trims each excerpt to a readable window. --full prints whole
// passages, which is what an entailment spot-check needs.

import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const [set, scenarioId, ...flags] = process.argv.slice(2);
if (!set || !scenarioId) {
  console.error("usage: packet-digest.ts <development|heldout> <scenario-id> [--full]");
  process.exit(2);
}
const full = flags.includes("--full");
const root = process.env.READINESS_ARTIFACT_DIR || path.join(os.tmpdir(), "getech-readiness-artifacts");
const file = path.join(root, set, `${scenarioId}.json`);
if (!existsSync(file)) {
  console.error(`no packet at ${file}`);
  process.exit(2);
}
const packet = JSON.parse(readFileSync(file, "utf8"));
const clip = (text: string, n: number): string =>
  full || text.length <= n ? text : `${text.slice(0, n)}… [${text.length} chars total]`;

const line = (label: string, value: unknown): void => console.log(`${label}: ${value}`);

console.log("=".repeat(78));
console.log(`PACKET ${packet.scenario.id} · ${packet.set}@${packet.setVersion} · rubric ${packet.rubricVersion}`);
console.log(`hash ${packet.packetHash}`);
console.log(`commit ${packet.fingerprint.commit}${packet.fingerprint.dirtyWorktree ? " (dirty)" : ""} · research ${packet.fingerprint.researchModel} · verify ${packet.fingerprint.verificationModel}`);
console.log("=".repeat(78));

console.log("\n## MATTER");
line("forum", packet.scenario.forum);
line("governing systems", packet.scenario.governingSystems.join(", "));
line("posture", packet.scenario.posture ?? "-");
line("cells", packet.scenario.cells.join(", "));
if (packet.scenario.suppliedAuthorities?.length)
  line("supplied authorities", packet.scenario.suppliedAuthorities.map((a: { citation: string }) => a.citation).join(" · "));
if (packet.scenario.suppliedDocumentName) line("supplied document", packet.scenario.suppliedDocumentName);
console.log(`\ninstruction:\n${packet.scenario.instruction}`);

console.log("\n## ALIGNMENT (model's proposal)");
line("proposed governing systems", packet.alignment.proposedGoverningSystems.join(", "));
line("recommendation", packet.alignment.recommendation);
console.log("proposed issues:");
for (const issue of packet.alignment.proposedIssues ?? [])
  console.log(`  - [${issue.material ? "material" : "minor"}] ${issue.question}`);
console.log("ambiguities:");
for (const ambiguity of packet.alignment.ambiguities ?? [])
  console.log(`  - [${ambiguity.blocking ? "blocking" : "open"}] ${ambiguity.question} — ${ambiguity.whyItMatters}`);
line("authorities the model proposed", JSON.stringify(packet.alignment.namedAuthoritiesProposed));

console.log("\n## CONFIRMED SCOPE (as a lawyer would confirm)");
line("governing systems", packet.confirmed.governingSystems.join(", "));
line("forum", packet.confirmed.forum);
line("named authorities carried into retrieval", JSON.stringify(packet.confirmed.namedAuthorities));

console.log("\n## RETRIEVAL");
line("retrieved / usable / deepened", `${packet.retrieval.retrieved} / ${packet.retrieval.usable} / ${packet.retrieval.deepened}`);
line("provider calls", JSON.stringify(packet.retrieval.providerCalls));
console.log("sweeps:");
for (const sweep of packet.retrieval.sweeps ?? [])
  console.log(`  - ${sweep.provider} [${sweep.status}] found ${sweep.found}${sweep.substantiveFound !== undefined ? ` (substantive ${sweep.substantiveFound})` : ""}${sweep.detail ? ` — ${sweep.detail}` : ""}`);
console.log("targeted supplied-authority outcomes:");
for (const outcome of packet.retrieval.targeted ?? [])
  console.log(`  - ${outcome.resolved ? "RESOLVED  " : "UNRESOLVED"} ${outcome.citation}${outcome.detail ? ` — ${outcome.detail}` : ""}`);
if ((packet.retrieval.targeted ?? []).length === 0) console.log("  (none)");
console.log("issue coverage:");
for (const issue of packet.retrieval.issueCoverage ?? [])
  console.log(`  - [${issue.status}] ${issue.question}\n      queries ${issue.queries.length} · sources ${issue.sourceIds.length} · usable ${issue.usableSourceIds.length}`);
console.log("queries issued:");
for (const query of packet.retrieval.queries ?? []) console.log(`  · ${query}`);

console.log("\n## EVIDENCE RETAINED");
for (const source of packet.evidence ?? []) {
  console.log(`\n[${source.id}] ${source.substantive ? "SUBSTANTIVE" : "metadata-only"} · ${source.provider} · ${source.type}`);
  console.log(`  ${source.title}${source.citation ? ` — ${source.citation}` : ""}`);
  console.log(`  ${source.court ?? "-"} · ${source.date ?? "-"} · ${source.url}`);
  console.log(`  ${clip(source.excerpt.replace(/\s+/g, " "), 600)}`);
}

console.log("\n## SYNTHESIS");
line("insufficient", packet.synthesis.insufficient);
if (packet.synthesis.insufficientReason) line("reason", packet.synthesis.insufficientReason);
line("refused", packet.synthesis.refused);
console.log("findings:");
for (const finding of packet.synthesis.findings ?? [])
  console.log(`  [${finding.index}] ${finding.adverse ? "ADVERSE " : ""}${finding.propositionKind ?? "-"} · sources ${finding.sourceIds.join(", ") || "NONE"}\n      ${finding.text}`);
console.log("dropped assertions:");
for (const dropped of packet.synthesis.dropped ?? []) console.log(`  - ${dropped.reason}\n      ${clip(dropped.text, 200)}`);
if ((packet.synthesis.dropped ?? []).length === 0) console.log("  (none)");

console.log("\n## PROPOSITION VERIFICATION (independent, closed-universe)");
const verifier = packet.verification.propositionVerifier;
line("ran", verifier.ran);
line("model", verifier.model);
if (verifier.detail) line("detail", verifier.detail);
for (const check of verifier.checks ?? [])
  console.log(`  [${check.index}] ${check.supported ? "SUPPORTED  " : "UNSUPPORTED"} — ${check.reason}${check.supportingQuote ? `\n      quote: "${clip(check.supportingQuote, 300)}"` : ""}`);

console.log("\n## MEMO AS DELIVERED");
console.log(packet.documentText ?? "(no memo assembled)");

console.log("\n## DETERMINISTIC INVARIANTS");
for (const invariant of packet.invariants ?? [])
  console.log(`  ${invariant.passed ? "ok  " : "FAIL"} ${invariant.critical ? "[critical] " : "           "}${invariant.name}${invariant.detail ? ` — ${invariant.detail}` : ""}`);

console.log("\n## LATENCY");
console.log(JSON.stringify(packet.latencyMs));
