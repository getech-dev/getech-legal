import { createAlignmentPlan } from "@getech/research/alignment/openai";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { guardPaidResearch, guardResearchRequest } from "@getech/research/guard";
import { requireApiSession } from "@/lib/auth/session";
import { recordPilotEvent } from "@/lib/pilot/usage";
import {
  withImpliedJurisdictions,
  type Jurisdiction,
} from "@getech/research/types";
import { AlignmentSafetyError } from "@getech/research/alignment/safety";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";
import { attachmentContext, loadAttachments } from "@/lib/research/attachments";
import { isPilotJurisdiction } from "@/lib/research/pilot-jurisdictions";
import { validateAlignmentPlan } from "@getech/research/alignment/validate";
import type { AlignmentAction, AlignmentPlan, ResearchConversationMessage } from "@getech/research/alignment/types";
import { issueAlignmentApproval } from "@/lib/research/alignment-approval";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_INSTRUCTION_CHARS = 120_000;
const MAX_ALIGNED_CONTEXT_CHARS = 180_000;

type Body = {
  instruction?: unknown;
  jurisdictions?: unknown;
  attachmentIds?: unknown;
  conversation?: unknown;
  priorPlan?: unknown;
};

function boundedConversation(value: unknown): ResearchConversationMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-20).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    if ((raw.role !== "user" && raw.role !== "assistant") || typeof raw.text !== "string") return [];
    const text = raw.text.trim().slice(0, 4_000);
    return text ? [{ id: typeof raw.id === "string" ? raw.id.slice(0, 100) : crypto.randomUUID(), role: raw.role, text }] : [];
  });
}

function actionFor(plan: AlignmentPlan): AlignmentAction {
  if (plan.ambiguities.some((item) => item.blocking)) return "clarify";
  return plan.recommendation === "proceed" ? "ready" : "confirm";
}

function assistantMessage(plan: AlignmentPlan, action: AlignmentAction): string {
  if (action === "clarify") {
    const item = plan.ambiguities.find((ambiguity) => ambiguity.blocking)!;
    return `${plan.understanding}\n\n${item.question}${item.whyItMatters ? ` ${item.whyItMatters}` : ""}`;
  }
  const count = plan.proposedIssues.length;
  const lead = action === "ready" ? "I have enough to research this responsibly." : "I have a workable research plan, with the assumptions shown below.";
  return `${plan.understanding}\n\n${lead} I’ll investigate ${count} material ${count === 1 ? "issue" : "issues"}. Would you like me to begin?`;
}

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

function alignmentFailureCategory(error: unknown): "timeout" | "upstream" | "invalid" | "cancelled" {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "AbortError") return "cancelled";
  if (name === "TimeoutError" || /timed?\s*out/i.test(message)) return "timeout";
  if (/\b(?:429|500|502|503|504)\b|rate limit|overloaded|temporarily unavailable|fetch failed|network|connection/i.test(message)) return "upstream";
  return "invalid";
}

async function auditAlignment(
  session: Awaited<ReturnType<typeof requireApiSession>> | null,
  outcome: string,
  metadata: Record<string, string | number | boolean> = {},
): Promise<void> {
  if (!session || session instanceof Response) return;
  try {
    await recordPilotEvent(session, "research.alignment", outcome, metadata);
  } catch {
    // Audit availability must not turn a recoverable alignment request into a
    // user-visible failure. Service monitoring covers database health.
  }
}

