import { createAlignmentPlan } from "@getech/research/alignment/openai";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { guardPaidResearch, guardResearchRequest } from "@getech/research/guard";
import { cookies } from "next/headers";
import {
  PREVIEW_COOKIE,
  previewGateConfigured,
  previewGateEnabled,
  productionResearchMisconfigured,
  validPreviewSession,
} from "@getech/research/preview-session";
import {
  SELECTABLE_JURISDICTIONS,
  type Jurisdiction,
} from "@getech/research/types";
import { AlignmentSafetyError } from "@getech/research/alignment/safety";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_INSTRUCTION_CHARS = 20_000;

type Body = {
  instruction?: unknown;
  jurisdictions?: unknown;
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
  if (!previewGateConfigured() || productionResearchMisconfigured()) {
    return jsonError("Research preview access is not configured correctly.", 503);
  }
  const gated = previewGateEnabled();
  const authenticated = validPreviewSession(
    (await cookies()).get(PREVIEW_COOKIE)?.value,
  );
  if (gated && !authenticated) return jsonError("Preview access is required.", 401);

  let body: Body;
  try {
    body = await readJsonBody<Body>(request, 32_768);
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    return jsonError("The request body was not valid JSON.", 400);
  }

  const instruction =
    typeof body.instruction === "string" ? body.instruction.trim() : "";
  if (instruction.length < 12) {
    return jsonError("Add enough detail for the system to understand the matter.", 400);
  }
  if (instruction.length > MAX_INSTRUCTION_CHARS) {
    return jsonError(
      `The instruction exceeds ${MAX_INSTRUCTION_CHARS.toLocaleString()} characters. Upload long material through the document or transcript workflow.`,
      413,
    );
  }

  const requested = Array.isArray(body.jurisdictions)
    ? body.jurisdictions.filter(
        (item): item is Jurisdiction =>
          typeof item === "string" &&
          SELECTABLE_JURISDICTIONS.includes(item as Jurisdiction),
      )
    : [];
  const jurisdictions = [...new Set(requested)];

  const verdict = guardResearchRequest(request, {
    authenticated: gated && authenticated,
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
