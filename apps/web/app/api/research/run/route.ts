import { emptyRun, gatherEvidence, selectEvidenceForSynthesis, synthesise } from "@getech/research/engine";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { verifyFindings, verifyMemo } from "@getech/research/verify";
import { splitByUsableText } from "@getech/research/evidence";
import { PROBLEMS, STATUS_FOR, problemFromError } from "@getech/research/problems";
import { guardPaidResearch, guardResearchRequest } from "@getech/research/guard";
import { keepEvidence, takeEvidence } from "@getech/research/evidence-cache";
import { SELECTABLE_JURISDICTIONS, isDegraded, withImpliedJurisdictions } from "@getech/research/types";
import type { ResearchProblem, ResearchRun } from "@getech/research/types";
import { requireApiSession } from "@/lib/auth/session";
import { recordPilotEvent, reserveResearchRun } from "@/lib/pilot/usage";
import { validateAlignmentPlan } from "@getech/research/alignment/validate";
import type { AlignmentPlan } from "@getech/research/alignment/types";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";
import { attachmentContext, loadAttachments } from "@/lib/research/attachments";

export const dynamic = "force-dynamic";
// A survey across seven repositories, up to 16 full-document fetches, and a
// streamed brief over a much larger evidence block does not fit in two minutes.
export const maxDuration = 300;

/** A brief written on fewer than this many real passages is guesswork. */
const MIN_SOURCES_FOR_BRIEF = 2;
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

type Body = {
  question?: unknown;
  jurisdictions?: unknown;
  dryRun?: unknown;
  /** A receipt from this question's survey, so the brief need not re-sweep. */
  runToken?: unknown;
  alignment?: unknown;
  attachmentIds?: unknown;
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
  run.problem = problem;
  run.insufficient = true;
  run.insufficientReason = problem.detail;
  run.ms = Date.now() - t0;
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
    body = await readJsonBody<Body>(req, 65_536);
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
  if (question.length < 12 || question.length > 2_000) {
    return fail(
      PROBLEMS.invalidQuestion(
        question.length < 12
          ? "That is too short to search on — a few more words will find the right authority."
          : "That is longer than 2,000 characters. Ask the narrower question inside it.",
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
  let attachments = [];
  try {
    attachments = pilotSession ? await loadAttachments(pilotSession, body.attachmentIds) : [];
  } catch (error) {
    return fail(PROBLEMS.invalidQuestion(error instanceof Error ? error.message : "An attachment is unavailable."));
  }
  const attachedMaterial = attachmentContext(attachments);
  const researchBrief = [propositionBrief(question, alignment), attachedMaterial].filter(Boolean).join("\n\n");

  // Coming-soon jurisdictions are filtered out here rather than rejected: a
  // request naming one alongside others should still answer on the others.
  const requested = Array.isArray(body.jurisdictions)
    ? body.jurisdictions
    : SELECTABLE_JURISDICTIONS;
  const chosen = SELECTABLE_JURISDICTIONS.filter((j) => requested.includes(j));
  // Europe is not ticked, it is carried: a UK matter reaches Strasbourg because
  // the Convention is UK law. Expanded here so the sweep filter and the run
  // record the user reads are derived from the same set.
  const jurisdictions = withImpliedJurisdictions(chosen);
  if (jurisdictions.length === 0) {
    return fail(
      PROBLEMS.invalidQuestion(
        "No searchable jurisdiction was requested. Canada is not yet offered — its case-law coverage is too narrow to answer on.",
      ),
    );
  }

  if (pilotSession) {
    const usage = await reserveResearchRun(pilotSession);
    if (!usage.allowed) {
      await recordPilotEvent(pilotSession, "research.run", "daily_limit", { used: usage.used, limit: usage.limit });
      return Response.json(
        { error: `This pilot has reached today's ${usage.limit}-run research limit.` },
        { status: 429, headers: { "Retry-After": "3600" } },
      );
    }
    await recordPilotEvent(pilotSession, "research.run", "started", { used: usage.used, limit: usage.limit, dryRun: body.dryRun === true });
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

  try {
    // A brief may present the receipt its survey was given, in which case the
    // evidence is reused instead of re-gathered. The receipt was minted here and
    // is checked against this question, so the client can present it but cannot
    // influence what it contains — see evidence-cache.ts for why that matters.
    // What the evidence is evidence OF, beyond the words of the question. The
    // lawyer can change both at the confirm step, and either one changes what
    // gets retrieved — so both bind the receipt.
    const scope = {
      schemaVersion: alignment?.schemaVersion ?? "alignment-v2",
      governingSystems: alignment?.governingSystems ?? [],
      forum: alignment?.forum ?? "",
      namedAuthorities: alignment?.namedAuthorities.map((a) => a.citation) ?? [],
      attachmentDigests: attachments.map((item) => item.digest),
    };
    const reused =
      body.dryRun === true
        ? null
        : takeEvidence(body.runToken, researchBrief, jurisdictions, scope);
    const { sweeps, sources, retrieval } =
      reused ??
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
    run.evidenceReused = reused !== null || undefined;

    if (sources.length === 0) {
      // Name the repositories that did not answer properly. An empty result is
      // only a statement about the law when the search was actually complete.
      const degraded = sweeps.filter(isDegraded).map((s) => s.label);
      return halt(run, PROBLEMS.noEvidence(jurisdictions, degraded), t0);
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
        scope,
      );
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
    const { substantive } = splitByUsableText(sources);
    if (substantive.length < MIN_SOURCES_FOR_BRIEF) {
      return halt(run, PROBLEMS.thinEvidence(substantive.length, sources.length), t0);
    }

    // Only substantive sources are worth spending tokens on, but the closed
    // universe stays the FULL set — the verifier must still recognise any id
    // the model cites, including one it saw only as a title.
    const evidence = selectEvidenceForSynthesis(
      substantive,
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

    const synthesis = await synthesise(
      researchBrief,
      evidence,
      req.signal,
      retrieval.issueCoverage ?? [],
    );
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
    run.findings = findings;

    // The memo is verified against the same closed universe. Its discards join
    // the same ledger — a dropped assertion is a dropped assertion.
    const memoCheck = verifyMemo(synthesis.memo, sources);
    run.memo = memoCheck.memo;
    run.verification = {
      ...verification,
      dropped: [...verification.dropped, ...memoCheck.dropped],
    };

    if (findings.length === 0 && !run.insufficient) {
      run.insufficient = true;
      run.insufficientReason =
        "Every draft finding failed citation verification — nothing survives, so nothing is asserted.";
    }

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
