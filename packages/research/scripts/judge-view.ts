/**
 * Blinded judge view of a readiness packet — the exact material
 * `JUDGE_PROTOCOL.md` says a rubric judge may see, and nothing else.
 *
 * WHY THIS EXISTS. `readiness.ts score` validates and files scores; it does not
 * produce them, and no judge existed, which is the whole reason the pilot gate
 * reported "0/17 scored · aggregate 0.0%". Those zeroes were never a measurement
 * of quality — nothing had been measured at all.
 *
 * A saved packet is ~200KB of retrieval detail. A judge reasoning over the raw
 * file spends its attention on provider bookkeeping rather than on the memo, so
 * this projects the packet down to what the ten rubric dimensions actually turn
 * on, while keeping every field the protocol names.
 *
 * WHAT IS DELIBERATELY WITHHELD, per the protocol's "must NOT see" list: the
 * scenario's `authorNotes` and expectations (the harness already keeps these out
 * of packets — this never reads the scenario file), any prior score of this or
 * another packet, and any tuning history. The view is built from the packet
 * alone so that blinding is a property of the code, not of the operator's care.
 *
 * Usage: tsx packages/research/scripts/judge-view.ts <packet.json> [...]
 */

import { readFileSync } from "node:fs";
import path from "node:path";

type Source = {
  id?: string;
  type?: string;
  court?: string;
  citation?: string;
  title?: string;
  excerpt?: string;
  substantive?: boolean;
  provider?: string;
};

