// The survey-to-brief receipt.
//
// This exists to save a duplicated sweep, but the checks here are mostly about
// what it must NOT allow. A token that could carry evidence from one question to
// another would produce a brief in which every citation verifies perfectly and
// the whole document answers something nobody asked — a failure no downstream
// check could catch, because at that point the evidence and the citations agree.

import {
  evidenceCacheState,
  keepEvidence,
  resetEvidenceCache,
  takeEvidence,
} from "../../src/evidence-cache";
import type { Jurisdiction, Retrieval, Sweep } from "../../src/types";
import { EVIDENCE } from "./fixtures";
import { group, heading, invariant, note } from "./harness";

const sweeps: Sweep[] = [
  { provider: "legislation", label: "legislation.gov.uk", jurisdiction: "uk", status: "ok", found: 2, ms: 10 },
];
const retrieval: Retrieval = { concepts: [], queries: [], deepened: 0, usable: 2, retrieved: 2 };
const payload = { sweeps, sources: EVIDENCE, retrieval };
const Q = "When can a liquidator disclaim an onerous lease?";
const J: Jurisdiction[] = ["uk"];

export async function run(): Promise<void> {
  heading("Evidence receipt — saves a sweep, grants nothing");
  group("evidence-reuse");

  resetEvidenceCache();

  const token = keepEvidence(Q, J, payload);
  invariant("a receipt is opaque and fixed-length", token.length, 32);
  invariant("a receipt is not the question in disguise", token.includes("liquidator"), false);

  // The saving it exists for.
  const reused = takeEvidence(token, Q, J);
  invariant("the same question redeems its own evidence", reused?.sources.length, EVIDENCE.length);

  // Single use, so one retrieval cannot fund brief after brief while the paid-run
  // accounting believes each had its own.
  invariant("a receipt cannot be redeemed twice", takeEvidence(token, Q, J), null);

  // The attack this is shaped against.
  const t2 = keepEvidence(Q, J, payload);
  invariant(
    "a receipt cannot be redeemed against a DIFFERENT question",
    takeEvidence(t2, "What are the directors' duties on insolvency?", J),
    null,
  );
  const t3 = keepEvidence(Q, J, payload);
  invariant(
    "a receipt cannot be redeemed against different jurisdictions",
    takeEvidence(t3, Q, ["us"]),
    null,
  );
  // Case and whitespace are not a different question — the same ask typed twice
  // should still hit, or the saving evaporates in normal use.
  const t4 = keepEvidence(Q, J, payload);
  invariant(
    "the same question in different case still redeems",
    takeEvidence(t4, `  ${Q.toUpperCase()}  `, J)?.sources.length,
    EVIDENCE.length,
  );
  const attached = keepEvidence(Q, J, payload, { attachmentDigests: ["document-a"] });
  invariant(
    "a receipt cannot be redeemed after attached material changes",
    takeEvidence(attached, Q, J, { attachmentDigests: ["document-b"] }),
    null,
  );

  // Garbage in, cache miss out — never an exception, because a miss just means
  // the caller gathers evidence again.
  for (const bad of [undefined, null, "", "short", 12345, {}, "z".repeat(32)]) {
    invariant(`a bogus receipt (${JSON.stringify(bad)}) is a miss, not a throw`, takeEvidence(bad, Q, J), null);
  }

  const state = evidenceCacheState();
  note(`cache: ${state.entries} live, max ${state.max}, ttl ${state.ttlMs / 60000} min`);
  note("In-process only: a brief landing on another serverless instance re-sweeps.");
  note("That is a cache miss, not a fault — same answer, only the cost differs.");

  // The bound holds under pressure.
  resetEvidenceCache();
  for (let i = 0; i < 60; i++) keepEvidence(`${Q} ${i}`, J, payload);
  invariant("the cache stays bounded", evidenceCacheState().entries <= state.max, true);
  resetEvidenceCache();
}