export async function POST(request: Request): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  if (process.env.RESEARCH_ALIGNMENT_ENABLED !== "true") {
    return jsonError("Research alignment is not enabled.", 404);
  }
  const pilotSession = process.env.PILOT_AUTH_ENABLED === "true" ? await requireApiSession() : null;
  if (pilotSession instanceof Response) return pilotSession;
  if (pilotSession && !pilotSession.legalEnabled) return jsonError("Legal is not enabled.", 403);

  let body: Body;
  try {
    body = await readJsonBody<Body>(request, 1024 * 1024);
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    return jsonError("The request body was not valid JSON.", 400);
  }

  const userInstruction =
    typeof body.instruction === "string" ? body.instruction.trim() : "";
  if (userInstruction.length < 12) {
    return jsonError("Add enough detail for the system to understand the matter.", 400);
  }
  await auditAlignment(pilotSession, "started");
  if (userInstruction.length > MAX_INSTRUCTION_CHARS) {
    return jsonError(
      `The instruction exceeds ${MAX_INSTRUCTION_CHARS.toLocaleString()} characters. Upload long material through the document or transcript workflow.`,
      413,
    );
  }

  let attachments = [];
  try {
    attachments = pilotSession ? await loadAttachments(pilotSession, body.attachmentIds) : [];
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "An attachment is unavailable.", 422);
  }
  const context = attachmentContext(attachments);
  const instruction = context ? `${userInstruction}\n\n${context}` : userInstruction;
  if (instruction.length > MAX_ALIGNED_CONTEXT_CHARS) {
    return jsonError("The question and attached material exceed the alignment capacity. Attach fewer or shorter documents.", 413);
  }

  const rawJurisdictions = Array.isArray(body.jurisdictions) ? body.jurisdictions : [];
  if (rawJurisdictions.length === 0 || !rawJurisdictions.every(isPilotJurisdiction)) {
    return jsonError("The current pilot supports United States law only. UK and Canadian research is coming soon.", 400);
  }
  const requested: Jurisdiction[] = rawJurisdictions;
  // The external pilot is US-only even though the internal engine keeps its
  // other jurisdiction adapters available for development certification.
  const jurisdictions = withImpliedJurisdictions([...new Set(requested)]);

  const verdict = guardResearchRequest(request, {
    authenticated: Boolean(pilotSession),
  });
  if (!verdict.ok) {
    return Response.json(
      { error: verdict.detail },
      {
        status: verdict.status,
        headers: verdict.retryAfter
          ? { "Retry-After": String(verdict.retryAfter) }
          : undefined,
      },
    );
  }

  const paidVerdict = guardPaidResearch(request);
  if (!paidVerdict.ok) {
    return Response.json(
      { error: paidVerdict.detail },
      {
        status: paidVerdict.status,
        headers: paidVerdict.retryAfter
          ? { "Retry-After": String(paidVerdict.retryAfter) }
          : undefined,
      },
    );
  }

  const startedAt = Date.now();
  let attempts = 0;
  let lastError: unknown;
  while (attempts < 2) {
    attempts += 1;
    try {
      const priorPlan = body.priorPlan === undefined ? undefined : validateAlignmentPlan(body.priorPlan);
      const conversation = boundedConversation(body.conversation);
      const result = await createAlignmentPlan({
        instruction,
        jurisdictions,
        asOfDate: new Date().toISOString().slice(0, 10),
        priorPlan,
        conversation: conversation.map(({ role, text }) => ({ role, text })),
      });
      // Sign the same JSON-safe plan shape that the browser will send back.
      // Model output can contain properties whose value is `undefined`; JSON
      // drops those properties, which previously made an otherwise unchanged
      // plan fail its approval digest on the next request.
      const approvedPlan = validateAlignmentPlan(JSON.parse(JSON.stringify(result.plan)));
      const action = actionFor(approvedPlan);
      const approvalToken = action === "clarify" ? undefined : issueAlignmentApproval(approvedPlan, userInstruction, {
        workspaceId: pilotSession?.workspaceId,
        userId: pilotSession?.userId,
      }) ?? undefined;
      if (action !== "clarify" && !approvalToken) return jsonError("Research approval is not configured.", 503);
      await auditAlignment(pilotSession, "completed", { attempts, durationMs: Date.now() - startedAt });
      return Response.json({ ...result, plan: approvedPlan, action, approvalToken, message: {
        id: crypto.randomUUID(), role: "assistant", text: assistantMessage(approvedPlan, action),
      } }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      lastError = error;
      const category = alignmentFailureCategory(error);
      const recoverableSafetyDraft = error instanceof AlignmentSafetyError && error.kind === "introduced-authority";
      if ((category !== "timeout" && category !== "upstream" && !recoverableSafetyDraft) || request.signal.aborted || attempts >= 2) break;
    }
  }

  const error = lastError;
  const category = alignmentFailureCategory(error);
  await auditAlignment(pilotSession, "failed", {
    category,
    attempts,
    durationMs: Date.now() - startedAt,
  });
  {
    const message = error instanceof Error ? error.message : "Alignment failed.";
    if (error instanceof AlignmentSafetyError) {
      return jsonError(
        error.kind === "unavailable"
          ? "The authority safety check was unavailable, so research did not start. Try again."
          : "The proposed plan appeared to add a legal authority you did not provide. Rephrase the matter or name the authority you want considered.",
        422,
      );
    }
    if (message.includes("OPENAI_API_KEY")) return jsonError(message, 503);
    if (category === "cancelled") return jsonError("Alignment was stopped.", 499);
    if (category === "timeout") {
      return jsonError("Understanding the matter took too long. Your text is safe here—please try again.", 504);
    }
    if (category === "upstream") {
      return jsonError("The research planner is temporarily unavailable. Your text is safe here—please try again.", 503);
    }
    return jsonError("The research brief could not be prepared. Try again.", 502);
  }
}
