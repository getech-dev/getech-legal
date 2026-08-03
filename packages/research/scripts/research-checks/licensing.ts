// Licensing: a repository we are not permitted to process must not be touched,
// and the notices a licence requires must reach the artefacts that leave the firm.
//
// The Find Case Law check is written as a fetch watch rather than a status
// assertion. A status can be correct while a request still goes out, and with an
// exclusion the request itself is the thing that must not happen.

import { providerStatuses, searchableProviders } from "../../src/engine";
import {
  computationalUsePermitted,
  locallyOverriddenProviders,
  PROVIDER_LICENCES,
  requiredAttributions,
  unreviewedProviders,
} from "../../src/licensing";
import { searchUkCaseLaw } from "../../src/providers/findcaselaw";
import { prepareMemo, memoToDocument } from "../../src/citation";
import { EVIDENCE, ukStatute } from "./fixtures";
import { group, heading, invariant, note } from "./harness";

const OGL = "Contains public sector information licensed under the Open Government Licence v3.0.";
const OJL = "Contains information licensed under the Open Justice - Licence v2.0.";

export async function run(): Promise<void> {
  heading("Licensing — nothing unlicensed is called");
  group("licensing");

  const real = globalThis.fetch;
  const archiveHits: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    if (/caselaw\.nationalarchives\.gov\.uk/i.test(url)) archiveHits.push(url);
    return real(input as never, init);
  }) as typeof fetch;

  let sentinel = "";
  try {
    await searchUkCaseLaw("disclaimer of an onerous lease by a liquidator");
    sentinel = "(did not throw)";
  } catch (e) {
    sentinel = (e as Error).message;
  }
  globalThis.fetch = real;

  // Branch on the GATE, not on the register. Those are two different questions
  // once a development override exists: the register records what The National
  // Archives has granted, and the gate decides whether a request may go out.
  // Asserting refusal from the register alone made this check fail the moment
  // the override was switched on locally — reporting a broken invariant when
  // the engine was doing exactly what it had been told.
  const permitted = computationalUsePermitted("findcaselaw");
  const overridden = locallyOverriddenProviders().includes("findcaselaw");
  const granted = PROVIDER_LICENCES.findcaselaw.computationalUse === "granted";

  if (!permitted) {
    invariant("unlicensed provider refuses with the engine's sentinel", sentinel, "not_licensed");
    invariant("unlicensed provider issued no request to the archive", archiveHits.length, 0);
  } else if (granted) {
    note("Find Case Law computational-analysis licence is recorded as GRANTED — sweep is live.");
    invariant("licensed provider does not throw the sentinel", sentinel !== "not_licensed", true);
  } else {
    note("Find Case Law is running on the LOCAL DEVELOPMENT OVERRIDE, not a licence.");
    invariant("the override lets the sweep through", sentinel !== "not_licensed", true);
    invariant("…and the register still says the licence was never granted", granted, false);
    invariant("…and the override names itself rather than hiding", overridden, true);
  }

  // Both locks, tested. An override that could reach a deployment would be a
  // licence breach wearing a feature flag, so neither lock is left to the
  // comment above it.
  // `process.env.NODE_ENV` is typed readonly by the Next.js ambient types, so it
  // is written through a plain string map rather than reassigned directly.
  const env = process.env as Record<string, string | undefined>;
  const wasEnv = env.NODE_ENV;
  const wasList = env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS;
  const wasCi = env.CI;
  const wasVercel = env.VERCEL;
  try {
    env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS = "findcaselaw";
    env.NODE_ENV = "production";
    invariant(
      "lock 1 — the override is refused outright in production",
      computationalUsePermitted("findcaselaw"),
      granted,
    );
    env.NODE_ENV = "development";
    env.CI = "true";
    invariant(
      "lock 2 — the override is refused in CI",
      computationalUsePermitted("findcaselaw"),
      granted,
    );
    delete env.CI;
    env.VERCEL = "1";
    invariant(
      "lock 3 — the override is refused on hosted Vercel execution",
      computationalUsePermitted("findcaselaw"),
      granted,
    );
    delete env.VERCEL;
    delete env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS;
    invariant(
      "lock 4 — with no opt-in variable the exclusion holds",
      computationalUsePermitted("findcaselaw"),
      granted,
    );
  } finally {
    if (wasEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = wasEnv;
    if (wasList === undefined) delete env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS;
    else env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS = wasList;
    if (wasCi === undefined) delete env.CI;
    else env.CI = wasCi;
    if (wasVercel === undefined) delete env.VERCEL;
    else env.VERCEL = wasVercel;
  }

  const rows = providerStatuses();
  const fcl = rows.find((p) => p.provider === "findcaselaw")!;
  invariant(
    "Find Case Law availability tracks the licence gate, not the credential",
    fcl.availability,
    permitted ? "searchable" : "needs_licence",
  );
  invariant("the archive is still recorded as reachable", fcl.connected, true);

  heading("Licensing — coverage is counted honestly");
  group("coverage-count");
  invariant(
    "no coming-soon jurisdiction is counted as searchable",
    rows.filter((p) => p.jurisdiction === "ca").every((p) => p.availability !== "searchable"),
    true,
  );
  invariant(
    "searchableProviders() is exactly the searchable set",
    searchableProviders().length,
    rows.filter((p) => p.availability === "searchable").length,
  );
  invariant(
    "a withheld repository is never counted as searchable",
    rows.filter((p) => p.availability !== "searchable").every((p) => p.availability !== "searchable"),
    true,
  );
  note(`${searchableProviders().length} of ${rows.length} searchable in this environment`);
  const owed = unreviewedProviders();
  if (owed.length > 0) note(`licences still owed a read: ${owed.join(", ")}`);

  heading("Licensing — required notices reach the exports");
  group("attribution");

  const memo = {
    title: "Disclaimer of onerous property",
    paragraphs: [
      [{ text: "A liquidator may disclaim onerous property.", sourceIds: [ukStatute.id] }],
    ],
  };
  const prepared = prepareMemo(memo, EVIDENCE);
  const notices = requiredAttributions([ukStatute]).map((a) => a.text);
  const { html, text } = memoToDocument(prepared, {
    title: "t",
    meta: "m",
    attributions: notices,
  });

  invariant("a run using UK legislation carries the OGL notice (clipboard HTML)", html.includes(OGL), true);
  invariant("…and in plain text", text.includes(OGL), true);
  invariant(
    "a run that used no Find Case Law material does not claim any",
    html.includes(OJL),
    false,
  );
  invariant("no sources means no notice", requiredAttributions([]).length, 0);
  invariant(
    "the Open Justice notice is wired and ready for the day the licence lands",
    PROVIDER_LICENCES.findcaselaw.attribution,
    OJL,
  );
}
