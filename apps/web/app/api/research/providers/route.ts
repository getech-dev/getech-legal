import { providerStatuses } from "@getech/research/engine";
import { legalModuleUnavailable } from "@/app/api/_lib/modules";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const unavailable = legalModuleUnavailable();
  if (unavailable) return unavailable;
  return Response.json({ providers: providerStatuses() });
}
