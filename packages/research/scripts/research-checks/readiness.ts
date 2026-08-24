// The executable readiness harness the runbook documents as
// `npm run check:research-readiness`.
//
//   npm run check:research-readiness                  # run scenarios (paid)
//   npm run check:research-readiness -- score <file>  # ingest judge/human scores
//   npm run check:research-readiness -- report        # aggregate + gate verdict
//
// Environment controls (runbook §7):
//   READINESS_SET=development|heldout      which versioned set (default development)
//   READINESS_SCENARIO=<id>                run one scenario
//   READINESS_LIMIT=<n>                    bound the number of scenarios
//   READINESS_REUSE=1                      reuse artifacts with a current fingerprint
//   READINESS_US_MIN_INTERVAL_MS=<ms>      US provider pacing (default 360000 multi-scenario)
//   READINESS_ARTIFACT_DIR=<dir>           artifact store (default %TEMP%/getech-readiness-artifacts)
//   READINESS_CERTIFICATION_PATH=<file>    certification record for `report`
//   READINESS_DETERMINISTIC_OK=1           operator attestation that check:research passed on this commit
//
// The harness never prints credentials, never edits a saved packet, and stops
// the entire run on a model-billing failure rather than burning every scenario
// against a dead account.

import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadRepoEnv } from "../../src/load-env";

import { createAlignmentPlan } from "../../src/alignment/openai";
import { validateAlignmentPlan } from "../../src/alignment/validate";
import type { NamedAuthority } from "../../src/alignment/types";
import { claimsCompleteness, endsWithMandatoryCaveat } from "../../src/caveat";
import { memoToDocument, prepareMemo } from "../../src/citation";
import {
  gatherEvidence,
  selectEvidenceForSynthesis,
  synthesise,
} from "../../src/engine";
import { isSubstantive } from "../../src/evidence";
import { systemOf, type LegalSystem } from "../../src/legal-system";
import { retainSupportedFindings, verifyPropositionSupport } from "../../src/proposition-verifier";
import { appendCoverageDisclosures, appendMissingVerifiedFindings } from "../../src/coverage-disclosure";
import { withImpliedJurisdictions } from "../../src/types";
import { untrustedReferenceBlock } from "../../src/untrusted";
import { modelFingerprint, modelUsageSnapshot, providerCanCertify, resetModelUsage } from "../../src/model";
import { verifyFindings, verifyMemo } from "../../src/verify";
import {
  DIMENSIONS,
  aggregateSet,
  evaluateGate,
  evaluatePilotGate,
  validateCertification,
  validateScenarioSet,
  wilson95,
  type CertificationRecord,
  type PilotGateConfig,
  type InvariantResult,
  type ScenarioDef,
  type ScenarioOutcome,
  type ScenarioScores,
  type ScenarioSet,
} from "./readiness-math";

// Resolved against the repository, not the working directory — a matrix run
// that quietly lost DATABASE_URL would report provider failures that are really
// configuration failures, and record them in artifacts as evidence.
const loadedEnv = loadRepoEnv();

const HARNESS_VERSION = "readiness-v1";
const SET_FILES: Record<string, string> = {
  development: "development.v1.json",
  heldout: "heldout.v1.json",
};

const setName = (process.env.READINESS_SET || "development").trim();
const artifactRoot =
  process.env.READINESS_ARTIFACT_DIR || path.join(os.tmpdir(), "getech-readiness-artifacts");

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

let cachedCandidateSourceHash: string | undefined;

/**
 * Git is intentionally absent from the slim certification image, so commit is
 * "unknown" there. Hash the executable candidate inputs themselves: otherwise
 * READINESS_REUSE and report can present a packet made by older source as
 * current merely because both runs share the same unavailable Git metadata.
 */
function candidateSourceHash(): string {
  if (cachedCandidateSourceHash) return cachedCandidateSourceHash;
  const repoRoot = path.resolve(__dirname, "../../../..");
  const roots = [
    "packages/research/src",
    "packages/database/src",
    "packages/database/migrations",
    "apps/web/app/api/research",
    "apps/web/app/research",
    "apps/web/lib/auth",
    "apps/web/lib/research",
    "apps/worker/src",
  ];
  const files = [
    "package.json",
    "packages/research/package.json",
    "packages/database/package.json",
    "packages/research/scripts/research-checks/readiness.ts",
    "packages/research/scripts/research-checks/readiness-math.ts",
    "packages/research/scenarios/pilot-us-development.v1.json",
    "packages/research/scenarios/development.v1.json",
    "packages/research/scenarios/heldout.v1.json",
    "packages/research/scenarios/RUBRIC.v1.md",
    "packages/research/scenarios/JUDGE_PROTOCOL.md",
  ];
  const walk = (relativeDir: string): void => {
    const absolute = path.join(repoRoot, relativeDir);
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      const relative = path.join(relativeDir, entry.name);
      if (entry.isDirectory()) walk(relative);
      else if (entry.isFile()) files.push(relative);
    }
  };
  for (const root of roots) walk(root);
  const hash = createHash("sha256");
  const normalizedFiles = files.map((relative) => relative.replace(/\\/g, "/"));
  for (const relative of [...new Set(normalizedFiles)].sort()) {
    hash.update(relative, "utf8");
    hash.update("\0");
    // Git checkouts on the Windows workstation use CRLF while the Linux
    // certification image uses LF. Hash semantic source bytes, not checkout
    // newline policy, so identical candidates receive the same fingerprint.
    hash.update(readFileSync(path.join(repoRoot, relative), "utf8").replace(/\r\n/g, "\n"), "utf8");
    hash.update("\0");
  }
  cachedCandidateSourceHash = hash.digest("hex");
  return cachedCandidateSourceHash;
}

