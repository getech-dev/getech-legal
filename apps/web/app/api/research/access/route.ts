import { cookies } from "next/headers";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import {
  PREVIEW_COOKIE,
  createPreviewSession,
  previewCookieOptions,
  previewGateConfigured,
  previewGateEnabled,
  productionResearchMisconfigured,
  validAccessCode,
  validPreviewSession,
} from "@getech/research/preview-session";
import { acceptPreviewAttempt } from "@getech/research/preview-attempts";
import { readJsonBody, RequestBodyError } from "@getech/research/request-body";

export const dynamic = "force-dynamic";

function caller(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function GET(): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  const store = await cookies();
  const required = previewGateEnabled();
  const misconfigured = !previewGateConfigured() || productionResearchMisconfigured();
  return Response.json(
    {
      required: required || misconfigured,
      authenticated: !misconfigured && (!required || validPreviewSession(store.get(PREVIEW_COOKIE)?.value)),
      unavailable: misconfigured,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  if (!previewGateConfigured() || productionResearchMisconfigured()) {
    return Response.json(
      { error: "Research preview access is not configured correctly." },
      { status: 503 },
    );
  }
  if (!previewGateEnabled()) {
    return Response.json({ required: false, authenticated: true });
  }
  let code: unknown;
  try {
    ({ code } = await readJsonBody<{ code?: unknown }>(request, 1_024));
  } catch (error) {
    const status = error instanceof RequestBodyError ? error.status : 400;
    return Response.json({ error: "Enter the preview access code." }, { status });
  }
  if (!acceptPreviewAttempt(caller(request))) {
    return Response.json(
      { error: "Too many access attempts. Wait 15 minutes and try again." },
      { status: 429, headers: { "Retry-After": "900" } },
    );
  }
  if (!validAccessCode(code)) {
    return Response.json({ error: "That access code is not valid." }, { status: 401 });
  }
  const store = await cookies();
  store.set(PREVIEW_COOKIE, createPreviewSession(), previewCookieOptions);
  return Response.json({ required: true, authenticated: true });
}

export async function DELETE(): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  const store = await cookies();
  store.set(PREVIEW_COOKIE, "", { ...previewCookieOptions, maxAge: 0 });
  return Response.json({ authenticated: false });
}
