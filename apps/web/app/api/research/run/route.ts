import { emptyRun, gatherEvidence, selectEvidenceForSynthesis, synthesise } from "@getech/research/engine";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { verifyFindings, verifyMemo } from "@getech/research/verify";
import { applyPropositionVerification, assessPropositionCoverage } from "@getech/research/proposition-coverage";
import { retainSupportedFindings, verifyPropositionSupport } from "@getech/research/proposition-verifier";
import { appendCoverageDisclosures, appendMissingVerifiedFindings } from "@getech/research/coverage-disclosure";
import { splitByUsableText } from "@getech/research/evidence";
import { rerankSources } from "@getech/research/rerank";
import { PROBLEMS, STATUS_FOR, problemFromError } from "@getech/research/problems";
import { guardPaidResearch, guardResearchRequest } from "@getech/research/guard";
import { keepEvidence, takeEvidence } from "@getech/research/evidence-cache";
import { isDegraded, withImpliedJurisdictions } from "@getech/research/types";
import type { Finding, Jurisdiction, OutputStructure, ResearchProblem, ResearchRun } from "@getech/research/types";
import { requireApiSession } from "@/lib/auth/session";
import { recordPilotEvent, recordResearchRun } from "@/lib/pilot/usage";
import { validateAlignmentPlan } from "@getech/research/alignment/validate";
import type { AlignmentPlan } from "@getech/research/alignment/types";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";
import { attachmentContext, loadAttachments } from "@/lib/research/attachments";
import { PILOT_JURISDICTIONS } from "@/lib/research/pilot-jurisdictions";
import { recordResearchReceipt } from "@getech/research/index/receipt";
import { localResearchWithoutDatabase } from "@/lib/research/local-development";
import { verifyAlignmentApproval } from "@/lib/research/alignment-approval";
import { researchDelivery } from "@getech/research/delivery";

export const dynamic = "force-dynamic";
// A survey across seven repositories, up to 16 full-document fetches, and a
// streamed brief over a much larger evidence block does not fit in two minutes.
export const maxDuration = 300;

async function saveReceipt(input: Parameters<typeof recordResearchReceipt>[0]): Promise<{ id?: string; limitations: string[] }> {
  if (localResearchWithoutDatabase()) return { limitations: ["Local development preview: no durable receipt or authority text was saved."] };
  return recordResearchReceipt(input);
}

/**
 * Ceiling on what the model reads. Retrieval can legitimately return dozens of
 * usable sources; sending all of them is unbounded cost and a diluted prompt.
 * Sources arrive ordered by relevance, so this cuts the tail, not the answer.
 *
 * The two ceilings were previously 20 and 60,000, and the WRONG one bound: a
 * measured sweep produced 30 usable sources totalling ~16,500 characters, so
 * the source cap discarded ten usable authorities while three quarters of the
 * character budget went unspent. The character budget should be what bites —
 * it is the one that actually tracks prompt size.
 */
const MAX_EVIDENCE_SOURCES = 40;
const MAX_EVIDENCE_CHARS = 120_000;
const MAX_QUESTION_CHARS = 120_000;

/**
 * Escalation ladder, in sources shown to the model, when it reports the
 * evidence insufficient.
 *
 * THE STEP SIZES ARE MEASURED, NOT CHOSEN. On a 40-query labelled set, semantic
 * recall was FLAT at 85% from depth 10 through depth 40, then 90% at 80, 95% at
 * 150 and 98% at 300. So the intuitive "show five more, then five more" buys
 * nothing at all — the missing authority is not just outside the window, it is
 * far outside it. Escalation has to jump, or it is theatre.
 *
 * Bounded at two extra attempts because each one is another paid synthesis over
 * a larger prompt, and because a third failure is a retrieval problem that more
 * of the same evidence will not fix.
 */
const ESCALATION_SOURCES = [120, 300];

type Body = {
  question?: unknown;
  jurisdictions?: unknown;
  dryRun?: unknown;
  /** A receipt from this question's survey, so the brief need not re-sweep. */
  runToken?: unknown;
  alignment?: unknown;
  attachmentIds?: unknown;
  outputStructure?: unknown;
  approvalToken?: unknown;
};

