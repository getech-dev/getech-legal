import assert from "node:assert/strict";
import { scoutAuthorities } from "../../src/scout";
import { categoryGapQuestions, fetchScoutAuthorities, officialFallbackBudget, officialFallbackReceipt } from "../../src/web-authority-retrieval";
import { officialSource, type OfficialDocument, type OfficialIdentity } from "../../src/providers/official-us";
import { condenseLongSource, gatherEvidence, selectEvidenceForSynthesis, synthesise } from "../../src/engine";
import { verifyPropositionSupport } from "../../src/proposition-verifier";
import { verifyFindings } from "../../src/verify";
import { buildAuthorityPlanIssue } from "../../src/authority-plan";
import type { IssueCoverage } from "../../src/types";
import type { TargetedResult } from "../../src/targeted";
import { authorityStoragePolicy } from "../../src/index/policy";
import { computationalUsePermitted } from "../../src/licensing";

export async function run(): Promise<void> {
  const priorFetch = global.fetch;
  const env = { ...process.env };
  try {
    process.env.RESEARCH_MODEL_PROVIDER = "openai";
    process.env.OPENAI_API_KEY = "offline-fixture";
    delete process.env.DATABASE_URL;
    delete process.env.RESEARCH_OFFICIAL_FALLBACK;
    delete process.env.RESEARCH_CATEGORY_RETRY;
    const url = "https://www.txcourts.gov/rules/fixture";
    const operative = "A party seeking relief must serve notice on every other party unless the court expressly orders otherwise.";
    const doc: OfficialDocument = { url, text: `Rule 123. Fixture civil procedure. ${operative} ${operative}`, retrievedAt: new Date().toISOString(), sha256: "b".repeat(64) };
    const identity: OfficialIdentity = { matches: true, primary: true, type: "regulation", title: "Rule 123", identityQuote: "Rule 123. Fixture civil procedure.", operativeQuote: operative, versionQuote: "", court: "", courtQuote: "" };
    const lead = { citation: "Texas Rule 123", kind: "us-state" as const, title: null, provision: null, caseName: null, instrument: null, officialUrl: url };
    let observed = true, searched = true, synthesisRead = false, verificationRead = false;
    global.fetch = async (input, init) => {
      assert.equal(String(input), "https://api.openai.com/v1/responses", "unexpected network access blocked");
      const body = JSON.parse(String(init?.body));
      let output: unknown;
      const schema = body.text?.format?.name;
      if (schema === "authority_leads") {
        assert.equal(body.tool_choice, "required");
        assert.deepEqual(body.include, ["web_search_call.action.sources"]);
        return Response.json({ status: "completed", output: [
          ...(searched ? [{ type: "web_search_call", action: { type: "search", sources: observed ? [{ url }] : [] } }] : []),
          { type: "message", content: [{ type: "output_text", text: JSON.stringify({ leads: [lead] }) }] },
        ] });
      }
      if (schema === "proposition_support") {
        const request = JSON.parse(body.input);
        verificationRead = request.items[0].citedPassages[0].text.includes(operative);
        assert.match(request.items[0].citedPassages[0].officialVersion, /not established/);
        output = { checks: [{ index: 0, supported: true, reason: "fixture exact text", supportingQuote: operative }] };
      } else if (schema) {
        // Citation extraction produces no prose citation: the fixture cites IDs.
        output = { citations: [] };
      } else {
        synthesisRead = body.input.includes(operative);
        assert.match(body.input, /NOT ESTABLISHED/);
        const id = /^id: (\S+)/m.exec(body.input)![1];
        output = { findings: [{ text: operative, sourceIds: [id], issueId: "issue-1", propositionKind: "governing-rule", adverse: false }], insufficient: false };
      }
      return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }] });
    };
    const pass = await scoutAuthorities("Research Texas rule notice", ["What notice is required?"], ["us"], "Texas");
    assert.equal(pass.leads[0].officialUrl, url);
    observed = false;
    assert.equal((await scoutAuthorities("fixture", [], ["us"], "Texas")).leads[0].officialUrl, undefined);
    searched = false;
    assert.equal((await scoutAuthorities("fixture", [], ["us"], "Texas")).leads.length, 0);
    const missing = async (): Promise<TargetedResult> => ({ sources: [], outcomes: [{ citation: lead.citation, resolved: false }], calls: 1 });
    let fetched = 0;
    const adapters = { repository: missing, document: async () => { fetched++; return doc; }, identity: async () => identity };
    const budget = officialFallbackBudget();
    const result = await fetchScoutAuthorities(pass.leads, ["us"], budget, undefined, adapters);
    assert.equal(result.sources[0].provider, "officialus");
    const longSource = { ...result.sources[0], excerpt: 'Court rules contents. '.repeat(3000) + doc.text + 'Court rules appendix. '.repeat(3000) };
    const condensed = condenseLongSource(longSource, ['court', 'rules']);
    assert.ok(condensed.excerpt.includes(operative), "verified operative text survives rulebook condensation");
    assert.equal(condensed.textCompleteness, 'passage');
    assert.equal(computationalUsePermitted("officialus"), true);
    assert.deepEqual(authorityStoragePolicy("officialus"), { storagePermission: "metadata-only", reusePermission: "same-run" });
    assert.equal(result.outcomes[0].resolved, true);
    assert.equal(budget.accepted, 1);
    await fetchScoutAuthorities(pass.leads, ["us"], budget, undefined, adapters);
    assert.equal(fetched, 1, "same URL cannot spend twice");
    await fetchScoutAuthorities(pass.leads, ["us"], officialFallbackBudget(), undefined, { ...adapters, repository: async () => ({ sources: result.sources, outcomes: [{ citation: lead.citation, resolved: true }], calls: 1 }) });
    assert.equal(fetched, 1, "repository success avoids official fetch");
    const sharedBook = await fetchScoutAuthorities([{ ...pass.leads[0], citation: 'Texas Rule 123(a)' }], ["us"], budget, undefined, adapters);
    assert.equal(sharedBook.sources.length, 1, "a separate provision in the same publication may be checked within the cap");
    const concurrent = officialFallbackBudget();
    await Promise.all(Array.from({ length: 8 }, (_, i) => fetchScoutAuthorities([{ ...pass.leads[0], officialUrl: `${url}?n=${i}` }], ["us"], concurrent, undefined, adapters)));
    assert.equal(concurrent.attempted, 4, "concurrent calls respect shared cap");
    const failed = officialFallbackBudget();
    const rejected = await fetchScoutAuthorities(pass.leads, ["us"], failed, undefined, { ...adapters, identity: async () => ({ ...identity, matches: false }) });
    assert.equal(rejected.sources.length, 0);
    assert.equal(failed.failed, 1);
    assert.ok(!JSON.stringify(officialFallbackReceipt(failed)).includes("Rule 123"));
    process.env.RESEARCH_OFFICIAL_FALLBACK = "off";
    const off = await fetchScoutAuthorities(pass.leads, ["us"], officialFallbackBudget(), undefined, adapters);
    assert.equal(off.sources.length, 0);
    delete process.env.RESEARCH_OFFICIAL_FALLBACK;
    const plan = buildAuthorityPlanIssue({ issueId: "issue-1", question: "What notice procedure and relief apply?", jurisdiction: "us-state", governingSystems: ["us-state"], forum: "Texas", concepts: [], sources: result.sources, providerDegraded: false });
    const coverage: IssueCoverage = { issueId: "issue-1", question: "What notice procedure and relief apply?", status: "thin", sourceIds: [result.sources[0].id], usableSourceIds: [result.sources[0].id], queries: [], authorityPlan: plan };
    assert.ok(categoryGapQuestions([coverage]).length, "partial legal evidence triggers category retry");
    assert.ok(!categoryGapQuestions([coverage]).join().includes("factual-unknowns"));
    process.env.RESEARCH_CATEGORY_RETRY = "off";
    assert.deepEqual(categoryGapQuestions([coverage]), []);
    const evidence = selectEvidenceForSynthesis(result.sources, [coverage], 40, 120_000);
    const synthesis = await synthesise("Research Texas notice", evidence, undefined, [coverage]);
    assert.ok(synthesisRead);
    assert.equal(synthesis.findings.length, 1);
    const verified = await verifyFindings(synthesis.findings, evidence);
    assert.equal(verified.findings.length, 1);
    const support = await verifyPropositionSupport(verified.findings, evidence, "Research Texas notice");
    assert.ok(verificationRead);
    assert.equal(support.checks[0].supported, true);
    assert.equal(officialSource("Texas Rule 999", doc, identity), null);
    // Exercise the actual engine's assessment -> retry -> merge -> reassessment.
    delete process.env.RESEARCH_CATEGORY_RETRY;
    process.env.RESEARCH_MODEL_PROVIDER = "scripted";
    delete process.env.OPENAI_API_KEY;
    delete process.env.COURTLISTENER_API_TOKEN;
    delete process.env.GOVINFO_API_KEY;
    global.fetch = async () => Response.json({ results: [], count: 0 });
    let gapPasses = 0;
    let categoryPasses = 0;
    const gathered = await gatherEvidence("Texas Rule 123 notice procedure", ["us"], undefined,
      ["What notice procedure applies under Texas Rule 123?"], { governingSystems: ["us-state"], forum: "Texas" }, {
        scout: async () => ({ leads: [], searches: 0, proposed: 0 }),
        gaps: async (_q, questions) => {
          gapPasses++;
          if (questions.some(q => q.includes("Missing legal evidence:"))) {
            categoryPasses++;
            return { leads: pass.leads, searches: 1, proposed: 1 };
          }
          return { leads: [], searches: 0, proposed: 0 };
        },
        fetch: async leads => ({ sources: leads.length ? result.sources : [], outcomes: leads.map(l => ({ citation: l.citation, resolved: true })), calls: 0 }),
      });
    assert.equal(categoryPasses, 1);
    assert.equal(gapPasses, 2, "ordinary gap scout plus exactly one category scout");
    assert.equal(gathered.retrieval.categoryRetry?.added, 1);
    assert.equal(gathered.retrieval.categoryRetry?.passes, 1);
    const governing = gathered.retrieval.issueCoverage?.[0].authorityPlan?.categories.find(c => c.category === "governing-text");
    assert.equal(governing?.status, "satisfied", "coverage recomputed from newly fetched text");
    assert.ok(governing?.sourceIds.includes(result.sources[0].id));
    assert.ok(selectEvidenceForSynthesis(gathered.sources, gathered.retrieval.issueCoverage ?? [], 40, 120_000).some(s => s.id === result.sources[0].id));
    console.log("PASS observed web URLs, required search, repository-first fallback, shared concurrent cap, failed identity, rollback, category gaps, synthesis and proposition verification");
  } finally {
    global.fetch = priorFetch;
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
  }
}
