import {
  canliiTargetForCitation,
  checkCanliiCitation,
} from "../../src/providers/canlii";
import { isComingSoon, SELECTABLE_JURISDICTIONS } from "../../src/types";
import { group, heading, invariant } from "./harness";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export async function run(): Promise<void> {
  heading("Canada providers — deterministic identity and failure semantics");
  group("canada-providers");

  invariant("Canada remains explicitly coming soon", isComingSoon("ca"), true);
  invariant("Canada remains absent from selectable jurisdictions", SELECTABLE_JURISDICTIONS.includes("ca"), false);

  invariant("SCC maps to CanLII's bilingual database", canliiTargetForCitation("2020 SCC 35"), {
    databaseId: "csc-scc",
    caseId: "2020scc35",
  });
  invariant("ONCA maps without guessing", canliiTargetForCitation("2018 ONCA 407"), {
    databaseId: "onca",
    caseId: "2018onca407",
  });
  invariant("BCCA maps without guessing", canliiTargetForCitation("2022 BCCA 379"), {
    databaseId: "bcca",
    caseId: "2022bcca379",
  });
  invariant("FCA maps without guessing", canliiTargetForCitation("2023 FCA 128"), {
    databaseId: "fca",
    caseId: "2023fca128",
  });
  invariant(
    "multi-word tribunal citations use the A2AJ collection mapping",
    canliiTargetForCitation("2024 Comp Trib 4", "CT"),
    { databaseId: "cact", caseId: "2024comptrib4" },
  );
  invariant("unsupported file numbers remain unknown", canliiTargetForCitation("3590891", "RPD"), null);

  const originalKey = process.env.CANLII_API_KEY;
  const originalFetch = globalThis.fetch;
  try {
    delete process.env.CANLII_API_KEY;
    let called = false;
    globalThis.fetch = async () => {
      called = true;
      return json({});
    };
    invariant("missing key is unknown", (await checkCanliiCitation("2020 SCC 35")).status, "unverified");
    invariant("missing key makes no network call", called, false);

    process.env.CANLII_API_KEY = "test-key-never-logged";
    globalThis.fetch = async () => json({}, 404);
    invariant("an explicit deterministic 404 is not found", (await checkCanliiCitation("2020 SCC 35")).status, "not_found");

    globalThis.fetch = async () => json({ error: "RATE_LIMIT" });
    invariant("a 200 error body is unknown, not false", (await checkCanliiCitation("2020 SCC 35")).status, "unverified");

    globalThis.fetch = async () => json({ title: "No case id" });
    invariant("a malformed success body is unknown", (await checkCanliiCitation("2020 SCC 35")).status, "unverified");

    globalThis.fetch = async () =>
      json({
        databaseId: "csc-scc",
        caseId: "2020scc35",
        title: "1688782 Ontario Inc. v. Maple Leaf Foods Inc.",
        citation: "2020 SCC 35 (CanLII)",
        url: "https://canlii.ca/t/jb0s3",
        decisionDate: "2020-11-06",
      });
    const confirmed = await checkCanliiCitation("2020 SCC 35", "SCC");
    invariant("a case record confirms identity", confirmed.status, "confirmed");
    invariant("canonical title is retained", confirmed.case?.title, "1688782 Ontario Inc. v. Maple Leaf Foods Inc.");

    globalThis.fetch = async () =>
      json({ databaseId: "csc-scc", caseId: "2019scc54", title: "A different real case" });
    invariant(
      "a successful but mismatched case record is never confirmed",
      (await checkCanliiCitation("2020 SCC 35", "SCC")).status,
      "unverified",
    );

    globalThis.fetch = async () => json({ caseId: "2020scc35", title: "Missing database" });
    invariant(
      "a matching case id without its database is never confirmed",
      (await checkCanliiCitation("2020 SCC 35", "SCC")).status,
      "unverified",
    );

    globalThis.fetch = async () =>
      json({ databaseId: "onca", caseId: "2020scc35", title: "Wrong database" });
    invariant(
      "a matching case id from a different database is never confirmed",
      (await checkCanliiCitation("2020 SCC 35", "SCC")).status,
      "unverified",
    );

    let inFlight = 0;
    let maxInFlight = 0;
    const starts: number[] = [];
    globalThis.fetch = async (input) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      starts.push(Date.now());
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;
      const caseId = /\/(\d{4}[a-z]+\d+)\/?\?/.exec(String(input))?.[1] ?? "";
      return json({ databaseId: "csc-scc", caseId });
    };
    await Promise.all([
      checkCanliiCitation("2020 SCC 35", "SCC"),
      checkCanliiCitation("2011 SCC 44", "SCC"),
    ]);
    invariant("CanLII permits only one request in flight", maxInFlight, 1);
    invariant(
      "CanLII request starts stay within two per second",
      starts.length === 2 && starts[1] - starts[0] >= 450,
      true,
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.CANLII_API_KEY;
    else process.env.CANLII_API_KEY = originalKey;
  }
}
