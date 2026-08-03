import { providerStatuses } from "@getech/research/engine";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";
import { requireApiSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  if (process.env.PILOT_AUTH_ENABLED === "true") {
    const session = await requireApiSession();
    if (session instanceof Response) return session;
    if (!session.legalEnabled) return Response.json({ error: "Legal is not enabled." }, { status: 403 });
  }
  return Response.json({ providers: providerStatuses() });
}