function truncate(value: unknown, max: number): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function render(packetPath: string): string {
  const packet = JSON.parse(readFileSync(packetPath, "utf8"));
  const synthesis = packet.synthesis ?? {};
  const confirmed = packet.confirmed ?? {};
  const retrieval = packet.retrieval ?? {};
  const evidence: Source[] = packet.evidence ?? [];
  const byId = new Map(evidence.map((source) => [source.id, source]));
  const out: string[] = [];

  out.push(`# JUDGE VIEW — ${path.basename(packetPath, ".json")}`);
  out.push(`packetHash: ${packet.packetHash}`);
  out.push(`rubricVersion: ${packet.rubricVersion}`);
  out.push("");
  // `scenario` carries the matter as the user posed it — instruction, forum,
  // posture, and any authorities they supplied. Verified against the saved
  // packets that it holds no `authorNotes`, expectations or gold answers: the
  // harness strips those before writing, which is what makes this view blind.
  const scenario = packet.scenario ?? {};
  out.push(`## Question (as posed)\n${truncate(scenario.instruction ?? confirmed.question, 1400)}`);
  out.push("");
  out.push(`## Confirmed scope`);
  out.push(`forum: ${confirmed.forum ?? scenario.forum ?? "(none)"}`);
  out.push(`posture: ${scenario.posture ?? "(none)"}`);
  out.push(`practice cells: ${JSON.stringify(scenario.cells ?? [])}`);
  out.push(`governingSystems: ${JSON.stringify(confirmed.governingSystems ?? [])}`);
  out.push(`suppliedAuthorities: ${JSON.stringify(scenario.suppliedAuthorities ?? [])}`);
  out.push(`suppliedDocument: ${scenario.suppliedDocumentName ?? "(none)"}`);
  out.push("");

  out.push(`## Issues (${(confirmed.issues ?? []).length})`);
  for (const issue of confirmed.issues ?? []) {
    out.push(`- [${issue.id}] ${truncate(issue.question, 260)}`);
  }
  out.push("");

  out.push(`## Provider statuses`);
  for (const sweep of retrieval.sweeps ?? []) {
    if (!sweep?.provider) continue;
    out.push(`- ${sweep.provider}: ${sweep.status} (found ${sweep.found ?? 0}, issued ${sweep.issued ?? 0})`);
  }
  out.push(`deepened: ${JSON.stringify(retrieval.deepened)} · providerCalls: ${JSON.stringify(retrieval.providerCalls)}`);
  out.push("");

  if (packet.targeted || retrieval.targeted) {
    out.push(`## Supplied-authority outcomes`);
    out.push(truncate(JSON.stringify(packet.targeted ?? retrieval.targeted), 900));
    out.push("");
  }

  // Retained evidence, with the passage a citation would rest on. Dimension 3
  // turns on court and hierarchy, so the deciding court is always shown.
  const substantive = evidence.filter((source) => source.substantive);
  // Dimension 7 turns on whether a cited proposition rests on retained text, so
  // every CITED source shows its passage. Uncited substantive sources still
  // matter — dimension 2 asks what was retrieved and dimension 5 what was left
  // unreconciled — but they are listed rather than quoted, so one view stays
  // small enough to judge attentively rather than skim.
  const citedIds = new Set<string>(
    ((synthesis.memo?.paragraphs ?? []) as Array<Array<{ sourceIds?: string[] }>>)
      .flat()
      .flatMap((element) => element.sourceIds ?? []),
  );
  out.push(`## Retained evidence — ${substantive.length} substantive of ${evidence.length} retrieved · ${citedIds.size} cited in the memo`);
  out.push(`### Cited (passages shown)`);
  for (const source of substantive.filter((source) => citedIds.has(source.id ?? ""))) {
    out.push(`- [${source.id}] ${source.type} · ${source.court ?? "(no court)"} · ${source.citation ?? "(no citation)"} · ${truncate(source.title, 90)}`);
    out.push(`    passage: ${truncate(source.excerpt, 420)}`);
  }
  const uncited = substantive.filter((source) => !citedIds.has(source.id ?? ""));
  out.push(`### Substantive but UNCITED (${uncited.length}) — available to the memo and not used`);
  for (const source of uncited) {
    out.push(`- ${source.type} · ${source.court ?? "(no court)"} · ${source.citation ?? "(no citation)"} · ${truncate(source.title, 80)} · ${String(source.excerpt ?? "").length} chars`);
  }
  const stubs = evidence.filter((source) => !source.substantive);
  if (stubs.length > 0) {
    out.push(`### Retrieved but NOT substantive (${stubs.length}) — metadata or too little text to reason from`);
    for (const source of stubs) {
      out.push(`- ${source.type} · ${source.court ?? "(no court)"} · ${source.citation ?? "(no citation)"} · ${truncate(source.title, 70)} · ${String(source.excerpt ?? "").length} chars`);
    }
  }
  out.push("");

  out.push(`## Verification`);
  out.push(truncate(JSON.stringify(packet.verification), 1200));
  out.push("");
  out.push(`## Critical invariants (deterministic — dimension 7 and the caveat half of 10 confirm these, never re-derive them)`);
  for (const invariant of packet.invariants ?? []) {
    out.push(`- ${invariant.passed ? "PASS" : "FAIL"} ${invariant.name}${invariant.critical ? " (critical)" : ""}`);
  }
  out.push("");

  out.push(`## Synthesis`);
  out.push(`insufficient: ${synthesis.insufficient} · refused: ${synthesis.refused} · findings: ${(synthesis.findings ?? []).length}`);
  if (synthesis.insufficientReason) out.push(`insufficientReason: ${truncate(synthesis.insufficientReason, 700)}`);
  if (synthesis.dropped?.length) out.push(`dropped propositions: ${synthesis.dropped.length}`);
  out.push("");

  const memo = synthesis.memo ?? {};
  out.push(`## Memo — "${memo.title ?? "(untitled)"}"`);
  const paragraphs: Array<Array<{ text?: string; sourceIds?: string[]; issueId?: string; propositionKind?: string }>> =
    memo.paragraphs ?? [];
  paragraphs.forEach((paragraph, index) => {
    out.push(`### ¶${index + 1}`);
    for (const element of paragraph) {
      const cites = (element.sourceIds ?? []).map((id) => {
        const source = byId.get(id);
        return source ? `${source.citation ?? source.title ?? id}${source.court ? ` (${source.court})` : ""}` : `${id}[NOT IN EVIDENCE]`;
      });
      out.push(`- (${element.issueId ?? "?"}/${element.propositionKind ?? "?"}) ${truncate(element.text, 900)}`);
      out.push(`    cites: ${cites.length > 0 ? cites.join(" | ") : "(NONE)"}`);
    }
  });
  out.push("");
  // The rendered document is where the caveat actually lands, and dimension 10
  // asks whether it is present AND FINAL — so the tail is shown verbatim rather
  // than a caveat field lifted out of position, which would hide the very thing
  // being judged.
  out.push(`## Document tail (the caveat must be present and final here)`);
  const document = String(packet.documentText ?? "");
  out.push(document.length > 900 ? `…${document.slice(-900)}` : document);
  return out.join("\n");
}

for (const arg of process.argv.slice(2)) {
  console.log(render(arg));
  console.log("\n" + "=".repeat(100) + "\n");
}
