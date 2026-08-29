import type { Finding, IssueCoverage, Memo, MemoProposition, Sweep } from "./types";
import type { CitationGraphReceipt } from "./citation-graph";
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
  matterTitle?: string,
): Memo | undefined {
  if (!memo && findings.length === 0) return undefined;
  // The synthesis model may responsibly decline to draft a memo shell when
  // only part of a matter is covered. Independently verified findings must not
  // disappear merely because that optional shell is absent. Start a neutral
  // shell and backfill only the bounded, high-impact categories below; the
  // coverage disclosure then identifies everything the run did not resolve.
  // Named by alignment when synthesis declined to name it. "Verified research
  // findings" fits every matter equally, which is what makes it useless as a
  // title: on a Delaware veil-piercing run it was the heading on the memo and
  // on the .docx, while the plan had already produced a real name for the
  // matter and was using it in the sidebar. Alignment writes matterTitle for
  // exactly this purpose, in the same call that builds the plan, so it costs
  // nothing to prefer it here.
  const shellTitle = matterTitle?.trim() || "Verified research findings";
  const base = memo ?? { title: shellTitle, paragraphs: [] };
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
/** At most this many leads are named. A list nobody reads discloses nothing. */
const MAX_NAMED_LEADS = 6;
/** And no single lead may run away with the paragraph. */
const MAX_LEAD_LABEL = 90;

/**
 * How one lead is written so a lawyer can actually go and find it.
 *
 * Measured on a live Texas run, the raw provider fields gave three bad labels
 * in five: two bare reporter cites with no case name ("574 S.W.2d 65"), and one
 * 300-character caption listing every party, next friend and d/b/a, which alone
 * was longer than the sentence containing it.
 *
 * So: name and citation together when both exist, because either alone is a
 * worse lead than the pair; and a cap, trimmed at a word boundary, because a
 * disclosure nobody finishes reading is not a disclosure.
 */
function leadLabel(lead: { citation?: string; title?: string }): string {
  const citation = (lead.citation ?? "").trim();
  const title = (lead.title ?? "").trim();
  // A citation that already carries the case name needs no help.
  const combined = citation && title && !citation.toLowerCase().includes(title.toLowerCase().slice(0, 12))
    ? `${title}, ${citation}`
    : citation || title;
  if (combined.length <= MAX_LEAD_LABEL) return combined;
  const cut = combined.slice(0, MAX_LEAD_LABEL);
  const boundary = cut.lastIndexOf(" ");
  return `${(boundary > 40 ? cut.slice(0, boundary) : cut).replace(/[,;:\s]+$/, "")}…`;
}

/**
 * Authority this run found, could not afford to read, and must not hide.
 *
 * The engine's existing disclosures all answer "we looked and found nothing".
 * This answers a different and, until now, silent case: we looked, we FOUND
 * something, and a provider ceiling stopped us reading it. Saying nothing lets
 * a lawyer read the memo as the whole of the available law when the run itself
 * knows otherwise.
 *
 * Every name here came back from the provider as a record of its own — its
 * document id, case name and citation. Nothing is lifted out of the text of
 * another opinion: a citation seen inside a decision has not been confirmed to
 * exist as cited, and a memo is the last place to print one that has not.
 *
 * The wording names the ceiling that actually ran out rather than saying "MVP",
 * so it stays true on a larger plan instead of quietly becoming a lie.
 */
function budgetDeferredDisclosures(graph: CitationGraphReceipt | undefined): MemoProposition[] {
  if (!graph) return [];
  const leads = graph.deferred ?? [];
  const named = leads
    .filter((lead) => leadLabel(lead).length > 0)
    .slice(0, MAX_NAMED_LEADS);
  const unexpanded = graph.seedsNotExpanded ?? 0;
  if (leads.length === 0 && unexpanded === 0) return [];

  const out: MemoProposition[] = [];
  if (named.length > 0) {
    const list = named
      .map((lead) => {
        const label = leadLabel(lead);
        // Which direction the citation runs is the difference between a later
        // decision applying the authority read here and one it relied on.
        return lead.relation === "cited-by" ? `${label} (cites authority read here)` : label;
      })
      .join("; ");
    const unnamed = leads.length - named.length;
    out.push({
      text:
        `Research budget limitation in this run: ${leads.length} further ${leads.length === 1 ? "authority was" : "authorities were"} ` +
        `identified through the citations of the decisions read here and could not be retrieved, because this run reached its CourtListener ` +
        `call allowance. ${named.length === 1 ? "It is" : "They are"}: ${list}` +
        `${unnamed > 0 ? `, and ${unnamed} more not named here` : ""}. ` +
        `These are leads, not authority: their text was not retrieved, none was verified, and nothing stated above rests on any of them. ` +
        `A lawyer should read them directly before relying on them. This is a limit of the current plan, not a finding about the law.`,
      sourceIds: [],
      propositionKind: "uncertainty",
    });
  } else if (leads.length > 0) {
    out.push({
      text:
        `Research budget limitation in this run: ${leads.length} further ${leads.length === 1 ? "authority" : "authorities"} cited by the ` +
        `decisions read here ${leads.length === 1 ? "was" : "were"} identified and could not be retrieved within this run's CourtListener call ` +
        `allowance, and the provider returned too little detail to name ${leads.length === 1 ? "it" : "them"}. ` +
        `Treat the analysis as narrower than the available law, not as the whole of it.`,
      sourceIds: [],
      propositionKind: "uncertainty",
    });
  }
  if (unexpanded > 0) {
    out.push({
      text:
        `Research budget limitation in this run: ${unexpanded} further retrieved ${unexpanded === 1 ? "authority was" : "authorities were"} ` +
        `eligible to have ${unexpanded === 1 ? "its" : "their"} citations followed and ${unexpanded === 1 ? "was" : "were"} not, because this ` +
        `run's citation-following budget was already spent. Later decisions applying or distinguishing them were therefore not searched for.`,
      sourceIds: [],
      propositionKind: "uncertainty",
    });
  }
  return out;
}

export function appendCoverageDisclosures(
  memo: Memo | undefined | null,
  coverage: readonly IssueCoverage[],
  sweeps: readonly Sweep[],
  answeredIssueIds?: ReadonlySet<string>,
  forum?: string,
  citationGraph?: CitationGraphReceipt,
  matterTitle?: string,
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

  limitations.push(...budgetDeferredDisclosures(citationGraph));

  if (limitations.length === 0) return memo ?? undefined;
  // A provider failure can leave no verified legal proposition at all. That
  // must still render a lawyer-facing research-status note: otherwise the UI
  // has no place to show the repository failure or the mandatory final caveat.
  // The shell deliberately contains no substantive proposition and no source
  // ids, so it cannot convert missing evidence into asserted law.
  // Same reasoning as the shell in appendMissingVerifiedFindings: a status-only
  // memo still concerns a specific matter, and alignment has already named it.
  const base = memo ?? {
    title: matterTitle?.trim() || "Research status and unresolved issues",
    paragraphs: [],
  };
  return { ...base, paragraphs: [...base.paragraphs, limitations] };
}
