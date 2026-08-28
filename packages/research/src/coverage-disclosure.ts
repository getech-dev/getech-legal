import type { Finding, IssueCoverage, Memo, MemoProposition, Sweep } from "./types";
import { isDegraded } from "./types";
import { officialSourceGapDisclosures } from "./official-sources";
import { stateRegulationGap } from "./state-regulation-coverage";

const REPRESENTATION_STOPWORDS = new Set([
  "a", "an", "and", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "that", "the", "their", "this", "to", "was", "were", "with",
]);

function propositionTokens(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]+/g)?.filter((token) => token.length > 2 && !REPRESENTATION_STOPWORDS.has(token)) ?? []);
}

function materiallyRepresents(existing: MemoProposition, finding: Finding): boolean {
  if (existing.issueId && finding.issueId && existing.issueId !== finding.issueId) return false;
  if (!existing.sourceIds.some((sourceId) => finding.sourceIds.includes(sourceId))) return false;
  const target = propositionTokens(finding.text);
  if (target.size === 0) return false;
  const present = propositionTokens(existing.text);
  if (present.size === 0) return false;
  let shared = 0;
  for (const token of target) if (present.has(token)) shared += 1;
  // Symmetric, not shared/target. The one-directional ratio punishes a finding
  // for being WORDIER than the sentence already expressing the same rule: "the
  // company's error when it lacked preservation policies or tools" scores 0.62
  // against a draft that says the same thing in fewer words, and the duplicate
  // is appended anyway. Measured across the fixtures, the symmetric score
  // separates them cleanly — 0.67 and 0.83 for two statements of one rule,
  // 0.33 for a genuinely distinct remedy — so 0.65 sits in a wide gap rather
  // than being fitted to one example.
  //
  // The direction of error matters more than the number. Appending a slightly
  // repetitive paragraph is untidy; suppressing an independently verified
  // finding as "already represented" removes law a lawyer was relying on. The
  // threshold stays high enough that only near-restatements are absorbed.
  return (2 * shared) / (target.size + present.size) >= 0.65;
}

/**
 * Verification can delete an unsupported memo sentence while retaining a
 * separately drafted, supported finding on the same point. Backfill only the
 * verified findings not materially represented in the surviving memo, grouped
 * by issue, so the export and audit findings remain substantively aligned.
 */
export function appendMissingVerifiedFindings(
  memo: Memo | undefined | null,
  findings: readonly Finding[],
): Memo | undefined {
  if (!memo && findings.length === 0) return undefined;
  // The synthesis model may responsibly decline to draft a memo shell when
  // only part of a matter is covered. Independently verified findings must not
  // disappear merely because that optional shell is absent. Start a neutral
  // shell and backfill only the bounded, high-impact categories below; the
  // coverage disclosure then identifies everything the run did not resolve.
  const base = memo ?? { title: "Verified research findings", paragraphs: [] };
  const surviving = base.paragraphs.flat();
  // Backfill only high-impact categories whose disappearance changes the
  // practical answer. A missing governing rule is just as consequential as a
  // missing remedy or adverse authority, but several rules for one issue can
  // be expressed together under different model labels. Restore at most the
  // first verified governing rule per issue; keep the existing complete
  // remedy/adverse backfill behaviour. Coverage gaps are handled separately by
  // appendCoverageDisclosures.
  const backfillable = new Set(["governing-rule", "exception-defense", "remedy", "adverse-authority"]);
  const boundedKinds = new Set(["governing-rule", "exception-defense"]);
  const restoredBounded = new Set<string>();
  const missing = findings.filter((finding) =>
    {
      if (finding.propositionKind === undefined || !backfillable.has(finding.propositionKind)) return false;
      if (surviving.some((proposition) =>
        materiallyRepresents(proposition, finding) ||
        (proposition.issueId === finding.issueId && proposition.propositionKind === finding.propositionKind),
      )) return false;
      if (!boundedKinds.has(finding.propositionKind)) return true;
      const key = `${finding.issueId ?? "unallocated"}:${finding.propositionKind}`;
      if (restoredBounded.has(key)) return false;
      restoredBounded.add(key);
      return true;
    },
  );
  if (missing.length === 0) return base;

  const byIssue = new Map<string, MemoProposition[]>();
  for (const finding of missing) {
    const key = finding.issueId ?? "unallocated";
    const group = byIssue.get(key) ?? [];
    group.push({
      text: finding.text,
      sourceIds: [...finding.sourceIds],
      issueId: finding.issueId,
      propositionKind: finding.propositionKind,
    });
    byIssue.set(key, group);
  }
  return { ...base, paragraphs: [...base.paragraphs, ...byIssue.values()] };
}

