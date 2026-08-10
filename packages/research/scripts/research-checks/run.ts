// Entry point for the research engine's checks.
//
//   npm run check:research
//   npx tsx scripts/research-checks/run.ts
//
// Exits non-zero only when an INVARIANT fails — see harness.ts for why the live
// repository checks are reported separately rather than failing the run.
//
// Wrapped in an async main() rather than using top-level await: the project is
// CommonJS, so tsx compiles a bare `.ts` to CJS and top-level await is a hard
// transform error there.

import { loadEnvFile } from "node:process";

import { heading, report } from "./harness";
import { run as closedUniverse } from "./closed-universe";
import { run as licensing } from "./licensing";
import { run as resolvers } from "./resolvers";
import { run as retrieval } from "./retrieval";
import { run as degradation } from "./degradation";
import { run as guard } from "./guard";
import { run as citationFormat } from "./citation-format";
import { run as evidenceReuse } from "./evidence-reuse";
import { run as openAIResponse } from "./openai-response";
import { run as requestBody } from "./request-body";
import { run as legalSystem } from "./legal-system";
import { run as targeted } from "./targeted";
import { run as jurisdictionCoverage } from "./jurisdiction-coverage";
import { run as canadaProviders } from "./canada-providers";
import { run as canadaLive } from "./canada-live";
import { run as courtlistenerRate } from "./courtlistener-rate";
import { run as stateLawIngestion } from "./state-law-ingestion";
import { run as adviceReadiness } from "./advice-readiness";

// `tsx --env-file-if-exists` is not a tsx option and was silently leaving live
// provider checks without credentials. Node owns env-file loading; keep it
// explicit here and tolerate CI environments that inject secrets directly.
try {
  loadEnvFile(".env.local");
} catch (error) {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code !== "ENOENT") throw error;
}

async function main(): Promise<void> {
  heading("Research engine checks");
  await licensing();
  await closedUniverse();
  await citationFormat();
  await evidenceReuse();
  await openAIResponse();
  await requestBody();
  await legalSystem();
  await targeted();
  await adviceReadiness();
  await jurisdictionCoverage();
  await canadaProviders();
  await canadaLive();
  await courtlistenerRate();
  await stateLawIngestion();
  await degradation();
  await guard();
  await resolvers();
  await retrieval();
  report();
}

main().catch((err) => {
  console.error("\nThe check run itself failed — this is not a verdict on the engine:");
  console.error(err);
  process.exit(1);
});
