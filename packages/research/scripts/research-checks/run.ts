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

import { loadRepoEnv } from "../../src/load-env";

import { heading, report } from "./harness";
import { run as caveat } from "./caveat";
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
import { run as readinessArithmetic } from "./readiness-arithmetic";
import { run as untrustedDocuments } from "./untrusted-documents";
import { run as webScout } from "./web-scout";
import { run as officialUs } from "./official-us";
import { run as webFallback } from "./web-fallback";
import { run as citationForms } from "./citation-forms";
import { run as modelRetry } from "./model-retry";
import { run as modelProvider } from "./model-provider";
import { run as memoDepth } from "./memo-depth";
import { run as authorityPlan } from "./authority-plan";
import { run as authoritySourceReview } from "./authority-source-review";
import { run as queryRouting } from "./query-routing";
import { run as authorityRoleModel } from "./authority-role-model";
import { run as stateRegulationCoverage } from "./state-regulation-coverage";
import { run as pilotGate } from "./pilot-gate";
import { run as clConcurrency } from "./courtlistener-concurrency";
import { run as citationGraph } from "./citation-graph";

// Found relative to the repository, not the working directory: these scripts
// run through an npm workspace, so cwd is `packages/research` and a
// cwd-relative lookup silently found nothing. See src/load-env.ts. The outcome
// is printed because live provider results measured without credentials look
// like provider failures, and that misreading has already happened once.
const env = loadRepoEnv();
if (!env.loaded) {
  console.error(
    `env: .env.local NOT loaded (${env.detail}) — live checks run on the ambient environment only.`,
  );
}

async function main(): Promise<void> {
  heading("Research engine checks");
  await licensing();
  await caveat();
  await closedUniverse();
  await citationFormat();
  await evidenceReuse();
  await openAIResponse();
  await requestBody();
  await legalSystem();
  await targeted();
  await webScout();
  await officialUs();
  await webFallback();
  await citationForms();
  await modelRetry();
  await adviceReadiness();
  await readinessArithmetic();
  await untrustedDocuments();
  await modelProvider();
  await memoDepth();
  await authorityPlan();
  await authoritySourceReview();
  await queryRouting();
  await authorityRoleModel();
  await stateRegulationCoverage();
  await pilotGate();
  await clConcurrency();
  await citationGraph();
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