/**
 * Add a deterministic, non-substantive limitations paragraph to a verified memo.
 *
 * These statements report what this run did and did not retrieve. They are not
 * legal propositions, carry no authority ids, and are appended only after the
 * model's legal propositions have passed closed-universe and entailment checks.
 * This prevents partial coverage from silently deleting an issue from the
 * lawyer-facing memo while preserving the rule that uncited law is never stated.
 */
export function appendCoverageDisclosures(
  memo: Memo | undefined | null,
  coverage: readonly IssueCoverage[],
  sweeps: readonly Sweep[],
  answeredIssueIds?: ReadonlySet<string>,
  forum?: string,
): Memo | undefined {
  const limitations: MemoProposition[] = coverage
    .filter((issue) => issue.status !== "covered" || (answeredIssueIds && !answeredIssueIds.has(issue.issueId)))
    .map((issue) => ({
      text:
        issue.status === "covered"
          ? `Unresolved research issue in this run (${issue.issueId}): ${issue.question} Retrieval was marked covered, but no independently verified proposition survived for this issue. No conclusion is offered on the unresolved point.`
          : issue.status === "thin"
          ? `Unresolved research issue in this run (${issue.issueId}): ${issue.question} The retrieved authority was only partial, so the supported analysis above does not resolve the issue in full.`
          : `Unresolved research issue in this run (${issue.issueId}): ${issue.question} Retrieval status: ${issue.status}. No conclusion is offered on the unresolved point.`,
      sourceIds: [],
      issueId: issue.issueId,
      propositionKind: "uncertainty",
    }));

  // A declared official-source gap is disclosed only where the run already has
  // an unresolved issue to explain. Printing the full routing map on a complete
  // answer would be noise, and noise in the limitations section is how a real
  // limitation stops being read.
  if (limitations.length > 0) {
    for (const line of officialSourceGapDisclosures()) {
      limitations.push({ text: `Source-routing limitation in this run: ${line}`, sourceIds: [], propositionKind: "uncertainty" });
    }
  }

  // A state administrative-law matter whose regulations were never ingested must
  // be told so specifically — the statutes are present, the implementing rules
  // are not, and silence would read as "no such rule". Emitted once per matter.
  {
    const question = coverage.map((issue) => issue.question).join(" ");
    const gap = stateRegulationGap(forum, question);
    if (gap) {
      limitations.push({ text: `State regulation coverage limitation in this run: ${gap.disclosure}`, sourceIds: [], propositionKind: "uncertainty" });
    }
  }

  // A category the run proceeded without must be named in the memo. This is the
  // whole basis on which adverse-authority and procedure-remedy were allowed to
  // stop vetoing: the answer is permitted to have a hole, but never a hidden one.
  const GAP_WORDING: Partial<Record<string, string>> = {
    "adverse-authority": "no contrary or adverse authority was found for this issue. Treat the analysis as one-sided until a lawyer has searched specifically for authority cutting the other way.",
    "procedure-remedy": "no procedural or remedial authority was found for this issue. The available relief, the applicable deadlines and the steps required to obtain it are unverified here.",
  };
  for (const issue of coverage) {
    for (const gap of issue.authorityPlan?.disclosedGaps ?? []) {
      limitations.push({
        text: `Authority gap in this run (${issue.issueId}): ${GAP_WORDING[gap] ?? `no ${gap} was found for this issue.`} The repositories answered and returned none; this is not a finding that none exists.`,
        sourceIds: [],
        issueId: issue.issueId,
        propositionKind: "uncertainty",
      });
    }
  }

  const degraded = sweeps.filter(isDegraded);
  if (degraded.length > 0) {
    limitations.push({
      text:
        `Repository limitation in this run: ${degraded
          .map((sweep) => `${sweep.label} (${sweep.status})`)
          .join(", ")}. Treat the affected research as incomplete; do not infer that missing authority does not exist.`,
      sourceIds: [],
      propositionKind: "uncertainty",
    });
  }

  if (limitations.length === 0) return memo ?? undefined;
  // A provider failure can leave no verified legal proposition at all. That
  // must still render a lawyer-facing research-status note: otherwise the UI
  // has no place to show the repository failure or the mandatory final caveat.
  // The shell deliberately contains no substantive proposition and no source
  // ids, so it cannot convert missing evidence into asserted law.
  const base = memo ?? { title: "Research status and unresolved issues", paragraphs: [] };
  return { ...base, paragraphs: [...base.paragraphs, limitations] };
}
