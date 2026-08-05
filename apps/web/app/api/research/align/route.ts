import { createAlignmentPlan } from "@getech/research/alignment/openai";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { guardPaidResearch, guardResearchRequest } from "@getech/research/guard";
import { requireApiSession } from "@/lib/auth/session";
import { recordPilotEvent } from "@/lib/pilot/usage";
import {
  SELECTABLE_JURISDICTIONS,
  withImpliedJurisdictions,
  type Jurisdiction,
} from "@getech/research/types";
import { AlignmentSafetyError } from "@getech/research/alignment/safety";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";
import { attachmentContext, loadAttachments } from "@/lib/research/attachments";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_INSTRUCTION_CHARS = 20_000;
const MAX_ALIGNED_CONTEXT_CHARS = 60_000;

type Body = {
  instruction?: unknown;
  jurisdictions?: unknown;
  attachmentIds?: unknown;
};

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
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
    body = await readJsonBody<Body>(request, 32_768);
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    return jsonError("The request body was not valid JSON.", 400);
  }

  const userInstruction =
    typeof body.instruction === "string" ? body.instruction.trim() : "";
  if (userInstruction.length < 12) {
    return jsonError("Add enough detail for the system to understand the matter.", 400);
  }
  if (pilotSession) await recordPilotEvent(pilotSession, "research.alignment", "started");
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

  const requested = Array.isArray(body.jurisdictions)
    ? body.jurisdictions.filter(
        (item): item is Jurisdiction =>
          typeof item === "string" &&
          SELECTABLE_JURISDICTIONS.includes(item as Jurisdiction),
      )
    : [];
  // The planner must see the same scope the run will search, or it cannot name a
  // Convention issue on a UK matter.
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

  try {
    const result = await createAlignmentPlan({
      instruction,
      jurisdictions,
      asOfDate: new Date().toISOString().slice(0, 10),
    });
    return Response.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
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
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return jsonError("The alignment model timed out. Try again.", 504);
    }
    return jsonError("The research brief could not be prepared. Try again.", 502);
  }
}