function propositionBrief(question: string, plan: AlignmentPlan | null): string {
  if (!plan) return question;
  const issues = plan.proposedIssues
    .map((issue) => issue.question.trim())
    .filter(Boolean)
    .slice(0, 12);
  const facts = [...plan.suppliedFacts, ...plan.assumptions]
    .filter((fact) => fact.material)
    .map((fact) => fact.text)
    .slice(0, 16);
  return [
    question,
    `Confirmed understanding: ${plan.understanding}`,
    `Confirmed governing systems: ${plan.governingSystems.join(", ")}`,
    plan.forum ? `Confirmed forum: ${plan.forum}` : "",
    issues.length ? `Research propositions:\n- ${issues.join("\n- ")}` : "",
    facts.length ? `Material facts and assumptions to test:\n- ${facts.join("\n- ")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 8_000);
}

function fail(problem: ResearchProblem): Response {
  return Response.json({ problem, error: problem.detail }, { status: STATUS_FOR[problem.code] });
}

/** A completed run that carries a precondition rather than an answer. */
function halt(run: ResearchRun, problem: ResearchProblem, t0: number): Response {
  // Evidence gaps are research outcomes. Authentication, billing and unexpected
  // failures retain their error behavior; no evidence never becomes invented law.
  const evidenceGap = problem.code === "no_evidence" || problem.code === "thin_evidence";
  run.problem = evidenceGap ? undefined : problem;
  run.insufficient = true;
  run.insufficientReason = problem.detail;
  run.ms = Date.now() - t0;
  if (evidenceGap) {
    run.memo = appendCoverageDisclosures({ title: "Research summary", paragraphs: [[{
      text: "No verified legal answer could be produced from the available source text. This report records the research limits; it offers no legal conclusion.",
      sourceIds: [], propositionKind: "uncertainty",
    }]] }, run.retrieval?.issueCoverage ?? [], run.sweeps, new Set());
    run.delivery = researchDelivery(run);
  }
  return Response.json(run, { status: STATUS_FOR[problem.code] });
}

export async function POST(req: Request): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  const pilotSession = process.env.PILOT_AUTH_ENABLED === "true" ? await requireApiSession() : null;
  if (pilotSession instanceof Response) return pilotSession;
  if (pilotSession && !pilotSession.legalEnabled) return Response.json({ error: "Legal is not enabled." }, { status: 403 });
  let body: Body;
  try {
    body = await readJsonBody<Body>(req, 1024 * 1024);
  } catch (error) {
    const detail =
      error instanceof RequestBodyError ? error.message : "The request body was not valid JSON.";
    const problem = PROBLEMS.invalidQuestion(detail);
    return Response.json(
      { problem, error: problem.detail },
      { status: error instanceof RequestBodyError ? error.status : STATUS_FOR[problem.code] },
    );
  }

  // Parse and validate before any repository traffic or paid-budget accounting.
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const outputStructure: OutputStructure =
    body.outputStructure === "irac" || body.outputStructure === "ilac" ? body.outputStructure : "creac";
  if (question.length < 12 || question.length > MAX_QUESTION_CHARS) {
    return fail(
      PROBLEMS.invalidQuestion(
        question.length < 12
          ? "That is too short to search on — a few more words will find the right authority."
          : `That exceeds the ${MAX_QUESTION_CHARS.toLocaleString()}-character research input capacity.`,
      ),
    );
  }
  let alignment: AlignmentPlan | null = null;
  if (body.alignment !== undefined) {
    try {
      alignment = validateAlignmentPlan(body.alignment);
    } catch {
      return fail(PROBLEMS.invalidQuestion("The confirmed research plan was not valid."));
    }
  }
  if (process.env.RESEARCH_ALIGNMENT_ENABLED === "true" && !alignment) {
    return fail(PROBLEMS.invalidQuestion("Review and approve a research plan before research begins."));
  }
  if (alignment?.ambiguities.some((item) => item.blocking)) {
    return fail(PROBLEMS.invalidQuestion("Answer the remaining material question before research begins."));
  }
  if (alignment && !verifyAlignmentApproval(body.approvalToken, alignment, question, {
    workspaceId: pilotSession?.workspaceId,
    userId: pilotSession?.userId,
  })) {
    return fail({
      code: "invalid_question",
      title: "The research plan needs fresh approval",
      detail: "The plan changed or its approval expired, so research has not started.",
      remedy: "Review the latest plan and reply “Yes, continue.”",
      retryable: false,
    });
  }
  let attachments = [];
  try {
    attachments = pilotSession ? await loadAttachments(pilotSession, body.attachmentIds) : [];
  } catch (error) {
    return fail(PROBLEMS.invalidQuestion(error instanceof Error ? error.message : "An attachment is unavailable."));
  }
  const attachedMaterial = attachmentContext(attachments);
  const researchBrief = [propositionBrief(question, alignment), attachedMaterial].filter(Boolean).join("\n\n");

  // The external pilot is US-only. Filter again at the API boundary so a
  // crafted request cannot reach an internal UK or Canadian adapter.
  const requested = Array.isArray(body.jurisdictions)
    ? body.jurisdictions
    : PILOT_JURISDICTIONS;
  if (requested.length === 0 || !requested.every((jurisdiction) => PILOT_JURISDICTIONS.includes(jurisdiction as Jurisdiction))) {
    return fail(PROBLEMS.invalidQuestion("The current pilot supports United States law only. UK and Canadian research is coming soon."));
  }
  const chosen: Jurisdiction[] = PILOT_JURISDICTIONS.filter((jurisdiction) => requested.includes(jurisdiction));
  const jurisdictions = withImpliedJurisdictions(chosen);
  if (jurisdictions.length === 0) {
    return fail(
      PROBLEMS.invalidQuestion(
        "The current pilot supports United States law only. UK and Canadian research is coming soon.",
      ),
    );
  }

  // Invalid requests must not decrement the shared paid budget.
  const verdict = guardResearchRequest(req, {
    authenticated: Boolean(pilotSession),
  });
  if (!verdict.ok) {
    return Response.json(
      {
        problem: {
          code: "rate_limited",
          title: verdict.title,
          detail: verdict.detail,
          remedy: verdict.retryAfter
            ? `Try again in about ${verdict.retryAfter} seconds.`
            : "Try again later.",
          retryable: true,
        } satisfies ResearchProblem,
        error: verdict.detail,
      },
      {
        status: verdict.status,
        headers: verdict.retryAfter ? { "retry-after": String(verdict.retryAfter) } : undefined,
      },
    );
  }

  const t0 = Date.now();
  const run = emptyRun(question, jurisdictions);
  run.outputStructure = outputStructure;

  // A memo continuation presents the survey's opaque receipt. Redeeming a
  // valid receipt continues the same user-visible research run, so it must not
  // consume the daily allowance twice. An absent, expired or forged receipt
  // produces `null` and is treated as a genuinely new run below.
  const evidenceScope = {
    schemaVersion: alignment?.schemaVersion ?? "alignment-v2",
    governingSystems: alignment?.governingSystems ?? [],
    forum: alignment?.forum ?? "",
    namedAuthorities: alignment?.namedAuthorities.map((a) => a.citation) ?? [],
    attachmentDigests: attachments.map((item) => item.digest),
  };
  const reusedEvidence =
    body.dryRun === true
      ? null
      : takeEvidence(body.runToken, researchBrief, jurisdictions, evidenceScope);

  if (pilotSession && reusedEvidence === null) {
    // Counted, not capped. The per-workspace daily limit is gone: CourtListener's
    // own live capacity is the constraint, and it is the only one that can see
    // what the shared token has already spent. See lib/pilot/usage.ts.
    const usage = await recordResearchRun(pilotSession);
    await recordPilotEvent(pilotSession, "research.run", "started", { used: usage.used, dryRun: body.dryRun === true });
  } else if (pilotSession) {
    await recordPilotEvent(pilotSession, "research.run", "continued", { evidenceReused: true });
  }

  try {
    // A brief may present the receipt its survey was given, in which case the
    // evidence is reused instead of re-gathered. The receipt was minted here and
    // is checked against this question, so the client can present it but cannot
    // influence what it contains — see evidence-cache.ts for why that matters.
    // What the evidence is evidence OF, beyond the words of the question. The
    // lawyer can change both at the confirm step, and either one changes what
    // gets retrieved — so both bind the receipt.
    const { sweeps, sources, retrieval } =
      reusedEvidence ??
      (await gatherEvidence(
        question,
        jurisdictions,
        req.signal,
        alignment?.proposedIssues ?? [],
        {
          governingSystems: alignment?.governingSystems,
          namedAuthorities: alignment?.namedAuthorities,
          forum: alignment?.forum,
        },
      ));
    run.sweeps = sweeps;
    run.sources = sources;
    run.retrieval = retrieval;
    run.evidenceReused = reusedEvidence !== null || undefined;

    if (sources.length === 0) {
      // Name the repositories that did not answer properly. An empty result is
      // only a statement about the law when the search was actually complete.
      const degraded = sweeps.filter(isDegraded).map((s) => s.label);
      return halt(run, PROBLEMS.noEvidence(jurisdictions, degraded), t0);
    }

    // Apply to surveys too: a metadata-only survey must carry the same honest
    // summary as a drafting request, rather than an empty legacy memo state.
    const { substantive } = splitByUsableText(sources);
    if (substantive.length === 0) {
      return halt(run, PROBLEMS.thinEvidence(0, sources.length), t0);
    }

    // Evidence-only mode: exercise the sweeps without spending a model call, and
    // hand back a receipt so the brief does not have to sweep it all again.
    if (body.dryRun === true) {
      run.insufficient = true;
      run.insufficientReason = "Dry run — evidence gathered, synthesis skipped.";
      run.runToken = keepEvidence(
        researchBrief,
        jurisdictions,
        { sweeps, sources, retrieval },
        evidenceScope,
      );
      const receipt = await saveReceipt({
        question: researchBrief,
        plan: evidenceScope,
        asOfDate: alignment?.asOfDate,
        sources,
        issueCoverage: retrieval.issueCoverage ?? [],
        retrievalSource: "live",
      });
      run.durableReceiptId = receipt.id;
      run.durableReceiptLimitations = receipt.limitations.length ? receipt.limitations : undefined;
      run.ms = Date.now() - t0;
      return Response.json(run);
    }

    // The caller hung up. Everything past here costs money, so stop before it
    // does — the client aborting used to close the browser's request and leave
    // the model call running and billing anyway.
    if (req.signal.aborted) return new Response(null, { status: 499 });

    // GUARDRAIL: never pay for a brief the evidence cannot support. Retrieval
    // has already fetched full text where it could; if what survives is still
    // titles, a brief would be the model filling gaps, which is the one thing
    // this product exists not to do.
    // One primary provision can answer a narrow question. Proposition support,
    // not a source-count threshold, decides what the user can be handed.

    // RERANK BEFORE SELECTING. Selection honours the order it is handed —
    // "sources arrive ordered by relevance" — so the quality of that order is
    // the quality of the brief. Retrieval orders by embedding distance, which
    // cannot read a scope clause: measured, it ranked California's COMMERCIAL
    // deposit section above the residential one on a residential question,
    // because "other than residential property" embeds close to "residential".
    // A cross-encoder reads question and authority together and fixes that
    // (hit@1 35% -> 55% on a 40-query labelled set).
    //
    // It only REORDERS. Nothing is dropped, so a candidate the reranker
    // dislikes is still reachable by escalation below — which matters, because
    // the same measurement showed hit@10 slipping 85% -> 80%. The reranker is
    // confident and sometimes confidently wrong.
    const reranked = await rerankSources(researchBrief, substantive, req.signal);

    // Only substantive sources are worth spending tokens on, but the closed
    // universe stays the FULL set — the verifier must still recognise any id
    // the model cites, including one it saw only as a title.
    let evidence = selectEvidenceForSynthesis(
      reranked.sources,
      retrieval.issueCoverage ?? [],
      MAX_EVIDENCE_SOURCES,
      MAX_EVIDENCE_CHARS,
    );

    const paidVerdict = guardPaidResearch(req);
    if (!paidVerdict.ok) {
      return Response.json(
        {
          problem: {
            code: "rate_limited",
            title: paidVerdict.title,
            detail: paidVerdict.detail,
            remedy: paidVerdict.retryAfter
              ? `Try again in about ${paidVerdict.retryAfter} seconds.`
              : "Try again later.",
            retryable: true,
          } satisfies ResearchProblem,
          error: paidVerdict.detail,
        },
        {
          status: paidVerdict.status,
          headers: paidVerdict.retryAfter
            ? { "retry-after": String(paidVerdict.retryAfter) }
            : undefined,
        },
      );
    }

    let synthesis = await synthesise(
      researchBrief,
      evidence,
      req.signal,
      retrieval.issueCoverage ?? [],
      outputStructure,
    );

    // ESCALATION. `insufficient` was already an honest answer the model could
    // give — and nothing consumed it. The brief was returned thin even when the
    // governing authority sat just outside the window that was shown.
    //
    // Measured: 85% of correct authorities are inside the top 10 and the figure
    // does not move again until depth 80. So when the model says the evidence
    // will not carry an answer, the response is to widen HARD, not to nudge.
    //
    // Retrieval is NOT re-run: everything here was already fetched, so this
    // costs one more synthesis over a bigger prompt and no extra crawling. The
    // ladder stops as soon as the model is satisfied, and stops regardless
    // after ESCALATION_SOURCES is exhausted — a third failure means the
    // authority was never retrieved, which more of the same cannot fix.
    for (const widerLimit of ESCALATION_SOURCES) {
      if (!synthesis.insufficient || synthesis.refused) break;
      if (req.signal.aborted) break;
      // Nothing further to show: the last selection already held everything.
      if (evidence.length >= reranked.sources.length) break;

      const widerEvidence = selectEvidenceForSynthesis(
        reranked.sources,
        retrieval.issueCoverage ?? [],
        widerLimit,
        MAX_EVIDENCE_CHARS,
      );
      if (widerEvidence.length <= evidence.length) break;

      const retry = await synthesise(
        researchBrief,
        widerEvidence,
        req.signal,
        retrieval.issueCoverage ?? [],
        outputStructure,
      );
      // Keep the wider attempt only if it actually answered. A second
      // "insufficient" is not an improvement worth carrying forward, and the
      // first answer's reason is the more precise one.
      if (!retry.insufficient) {
        synthesis = retry;
        evidence = widerEvidence;
        break;
      }
    }
    const degradedProviders = sweeps.filter(isDegraded).map((sweep) => sweep.label);
    run.insufficient = synthesis.insufficient || degradedProviders.length > 0;
    run.insufficientReason = [
      degradedProviders.length > 0
        ? `Retrieval was incomplete because these repositories did not answer cleanly: ${degradedProviders.join(", ")}. Do not infer that missing authority does not exist.`
        : "",
      synthesis.insufficientReason ?? "",
    ].filter(Boolean).join(" ") || undefined;
    run.refused = synthesis.refused || undefined;

    const { findings, verification } = await verifyFindings(synthesis.findings, sources);
    const memoCheck = verifyMemo(synthesis.memo, sources);
    const memoPropositions = memoCheck.memo?.paragraphs.flat() ?? [];
    const memoAsFindings: Finding[] = memoPropositions.map((proposition) => ({
      ...proposition,
      adverse: proposition.propositionKind === "adverse-authority",
    }));
    const propositionVerification = await verifyPropositionSupport(
      [...findings, ...memoAsFindings], sources, researchBrief, req.signal,
    );
    const findingChecks = propositionVerification.checks.filter((check) => check.index < findings.length);
    const retained = retainSupportedFindings(findings, findingChecks, propositionVerification.ran);
    run.findings = retained.findings;
    const supportedMemoIndexes = new Set(
      propositionVerification.checks
        .filter((check) => check.index >= findings.length && check.supported)
        .map((check) => check.index - findings.length),
    );
    let memoIndex = 0;
    const memoParagraphs = (memoCheck.memo?.paragraphs ?? [])
      .map((paragraph) => paragraph.filter(() => supportedMemoIndexes.has(memoIndex++)))
      .filter((paragraph) => paragraph.length > 0);
    const verifiedMemo = memoCheck.memo && memoParagraphs.length > 0
      ? { ...memoCheck.memo, paragraphs: memoParagraphs }
      : undefined;
    // Never let rejected model memo prose suppress separately verified findings.
    // Retain only the draft title in this fallback; its unverified paragraphs do
    // not re-enter the response.
    const backfillBase = verifiedMemo ?? (synthesis.memo ? { ...synthesis.memo, paragraphs: [] } : undefined);
    const completeMemo = appendMissingVerifiedFindings(backfillBase, retained.findings, alignment?.matterTitle);
    const answeredIssueIds = new Set([
      ...retained.findings.map((finding) => finding.issueId).filter((id): id is string => Boolean(id)),
      ...(completeMemo?.paragraphs.flat().map((proposition) => proposition.issueId).filter((id): id is string => Boolean(id)) ?? []),
    ]);
    run.memo = appendCoverageDisclosures(
      completeMemo,
      retrieval.issueCoverage ?? [],
      sweeps,
      answeredIssueIds,
      evidenceScope.forum,
      // Authority the run identified and could not afford to read. Disclosed
      // rather than dropped: the alternative is a memo that reads as the whole
      // of the available law while the run knows it is not.
      retrieval.citationGraph,
      alignment?.matterTitle,
    );
    const memoEntailmentDropped = memoPropositions
      .map((proposition, index) => ({
        proposition,
        check: propositionVerification.checks.find((check) => check.index === findings.length + index),
      }))
      .filter(({ check }) => !propositionVerification.ran || !check?.supported)
      .map(({ proposition, check }) => ({
        text: proposition.text,
        reason: propositionVerification.ran
          ? check?.reason || "Independent proposition verification returned no verdict."
          : "Independent proposition verification was unavailable.",
      }));
    if (run.retrieval) {
      const structural = assessPropositionCoverage(findings, run.retrieval.issueCoverage ?? []);
      run.retrieval.propositionCoverage = applyPropositionVerification(
        structural,
        findings,
        findingChecks,
        propositionVerification.ran,
      );
      const unverifiedIssues = run.retrieval.propositionCoverage
        .filter((coverage) => coverage.state !== "verified")
        .map((coverage) => coverage.issueId);
      if (unverifiedIssues.length > 0) {
        run.insufficient = true;
        run.insufficientReason = [
          run.insufficientReason ?? "",
          `Independent proposition verification is incomplete for: ${unverifiedIssues.join(", ")}.`,
        ].filter(Boolean).join(" ");
      }
    }

    // The memo is verified against the same closed universe. Its discards join
    // the same ledger — a dropped assertion is a dropped assertion.
    run.verification = {
      ...verification,
      kept: retained.findings.length,
      dropped: [...verification.dropped, ...memoCheck.dropped, ...retained.dropped, ...memoEntailmentDropped],
      propositionVerification: propositionVerification.ran ? "model" : "unavailable",
      propositionChecks: findingChecks,
      propositionVerifierModel: propositionVerification.model,
      citationScanDetail: [verification.citationScanDetail, propositionVerification.ran ? "" : propositionVerification.detail]
        .filter(Boolean)
        .join(" ") || undefined,
    };

    const entailmentDropCount = retained.dropped.length + memoEntailmentDropped.length;
    if (entailmentDropCount > 0) {
      run.insufficient = true;
      run.insufficientReason = [
        run.insufficientReason ?? "",
        `${entailmentDropCount} draft proposition${entailmentDropCount === 1 ? " was" : "s were"} withheld because independent verification did not support ${entailmentDropCount === 1 ? "it" : "them"}. This limitation does not mean contrary or additional authority does not exist.`,
      ].filter(Boolean).join(" ");
    }

    if (run.findings.length === 0 && !completeMemo?.paragraphs.some(paragraph => paragraph.some(proposition => proposition.sourceIds.length > 0)) && !run.insufficient) {
      run.insufficient = true;
      run.insufficientReason =
        "Every draft finding failed citation verification — nothing survives, so nothing is asserted.";
    }

    // Persist only after the winning synthesis attempt is known, so the
    // receipt records both the full candidate universe and the exact ordered
    // subset actually shown to the model. The transaction is all-or-nothing;
    // a legal conclusion without a durable receipt is a release failure.
    const receipt = await saveReceipt({
      question: researchBrief,
      plan: evidenceScope,
      asOfDate: alignment?.asOfDate,
      sources,
      issueCoverage: retrieval.issueCoverage ?? [],
      retrievalSource: reusedEvidence ? "revalidated-cache" : "live",
      selectedSourceIds: evidence.map((source) => source.id),
    });
    run.durableReceiptId = receipt.id;
    run.durableReceiptLimitations = receipt.limitations.length ? receipt.limitations : undefined;

    run.delivery = researchDelivery(run);

    run.ms = Date.now() - t0;
    if (pilotSession) await recordPilotEvent(pilotSession, "research.run", "completed", { durationMs: run.ms, sources: run.sources.length, findings: run.findings.length });
    return Response.json(run);
  } catch (err) {
    const problem = problemFromError(err);
    if (pilotSession) await recordPilotEvent(pilotSession, "research.run", "failed", { code: problem.code });
    // The sweeps already ran and cost nothing — hand them back with the
    // problem, so a failed brief never throws away free evidence.
    if (run.sources.length > 0) return halt(run, problem, t0);
    return fail(problem);
  }
}