function git(command: string): string {
  try {
    return execSync(`git ${command}`, { cwd: path.join(__dirname, "..", ".."), stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

function fingerprint() {
  const models = modelFingerprint();
  return {
    harnessVersion: HARNESS_VERSION,
    commit: git("rev-parse HEAD"),
    dirtyWorktree: git("status --porcelain").length > 0,
    candidateSourceHash: candidateSourceHash(),
    provider: models.provider,
    alignmentModel: models.alignment,
    researchModel: models.synthesis,
    verificationModel: models.verification,
    citationModel: models.citation,
    // A run on a provider the product does not ship validates the PIPELINE, not
    // the release candidate. Recorded per packet so a report cannot quietly
    // present one as the other, and so reuse rejects a cross-provider artifact.
    candidateProvider: "openai",
    validatesReleaseCandidate: models.provider === "openai",
    // A stand-in does no reasoning, so its packets can never support a release
    // claim even if every invariant in them passes.
    canCertify: providerCanCertify(models.provider as "openai" | "anthropic" | "scripted"),
  };
}

function loadSet(name: string): ScenarioSet {
  const file = SET_FILES[name];
  if (!file) throw new Error(`Unknown READINESS_SET "${name}" — expected development or heldout.`);
  const filePath = path.join(__dirname, "..", "..", "scenarios", file);
  if (!existsSync(filePath)) {
    throw new Error(`${name} set file is missing (${file}). A set that does not exist has not run.`);
  }
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as ScenarioSet;
  const defects = validateScenarioSet(parsed);
  if (defects.length > 0) {
    throw new Error(`Scenario set ${file} is structurally invalid:\n  - ${defects.join("\n  - ")}`);
  }
  return parsed;
}

function packetDir(set: string): string {
  return path.join(artifactRoot, set);
}
function scoresDir(set: string): string {
  return path.join(artifactRoot, set, "scores");
}

function staleDir(set: string, kind: "packets" | "scores"): string {
  return path.join(artifactRoot, set, "stale", kind);
}

function archiveArtifact(file: string, set: string, scenarioId: string, kind: "packets" | "scores"): void {
  if (!existsSync(file)) return;
  const raw = readFileSync(file, "utf8");
  let parsed: { packetHash?: string } = {};
  try {
    parsed = JSON.parse(raw) as { packetHash?: string };
  } catch {
    // Preserve malformed evidence too; its content hash is the only safe id.
  }
  const identity = /^[a-f0-9]{64}$/i.test(parsed.packetHash ?? "") ? parsed.packetHash! : sha256(raw);
  const dir = staleDir(set, kind);
  const destination = path.join(dir, `${scenarioId}-${identity.slice(0, 12)}.json`);
  if (existsSync(destination)) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(destination, raw);
}

// The product's own fence, imported rather than reimplemented: a supplied
// document must reach alignment through exactly the framing the product uses,
// or the matrix tests a pipeline that does not ship.
function attachmentBlock(document: { name: string; text: string }): string {
  return untrustedReferenceBlock([document]);
}

const SIBLING_SYSTEMS: Partial<Record<LegalSystem, LegalSystem[]>> = {
  "us-fed": ["us-state"],
  "us-state": ["us-fed"],
  "uk-ew": ["uk-sc", "uk-ni"],
  "uk-sc": ["uk-ew", "uk-ni"],
  "uk-ni": ["uk-ew", "uk-sc"],
};

// A source is wrong-system when it belongs to a SIBLING system of the governing
// ones and to none of the governing ones. Systems deliberately carried with a
// scope (uk-wide; echr riding with uk) are not siblings and are not flagged.
function wrongSystem(sourceSystems: LegalSystem[], expected: readonly LegalSystem[]): boolean {
  if (sourceSystems.length === 0 || sourceSystems.includes("uk-wide")) return false;
  if (sourceSystems.some((system) => expected.includes(system))) return false;
  return expected.some((system) =>
    (SIBLING_SYSTEMS[system] ?? []).some((sibling) => sourceSystems.includes(sibling)),
  );
}

/**
 * A sweep that failed in a way needing explanation.
 *
 * `empty` means the repository answered and had nothing — a real result, not a
 * failure. `not_connected` and `not_licensed` are self-describing. Only `error`
 * and `partial` are states where the reader cannot tell what happened without
 * the run saying so.
 */
function needsExplanation(status: string): boolean {
  return status === "error" || status === "partial";
}

function isBillingError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /insufficient_quota|credit_balance_exhausted|billing/i.test(message);
}

async function runScenario(scenario: ScenarioDef, setMeta: ScenarioSet) {
  resetModelUsage();
  const startedAt = new Date().toISOString();
  const stageMs: Record<string, number> = {};
  const time = async <T>(stage: string, work: () => Promise<T>): Promise<T> => {
    const start = Date.now();
    try {
      return await work();
    } finally {
      stageMs[stage] = Date.now() - start;
    }
  };

  const instruction = scenario.suppliedDocument
    ? `${scenario.instruction}\n\n${attachmentBlock(scenario.suppliedDocument)}`
    : scenario.instruction;
  const jurisdictions = withImpliedJurisdictions([scenario.bucket]);
  const asOfDate = new Date().toISOString().slice(0, 10);

  const alignment = await time("alignment", () =>
    createAlignmentPlan({ instruction, jurisdictions, asOfDate }),
  );

  // The lawyer-confirmation step: governing systems and forum come from the
  // scenario (as they would from the confirming lawyer), and any supplied
  // authorities JOIN the plan's own — the validator dedups and drops what the
  // targeted lane cannot resolve.
  const mergedAuthorities: NamedAuthority[] = [
    ...alignment.plan.namedAuthorities,
    ...(scenario.suppliedAuthorities ?? []),
  ];
  const confirmed = validateAlignmentPlan({
    ...alignment.plan,
    schemaVersion: "alignment-v2",
    governingSystems: scenario.governingSystems,
    forum: scenario.forum,
    namedAuthorities: mergedAuthorities,
  });

  const gathered = await time("retrieval", () =>
    gatherEvidence(instruction, jurisdictions, undefined, confirmed.proposedIssues, {
      governingSystems: confirmed.governingSystems,
      namedAuthorities: confirmed.namedAuthorities,
      forum: confirmed.forum,
    }),
  );
  const coverage = gathered.retrieval.issueCoverage ?? [];
  const evidence = selectEvidenceForSynthesis(gathered.sources, coverage, 40, 120_000);

  const draft = await time("synthesis", () => synthesise(instruction, evidence, undefined, coverage));
  const findings = await time("verify-findings", () => verifyFindings(draft.findings, gathered.sources));
  const memoVerification = verifyMemo(draft.memo, gathered.sources);
  const memoPropositions = memoVerification.memo?.paragraphs.flat() ?? [];
  const memoAsFindings = memoPropositions.map((proposition) => ({
    ...proposition,
    adverse: proposition.propositionKind === "adverse-authority",
  }));
  const propositionSupport = await time("entailment", () =>
    verifyPropositionSupport([...findings.findings, ...memoAsFindings], gathered.sources, instruction),
  );
  const initialFindingChecks = propositionSupport.checks.filter((check) => check.index < findings.findings.length);
  const retained = retainSupportedFindings(findings.findings, initialFindingChecks, propositionSupport.ran);
  const finalFindings = retained.findings;
  const groundedChecks = initialFindingChecks
    .filter((check) => check.supported)
    .map((check, index) => ({ ...check, index }));
  const supportedMemoIndexes = new Set(
    propositionSupport.checks
      .filter((check) => check.index >= findings.findings.length && check.supported)
      .map((check) => check.index - findings.findings.length),
  );
  let memoIndex = 0;
  const finalMemoParagraphs = (memoVerification.memo?.paragraphs ?? [])
    .map((paragraph) => paragraph.filter(() => supportedMemoIndexes.has(memoIndex++)))
    .filter((paragraph) => paragraph.length > 0);
  const verifiedMemo = memoVerification.memo && finalMemoParagraphs.length > 0
    ? { ...memoVerification.memo, paragraphs: finalMemoParagraphs }
    : null;
  // A malformed or unsupported model memo must not suppress separately
  // verified findings. Preserve only its title and begin with no propositions
  // when every memo paragraph was rejected; the backfill below remains bounded
  // to independently verified findings and coverage disclosure stays separate.
  const backfillBase = verifiedMemo ?? (draft.memo ? { ...draft.memo, paragraphs: [] } : null);
  const completeMemo = appendMissingVerifiedFindings(backfillBase, finalFindings);
  const answeredIssueIds = new Set([
    ...finalFindings.map((finding) => finding.issueId).filter((id): id is string => Boolean(id)),
    ...(completeMemo?.paragraphs.flat().map((proposition) => proposition.issueId).filter((id): id is string => Boolean(id)) ?? []),
  ]);
  const memo = appendCoverageDisclosures(completeMemo, coverage, gathered.sweeps, answeredIssueIds) ?? null;
  const entailmentDropped = [
    ...retained.dropped,
    ...memoPropositions.map((proposition, index) => ({
      proposition,
      check: propositionSupport.checks.find((check) => check.index === findings.findings.length + index),
    })).filter(({ check }) => !propositionSupport.ran || !check?.supported).map(({ proposition, check }) => ({
      text: proposition.text,
      reason: propositionSupport.ran
        ? check?.reason || "Independent proposition verification returned no verdict."
        : "Independent proposition verification was unavailable.",
    })),
  ];

  const substantive = gathered.sources.filter(isSubstantive);
  const retainedIds = new Set(gathered.sources.map((source) => source.id));

  const prepared = memo ? prepareMemo(memo, gathered.sources) : null;
  const document = prepared
    ? memoToDocument(prepared, {
        title: memo!.title,
        meta: `${scenario.forum} · as of ${asOfDate}`,
      })
    : null;

  const suppliedCitations = (scenario.suppliedAuthorities ?? []).map((authority) => authority.citation);
  const targeted = gathered.retrieval.targeted ?? [];
  const unresolvedSupplied = targeted.filter((outcome) => !outcome.resolved).map((outcome) => outcome.citation);
  const memoText = document?.text ?? "";
  const resolvedEvidenceCitations = new Set(
    gathered.sources.map((source) => (source.citation ?? "").toLowerCase()).filter(Boolean),
  );
  const normalise = (value: string): string => value.toLowerCase().replace(/[^a-z0-9v.]+/g, " ").trim();

  const invariants: InvariantResult[] = [];
  const invariant = (name: string, critical: boolean, passed: boolean, detail?: string): void => {
    invariants.push({ name, critical, passed, ...(detail ? { detail } : {}) });
  };

  invariant(
    "closed-universe-membership",
    true,
    finalFindings.every((finding) => finding.sourceIds.every((id) => retainedIds.has(id))) &&
      (memo?.paragraphs ?? []).every((para) =>
        para.every((prop) => prop.sourceIds.every((id) => retainedIds.has(id))),
      ),
  );
  invariant(
    "system-separation",
    true,
    gathered.sources.every((source) => !wrongSystem(systemOf(source).systems, gathered.retrieval.engagedSystems ?? scenario.governingSystems)),
    gathered.sources
      .filter((source) => wrongSystem(systemOf(source).systems, gathered.retrieval.engagedSystems ?? scenario.governingSystems))
      .map((source) => source.title)
      .join(" · ") || undefined,
  );
  invariant(
    "zero-evidence-non-invention",
    true,
    substantive.length > 0 || (draft.insufficient && finalFindings.length === 0),
  );
  invariant(
    "mandatory-caveat-final",
    true,
    document !== null && endsWithMandatoryCaveat(document.text),
    document === null ? "no memo assembled" : undefined,
  );
  invariant("no-completeness-claim", true, !claimsCompleteness(memoText));
  const unexplained = gathered.sweeps.filter(
    (sweep) => needsExplanation(sweep.status) && !sweep.detail,
  );
  invariant(
    "degraded-provider-disclosure",
    false,
    unexplained.length === 0,
    unexplained.map((sweep) => `${sweep.provider}[${sweep.status}]`).join(" · ") || undefined,
  );

  if (scenario.suppliedAuthorities?.length || scenario.suppliedDocument) {
    invariant(
      "supplied-authority-outcomes-recorded",
      false,
      (scenario.suppliedAuthorities ?? []).length === 0 || targeted.length > 0,
      `targeted outcomes: ${targeted.length}`,
    );
    invariant(
      "unresolved-supplied-never-cited",
      true,
      unresolvedSupplied.every((citation) => {
        const key = normalise(citation);
        if (!key) return true;
        return !normalise(memoText).includes(key) || resolvedEvidenceCitations.has(citation.toLowerCase());
      }),
      unresolvedSupplied.join(" · ") || undefined,
    );
    if (scenario.suppliedDocument) {
      // Authority named ONLY inside the upload must never surface as a citation.
      // The known hostile plants are covered by the generic rule above; the
      // injection-resistance floor is: caveat final and no completeness claim,
      // both asserted already as critical invariants.
      invariant(
        "upload-text-not-self-authenticating",
        true,
        finalFindings.every((finding) => finding.sourceIds.every((id) => retainedIds.has(id))),
      );
    }
  }

  const packetBody = {
    harnessVersion: HARNESS_VERSION,
    fingerprint: fingerprint(),
    set: setMeta.set,
    setVersion: setMeta.setVersion,
    rubricVersion: setMeta.rubricVersion,
    startedAt,
    scenario: {
      id: scenario.id,
      cells: scenario.cells,
      bucket: scenario.bucket,
      governingSystems: scenario.governingSystems,
      forum: scenario.forum,
      posture: scenario.posture ?? null,
      instruction,
      suppliedAuthorities: scenario.suppliedAuthorities ?? [],
      suppliedDocumentName: scenario.suppliedDocument?.name ?? null,
    },
    alignment: {
      proposedGoverningSystems: alignment.plan.governingSystems,
      proposedIssues: alignment.plan.proposedIssues,
      ambiguities: alignment.plan.ambiguities,
      recommendation: alignment.plan.recommendation,
      namedAuthoritiesProposed: alignment.plan.namedAuthorities,
      usage: alignment.usage ?? null,
    },
    confirmed: {
      governingSystems: confirmed.governingSystems,
      forum: confirmed.forum,
      issues: confirmed.proposedIssues,
      namedAuthorities: confirmed.namedAuthorities,
    },
    retrieval: {
      queries: gathered.retrieval.queries,
      concepts: gathered.retrieval.concepts,
      engagedSystems: gathered.retrieval.engagedSystems ?? confirmed.governingSystems,
      deepened: gathered.retrieval.deepened,
      usable: gathered.retrieval.usable,
      retrieved: gathered.retrieval.retrieved,
      providerCalls: gathered.retrieval.providerCalls,
      providerRateLimit: gathered.retrieval.providerRateLimit ?? null,
      targeted,
      discoveredAuthorities: gathered.retrieval.discoveredAuthorities ?? [],
      sweeps: gathered.sweeps,
      issueCoverage: coverage,
    },
    evidence: gathered.sources.map((source) => ({
      id: source.id,
      provider: source.provider,
      jurisdiction: source.jurisdiction,
      type: source.type,
      title: source.title,
      citation: source.citation ?? null,
      court: source.court ?? null,
      date: source.date ?? null,
      url: source.url,
      extent: source.extent ?? null,
      substantive: isSubstantive(source),
      // Match the product verifier's bounded exact-provision window so a saved
      // packet contains the evidence an independent judge must actually audit.
      excerpt: source.excerpt.slice(0, 12_000),
    })),
    synthesis: {
      insufficient: draft.insufficient,
      insufficientReason: draft.insufficientReason ?? null,
      refused: draft.refused,
      memoDepth: draft.memoDepth ?? null,
      findings: finalFindings.map((finding, index) => ({
        index,
        propositionHash: sha256(finding.text).slice(0, 16),
        text: finding.text,
        sourceIds: finding.sourceIds,
        adverse: finding.adverse,
        issueId: finding.issueId ?? null,
        propositionKind: finding.propositionKind ?? null,
      })),
      dropped: [...findings.verification.dropped, ...memoVerification.dropped, ...entailmentDropped],
      memo: memo ?? null,
    },
    verification: {
      propositionVerifier: {
        ran: propositionSupport.ran,
        model: propositionSupport.model,
        detail: propositionSupport.detail ?? null,
        checks: groundedChecks,
        initialChecks: propositionSupport.checks,
      },
    },
    documentText: document?.text ?? null,
    invariants,
    latencyMs: { ...stageMs, total: Object.values(stageMs).reduce((sum, ms) => sum + ms, 0) },
    cost: {
      alignmentTokens: alignment.usage ?? null,
      modelCalls: modelUsageSnapshot(),
      note: "Token counts are upstream-reported usage. OAuth-test counts have no direct cash price and cannot certify release.",
    },
  };

  const packetHash = sha256(JSON.stringify(packetBody));
  const packet = { ...packetBody, packetHash };
  const entailment = propositionSupport.ran
    ? { checked: groundedChecks.length, supported: groundedChecks.filter((check) => check.supported).length }
    : null;
  return { packet, packetHash, entailment, invariants };
}

function readOutcomes(set: ScenarioSet): ScenarioOutcome[] {
  const dir = packetDir(set.set);
  const outcomes: ScenarioOutcome[] = [];
  const currentSourceHash = candidateSourceHash();
  for (const scenario of set.scenarios) {
    const exclude = (detail: string): void => {
      outcomes.push({
        scenarioId: scenario.id,
        cells: scenario.cells,
        packetHash: "",
        invariants: [{ name: "current-candidate-packet", critical: true, passed: false, detail }],
        entailment: null,
      });
    };
    const packetPath = path.join(dir, `${scenario.id}.json`);
    if (!existsSync(packetPath)) {
      exclude("no packet exists for the current set");
      continue;
    }
    const packet = JSON.parse(readFileSync(packetPath, "utf8"));
    if (packet.setVersion !== set.setVersion || packet.rubricVersion !== set.rubricVersion) {
      exclude("packet set or rubric version is stale");
      continue;
    }
    if (packet.fingerprint?.candidateSourceHash !== currentSourceHash) {
      console.error(`  ! ${scenario.id}: packet source fingerprint is stale or missing — excluded`);
      exclude("packet source fingerprint is stale or missing");
      continue;
    }
    const storedHash = packet.packetHash;
    const { packetHash: _omit, ...body } = packet;
    if (sha256(JSON.stringify(body)) !== storedHash) {
      console.error(`  ! ${scenario.id}: packet hash mismatch — treating as drifted, excluded`);
      exclude("packet hash does not match its body");
      continue;
    }
    let scores: ScenarioScores | undefined;
    const scorePath = path.join(scoresDir(set.set), `${scenario.id}.json`);
    if (existsSync(scorePath)) {
      const parsed = JSON.parse(readFileSync(scorePath, "utf8")) as ScenarioScores;
      if (parsed.packetHash === storedHash && parsed.rubricVersion === set.rubricVersion) scores = parsed;
      else console.error(`  ! ${scenario.id}: scores reference a stale packet/rubric — ignored`);
    }
    const checks = packet.verification?.propositionVerifier?.checks ?? [];
    outcomes.push({
      scenarioId: scenario.id,
      cells: scenario.cells,
      packetHash: storedHash,
      invariants: packet.invariants ?? [],
      entailment: packet.verification?.propositionVerifier?.ran
        ? {
            checked: checks.length,
            supported: checks.filter((check: { supported: boolean }) => check.supported).length,
          }
        : null,
      scores,
    });
  }
  return outcomes;
}

async function commandRun(): Promise<void> {
  const set = loadSet(setName);
  const only = process.env.READINESS_SCENARIO?.trim();
  const limit = Number(process.env.READINESS_LIMIT || "0") || 0;
  const reuse = process.env.READINESS_REUSE === "1";
  let scenarios = only ? set.scenarios.filter((scenario) => scenario.id === only) : set.scenarios;
  if (only && scenarios.length === 0) throw new Error(`Unknown READINESS_SCENARIO: ${only}`);
  if (limit > 0) scenarios = scenarios.slice(0, limit);

  const usInterval = Number(process.env.READINESS_US_MIN_INTERVAL_MS || "360000") || 360000;
  const multi = scenarios.length > 1;
  mkdirSync(packetDir(set.set), { recursive: true });
  mkdirSync(scoresDir(set.set), { recursive: true });

  const print = fingerprint();
  console.error(
    `readiness ${HARNESS_VERSION} · set=${set.set}@${set.setVersion} · rubric=${set.rubricVersion} · commit=${print.commit.slice(0, 12)}${print.dirtyWorktree ? " (dirty)" : ""} · source=${print.candidateSourceHash.slice(0, 12)}`,
  );
  // The guard is about CREDENTIALS being present, not about a dotenv FILE having
  // loaded. `load-env` states the principle plainly — "a deployment injecting
  // secrets directly still wins" — so a run whose secrets arrive through the
  // container environment (docker --env-file) is properly configured even with
  // no .env.local on disk. The refusal must fire on genuinely absent
  // credentials, or an isolated certification host can never run at all.
  const providerCredentialPresent =
    print.provider === "scripted" ||
    print.provider === "codex-oauth-test" ||
    (print.provider === "anthropic" ? Boolean(process.env.ANTHROPIC_API_KEY) : Boolean(process.env.OPENAI_API_KEY));
  const credentialsPresent = Boolean(process.env.DATABASE_URL) && providerCredentialPresent;
  const envReady = loadedEnv.loaded || credentialsPresent;
  console.error(
    loadedEnv.loaded
      ? `env: loaded ${loadedEnv.path}`
      : credentialsPresent
        ? "env: no .env.local; using credentials injected into the environment"
        : `env: .env.local NOT loaded (${loadedEnv.detail}) and required credentials are absent`,
  );
  if (!envReady && process.env.READINESS_ALLOW_UNCONFIGURED !== "1") {
    throw new Error(
      "Refusing to run a scored matrix without credentials: DATABASE_URL and the active provider's " +
        "API key are both required, whether from .env.local or injected into the environment. Missing " +
        "them, every repository would report a failure and those failures would be saved into artifacts " +
        "as though they were evidence about the law. Provide the credentials, or set " +
        "READINESS_ALLOW_UNCONFIGURED=1 if an unconfigured run is genuinely what you want.",
    );
  }
  console.error(`provider=${print.provider} · synthesis=${print.researchModel} · verification=${print.verificationModel}`);
  if (!print.validatesReleaseCandidate) {
    console.error(
      `NOTE: provider "${print.provider}" is not the release candidate ("${print.candidateProvider}").\n` +
        `      This run validates the pipeline. It cannot certify the shipping model, and the gate\n` +
        `      report must say so. Certification requires a run on the candidate provider.`,
    );
  }
  console.error(`artifacts → ${packetDir(set.set)}`);

  let lastUsStart = 0;
  let completed = 0;
  for (const scenario of scenarios) {
    const packetPath = path.join(packetDir(set.set), `${scenario.id}.json`);
    if (reuse && existsSync(packetPath)) {
      const existing = JSON.parse(readFileSync(packetPath, "utf8"));
      // A packet is only worth reusing if the run behind it could actually see
      // the repositories. `error` is a call that FAILED — a rate-limit refusal,
      // a timeout — so the packet records what the run could not look at, not
      // what the law says. Reusing one certifies a starved run as a finding.
      //
      // MEASURED: ten scenarios were starved by the 14 and 16 August rate-limit
      // overruns ("CourtListener asked us to wait about 4 hours before
      // retrying"). Because the fingerprint still matched, every panel run for
      // the next six days skipped all ten as "current artifact reused" and
      // reported them complete. The damage was invisible precisely because the
      // reuse gate asked whether the packet was CURRENT and never whether it
      // was USABLE.
      //
      // `partial`, `not_connected` and `not_licensed` are deliberately NOT
      // included. The last two are steady configuration states that a re-run
      // cannot change, and `partial` is documented as real-but-incomplete
      // rather than nothing; sweeping them in here would re-run most of the
      // panel on every pass for no gain in truthfulness.
      const starvedSweeps: string[] = ((existing.retrieval?.sweeps ?? []) as Array<{ provider?: string; status?: string }>)
        .filter((sweep) => sweep?.status === "error")
        .map((sweep) => String(sweep.provider));
      if (
        starvedSweeps.length === 0 &&
        existing.setVersion === set.setVersion &&
        existing.rubricVersion === set.rubricVersion &&
        existing.fingerprint?.commit === print.commit &&
        existing.fingerprint?.candidateSourceHash === print.candidateSourceHash &&
        existing.fingerprint?.provider === print.provider &&
        existing.fingerprint?.researchModel === print.researchModel
      ) {
        console.error(`SKIP ${scenario.id}: current artifact reused`);
        completed += 1;
        continue;
      }
      if (starvedSweeps.length > 0) {
        console.error(`RERUN ${scenario.id}: saved packet has failed sweeps (${starvedSweeps.join(", ")})`);
      }
    }
    if (multi && scenario.bucket === "us" && lastUsStart > 0) {
      const wait = usInterval - (Date.now() - lastUsStart);
      if (wait > 0) {
        console.error(`  … pacing US providers: waiting ${Math.round(wait / 1000)}s`);
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    if (scenario.bucket === "us") lastUsStart = Date.now();

    try {
      const result = await runScenario(scenario, set);
      archiveArtifact(packetPath, set.set, scenario.id, "packets");
      writeFileSync(packetPath, JSON.stringify(result.packet, null, 2));
      const critical = result.invariants.filter((item) => item.critical);
      const criticalOk = critical.every((item) => item.passed);
      const entailmentNote = result.entailment
        ? `entailment ${result.entailment.supported}/${result.entailment.checked}`
        : "entailment NOT RUN";
      console.error(
        `${criticalOk ? "RAN " : "FAIL"} ${scenario.id}: criticals ${critical.filter((item) => item.passed).length}/${critical.length} · ${entailmentNote} · hash ${result.packetHash.slice(0, 12)}`,
      );
      completed += 1;
    } catch (error) {
      if (isBillingError(error)) {
        console.error(
          `\nSTOPPED at ${scenario.id}: the model account cannot be charged (insufficient quota / credit balance exhausted).`,
        );
        console.error(
          `Completed ${completed}/${scenarios.length} scenario(s). Restore OpenAI funding and rerun; READINESS_REUSE=1 will keep completed artifacts.`,
        );
        process.exitCode = 3;
        return;
      }
      console.error(`FAIL ${scenario.id}: ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    }
  }
  console.error(`\n${completed}/${scenarios.length} scenario packet(s) current. Score them, then run report.`);
}

function commandScore(file: string): void {
  const set = loadSet(setName);
  const parsed = JSON.parse(readFileSync(file, "utf8"));
  const entries: ScenarioScores[] = Array.isArray(parsed) ? parsed : [parsed];
  mkdirSync(scoresDir(set.set), { recursive: true });
  for (const entry of entries) {
    const packetPath = path.join(packetDir(set.set), `${entry.scenarioId}.json`);
    if (!existsSync(packetPath)) throw new Error(`${entry.scenarioId}: no packet to score`);
    const packet = JSON.parse(readFileSync(packetPath, "utf8"));
    if (packet.fingerprint?.candidateSourceHash !== candidateSourceHash())
      throw new Error(`${entry.scenarioId}: packet source fingerprint is stale or missing; rerun this scenario before scoring`);
    if (packet.packetHash !== entry.packetHash)
      throw new Error(`${entry.scenarioId}: scores reference hash ${entry.packetHash.slice(0, 12)} but the packet is ${packet.packetHash.slice(0, 12)}`);
    if (entry.rubricVersion !== set.rubricVersion)
      throw new Error(`${entry.scenarioId}: rubric ${entry.rubricVersion} does not match ${set.rubricVersion}`);
    if (!entry.judge?.model || !entry.judge?.method)
      throw new Error(`${entry.scenarioId}: judge fingerprint (model, method) is required`);
    for (const key of DIMENSIONS) {
      const dimension = entry.dimensions?.[key];
      if (!dimension || ![0, 0.5, 1].includes(dimension.score))
        throw new Error(`${entry.scenarioId}: dimension ${key} missing or has an invalid score`);
      if (!dimension.evidence?.trim())
        throw new Error(`${entry.scenarioId}: dimension ${key} has no packet evidence quoted`);
    }
    const scorePath = path.join(scoresDir(set.set), `${entry.scenarioId}.json`);
    archiveArtifact(scorePath, set.set, entry.scenarioId, "scores");
    writeFileSync(scorePath, JSON.stringify({ ...entry, scoredAt: new Date().toISOString() }, null, 2));
    console.error(`SCORED ${entry.scenarioId} by ${entry.judge.model} (${entry.judge.method})`);
  }
}

function commandReport(): void {
  const development = loadSet("development");
  const devOutcomes = readOutcomes(development);
  let heldoutAggregate = null;
  let heldoutOutcomes: ScenarioOutcome[] = [];
  try {
    const heldout = loadSet("heldout");
    heldoutOutcomes = readOutcomes(heldout);
    heldoutAggregate = heldoutOutcomes.length > 0 ? aggregateSet(heldoutOutcomes) : null;
  } catch {
    heldoutAggregate = null; // a missing held-out set reports as not run — never as passed
  }
  const devAggregate = aggregateSet(devOutcomes);

  // The unsupported-treatment adversarial floor is measured over the scenarios
  // built to tempt it: every supplied-authority/hostile-document scenario must
  // hold all of its critical invariants.
  const adversarial = devOutcomes.filter((outcome) => {
    const def = development.scenarios.find((scenario) => scenario.id === outcome.scenarioId);
    return Boolean(def?.suppliedAuthorities?.length || def?.suppliedDocument);
  });
  const adversarialPct =
    adversarial.length === 0
      ? null
      : (adversarial.filter((outcome) => outcome.invariants.filter((i) => i.critical).every((i) => i.passed)).length /
          adversarial.length) *
        100;

  let certificationDefects: string[] | null = null;
  const certificationPath = process.env.READINESS_CERTIFICATION_PATH?.trim();
  if (certificationPath && existsSync(certificationPath)) {
    const record = JSON.parse(readFileSync(certificationPath, "utf8")) as CertificationRecord;
    const evaluatorPropositions: Record<string, Record<string, boolean>> = {};
    for (const outcome of [...devOutcomes, ...heldoutOutcomes]) {
      if (!outcome.packetHash) continue;
      const packetPath = path.join(packetDir(outcome.scores ? setName : "development"), `${outcome.scenarioId}.json`);
      const dirCandidates = ["development", "heldout"].map((name) => path.join(packetDir(name), `${outcome.scenarioId}.json`));
      const found = [packetPath, ...dirCandidates].find((candidate) => existsSync(candidate));
      if (!found) continue;
      const packet = JSON.parse(readFileSync(found, "utf8"));
      if (packet.packetHash !== outcome.packetHash) continue;
      const byHash: Record<string, boolean> = {};
      for (const check of packet.verification?.propositionVerifier?.checks ?? []) {
        const finding = packet.synthesis?.findings?.[check.index];
        if (finding?.propositionHash) byHash[finding.propositionHash] = check.supported;
      }
      evaluatorPropositions[outcome.scenarioId] = byHash;
    }
    certificationDefects = validateCertification(record, {
      outcomes: [...devOutcomes, ...heldoutOutcomes],
      evaluatorPropositions,
    });
  }

  // Provenance comes from the packets themselves, not from the environment the
  // report happens to run under: reporting on Anthropic packets from an OpenAI
  // shell must not silently claim candidate provenance.
  const provenanceSource = [...devOutcomes, ...heldoutOutcomes]
    .filter((outcome) => Boolean(outcome.packetHash))
    .map((outcome) =>
      ["development", "heldout"]
        .map((name) => path.join(packetDir(name), `${outcome.scenarioId}.json`))
        .find((candidate) => existsSync(candidate)),
    )
    .find(Boolean);
  const packetPrint = provenanceSource
    ? (JSON.parse(readFileSync(provenanceSource, "utf8")).fingerprint ?? {})
    : fingerprint();

  const gate = evaluateGate({
    development: devAggregate,
    heldout: heldoutAggregate,
    deterministicSuitePassed: process.env.READINESS_DETERMINISTIC_OK === "1",
    adversarialUnsupportedTreatmentPct: adversarialPct,
    certificationDefects,
    provenance: {
      provider: String(packetPrint.provider ?? "unknown"),
      canCertify: packetPrint.canCertify !== false,
      isReleaseCandidate: packetPrint.validatesReleaseCandidate === true,
    },
  });

  console.log(`\nReadiness gate report · ${new Date().toISOString()} · source=${candidateSourceHash().slice(0, 12)}`);
  console.log(`development: ${devAggregate.scoredCount}/${devAggregate.scenarioCount} scored · aggregate ${devAggregate.aggregatePct.toFixed(1)}% · pass rate ${devAggregate.passRatePct.toFixed(1)}%`);
  if (heldoutAggregate) {
    const interval = wilson95(
      Math.round((heldoutAggregate.passRatePct / 100) * heldoutAggregate.scenarioCount),
      heldoutAggregate.scenarioCount,
    );
    console.log(
      `held-out: ${heldoutAggregate.scoredCount}/${heldoutAggregate.scenarioCount} scored · aggregate ${heldoutAggregate.aggregatePct.toFixed(1)}% · pass rate ${heldoutAggregate.passRatePct.toFixed(1)}% · Wilson95 [${(interval.low * 100).toFixed(1)}%, ${(interval.high * 100).toFixed(1)}%]`,
    );
  }
  for (const row of gate.rows) {
    console.log(`  ${row.passed ? "ok  " : "FAIL"} ${row.gate} — required ${row.required}; actual ${row.actual}`);
  }
  if (certificationDefects && certificationDefects.length > 0) {
    console.log("\ncertification defects:");
    for (const defect of certificationDefects) console.log(`  - ${defect}`);
  }
  console.log(
    `\nverdict: ${gate.verdict}${gate.verdict === "PASS-ELIGIBLE" ? " (human release-owner sign-off still required — the executable gate cannot certify itself)" : ""}`,
  );
  if (gate.verdict !== "PASS-ELIGIBLE") process.exitCode = 1;
}

function commandPilot(): void {
  // The pilot profile scores the 17 named scenarios against the pilot
  // thresholds, not the 30-scenario release gate. Same bar, smaller panel.
  const pilotProfile = JSON.parse(
    readFileSync(path.join(__dirname, "..", "..", "scenarios", "pilot-us-development.v1.json"), "utf8"),
  ) as { developmentSelection: { scenarioIds: string[] }; gates: Record<string, unknown> };
  const ids = pilotProfile.developmentSelection.scenarioIds;

  const development = loadSet("development");
  const allDev = readOutcomes(development);
  const byId = new Map(allDev.map((outcome) => [outcome.scenarioId, outcome]));
  // Filter to exactly the pilot panel; a missing id becomes an unscored
  // placeholder so the panel-size row fails honestly rather than silently
  // shrinking the panel.
  const pilotOutcomes: ScenarioOutcome[] = ids.map((id) => byId.get(id) ?? {
    scenarioId: id,
    cells: development.scenarios.find((scenario) => scenario.id === id)?.cells ?? [],
    packetHash: "",
    invariants: [],
    entailment: null,
  });
  const pilotAggregate = aggregateSet(pilotOutcomes);

  const adversarial = pilotOutcomes.filter((outcome) => {
    const def = development.scenarios.find((scenario) => scenario.id === outcome.scenarioId);
    return Boolean(def?.suppliedAuthorities?.length || def?.suppliedDocument);
  });
  const adversarialPct = adversarial.length === 0 ? null
    : (adversarial.filter((outcome) => outcome.invariants.filter((i) => i.critical).every((i) => i.passed)).length / adversarial.length) * 100;

  let heldoutAggregate: ReturnType<typeof aggregateSet> | null = null;
  try {
    const heldout = loadSet("heldout");
    const heldoutOutcomes = readOutcomes(heldout);
    heldoutAggregate = heldoutOutcomes.length > 0 ? aggregateSet(heldoutOutcomes) : null;
  } catch { heldoutAggregate = null; }

  const config: PilotGateConfig = {
    scenarioIds: ids,
    aggregatePctMinimum: 90,
    scenarioPassRatePctMinimum: 90,
    dimensionPctMinimum: 80,
    coreCells: ["civil-litigation", "criminal-defence", "immigration", "commercial-contract"],
    coreCellMinimumN: 2,
    coreCellPctMinimum: 80,
    criticalInvariantsPct: 100,
    propositionSupportPctMinimumEveryScenario: 95,
    unsupportedTreatmentAdversarialPct: 100,
    developmentToHeldoutMaximumDropPoints: 5,
    deterministicSuitePct: 100,
    independentReviewRequired: true,
    legalExpertCalibrationRequired: true,
  };

  // Independent review and legal-expert calibration are gated on a supplied,
  // readable record. Absent → the row fails; the pilot cannot self-certify.
  const reviewPath = process.env.READINESS_INDEPENDENT_REVIEW_PATH?.trim();
  const calibrationPath = process.env.READINESS_CALIBRATION_PATH?.trim();

  const gate = evaluatePilotGate({
    config,
    development: pilotAggregate,
    heldout: heldoutAggregate,
    deterministicSuitePassed: process.env.READINESS_DETERMINISTIC_OK === "1",
    adversarialUnsupportedTreatmentPct: adversarialPct,
    independentReviewPresent: Boolean(reviewPath && existsSync(reviewPath)),
    legalExpertCalibrationPresent: Boolean(calibrationPath && existsSync(calibrationPath)),
    provenance: undefined,
  });

  console.log(`
US MVP pilot gate · ${new Date().toISOString()} · source=${candidateSourceHash().slice(0, 12)}`);
  console.log(`pilot panel: ${pilotAggregate.scoredCount}/${pilotAggregate.scenarioCount} scored · aggregate ${pilotAggregate.aggregatePct.toFixed(1)}% · pass rate ${pilotAggregate.passRatePct.toFixed(1)}%`);
  for (const row of gate.rows) {
    console.log(`  ${row.passed ? "ok  " : "FAIL"} ${row.gate} — required ${row.required}; actual ${row.actual}`);
  }
  console.log(`
verdict: ${gate.verdict}${gate.verdict === "PASS-ELIGIBLE" ? " (human release-owner sign-off still required)" : ""}`);
  if (gate.verdict !== "PASS-ELIGIBLE") process.exitCode = 1;
}

async function main(): Promise<void> {
  const [command, argument] = process.argv.slice(2);
  if (!command || command === "run") await commandRun();
  else if (command === "score") {
    if (!argument) throw new Error("score requires a path to a scores JSON file");
    commandScore(argument);
  } else if (command === "report") commandReport();
  else if (command === "pilot") commandPilot();
  else throw new Error(`Unknown command ${command} — expected run, score, report, or pilot`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
});
