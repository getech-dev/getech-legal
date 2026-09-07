import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ResearchNotes } from '../app/research/research-notes'
import { memoToDocument, prepareMemo } from '@getech/research/citation'
import { buildMemoDocx } from '@getech/research/docx'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { appendCoverageDisclosures } from '@getech/research/coverage-disclosure'
import { POST } from '../app/api/research/run/route'
import { keepEvidence } from '@getech/research/evidence-cache'
import { providerResearchNote, researchDelivery } from '@getech/research/delivery'
import type { LegalSource, ResearchRun, Retrieval, Sweep } from '@getech/research/types'

async function main() {
  const before = { ...process.env }
  const originalFetch = global.fetch
  try {
    Object.assign(process.env, { NODE_ENV: 'development', MODULE_LEGAL: 'true', PILOT_AUTH_ENABLED: 'false', LOCAL_RESEARCH_DEV: 'true',
      DATABASE_URL: '', VECTOR_DATABASE_URL: '', RESEARCH_API_TOKEN: '', RESEARCH_ALIGNMENT_ENABLED: 'false', OPENAI_API_KEY: 'offline-fixture', RESEARCH_MODEL_PROVIDER: 'openai' })
    const rule = 'A party may amend its pleading with the opposing party’s written consent or the court’s leave. The court should freely give leave when justice so requires.'
    const falseRule = 'Leave to amend is never required.'
    const source: LegalSource = { id: 'officialus-fixture', provider: 'officialus', jurisdiction: 'us', type: 'regulation',
      title: 'Fixture amended pleadings rule', citation: 'Fixture Rule 123', url: 'https://courts.delaware.gov/fixture', excerpt: rule.repeat(4), textCompleteness: 'full' }
    const outage: Sweep = { provider: 'courtlistener', jurisdiction: 'us', label: 'untrusted label <script>', status: 'error', found: 0, ms: 1,
      detail: 'CourtListener HTTP 429 {"secret":"not-for-display","Retry-After":60}' }
    assert.match(providerResearchNote(outage)!, /CourtListener was rate-limited/)
    assert.ok(!providerResearchNote(outage)!.includes('secret'))
    let mode: 'mixed' | 'unsupported' | 'unavailable' | 'memo-only' | 'sparse' = 'mixed'
    let modelCalls = 0
    global.fetch = async (input, init) => {
      assert.equal(String(input), 'https://api.openai.com/v1/responses', 'unexpected external request blocked')
      modelCalls++
      const body = JSON.parse(String(init?.body))
      const schema = body.text?.format?.name
      let reply: unknown
      if (schema === 'proposition_support') {
        if (mode === 'unavailable') return Response.json({ error: { message: 'offline verifier unavailable' } }, { status: 503 })
        const items = JSON.parse(body.input).items
        reply = { checks: items.map((item: { index: number; proposition: string }) => ({
          index: item.index, supported: mode !== 'unsupported' && item.proposition === rule,
          reason: 'fixture comparison', supportingQuote: item.proposition === rule ? rule : '',
        })).reverse() }
        if (mode === 'sparse') (reply as { checks: unknown[] }).checks.pop()
      } else if (schema) reply = { citations: [] }
      else reply = {
        findings: mode === 'memo-only' ? [] : [rule, falseRule].map(text => ({ text, sourceIds: [source.id], issueId: 'issue-1', propositionKind: 'governing-rule', adverse: false })),
        memo: { title: 'Amended pleadings', paragraphs: [[{ text: rule, sourceIds: [source.id], issueId: 'issue-1', propositionKind: 'governing-rule' }]] }, insufficient: false,
      }
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(reply) }] }] })
    }
    let scenario = 0
    async function invoke(sources: LegalSource[], clean = false): Promise<ResearchRun> {
      const question = `What does the fixture rule require for amended pleadings? Scenario ${scenario++}.`
      const retrieval: Retrieval = { concepts: [], queries: [], deepened: 0, usable: sources.length, retrieved: sources.length, issueCoverage: [
        { issueId: 'issue-1', question: 'What conditions govern amendments?', status: 'thin', queries: [], sourceIds: sources.map(s => s.id), usableSourceIds: sources.map(s => s.id) },
        { issueId: 'issue-2', question: 'Which appellate decisions interpret this rule?', status: 'provider-failed', queries: [], sourceIds: [], usableSourceIds: [] },
      ] }
      if (clean) retrieval.issueCoverage = retrieval.issueCoverage!.slice(0, 1).map(issue => ({ ...issue, status: 'covered' }))
      const runToken = keepEvidence(question, ['us'], { sources, sweeps: clean ? [] : [outage], retrieval }, {
        schemaVersion: 'alignment-v2', governingSystems: [], forum: '', namedAuthorities: [], attachmentDigests: [],
      })
      const response = await POST(new Request('http://localhost/api/research/run', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `192.0.2.${scenario}` },
        body: JSON.stringify({ question, jurisdictions: ['us'], runToken }) }))
      assert.equal(response.status, 200)
      return response.json()
    }
    const result = await invoke([source])
    assert.equal(result.evidenceReused, true)
    assert.equal(result.delivery?.status, 'limited-answer')
    assert.equal(result.delivery?.verifiedPropositions, 1)
    assert.equal(researchDelivery({ ...result, sources: [...result.sources, { ...source, id: 'unused-source' }] }).sourceCount, 1, 'count only authorities cited by verified claims')
    assert.equal(result.findings.length, 1)
    assert.equal(result.verification.kept, 1)
    assert.equal(result.findings[0].text, rule)
    const mixedIds = researchDelivery({ ...result, memo: undefined, sources: [...result.sources, { ...source, id: 'heading', excerpt: 'Heading', textCompleteness: 'metadata-only' }], findings: [{ ...result.findings[0], sourceIds: [source.id, 'heading'] }] })
    assert.equal(mixedIds.status, 'limited-answer', 'delivery agrees with independently supported mixed-citation findings')
    assert.equal(mixedIds.sourceCount, 1)
    assert.ok(result.memo?.paragraphs.flat().some(p => p.text === rule))
    assert.ok(!result.memo?.paragraphs.flat().some(p => p.text === falseRule))
    assert.ok(result.delivery?.notes.some(note => note.text.includes('rate-limited')))
    assert.ok(result.delivery?.notes.some(note => note.text.includes('appellate decisions')))
    assert.ok(!JSON.stringify(result.delivery).includes('secret'))
    assert.ok(result.memo?.paragraphs.flat().some(p => p.propositionKind === 'uncertainty'), 'export retains limitations')
    assert.ok(result.memo?.paragraphs.flat().some(p => p.text.includes('CourtListener was rate-limited')), 'export explains the actual provider limitation')
    const document = memoToDocument(prepareMemo(result.memo!, result.sources), { title: 'Research', meta: 'Test' })
    assert.ok(document.text.includes(rule) && document.text.includes('CourtListener was rate-limited'))
    assert.ok(!document.text.includes(falseRule))
    for (const status of ['error', 'partial', 'not_connected', 'not_licensed'] as const) {
      const disclosure = appendCoverageDisclosures(undefined, [], [{ ...outage, status, detail: undefined }])
      assert.match(disclosure!.paragraphs.flat().map(p => p.text).join(' '), /do not infer that missing authority does not exist/i, status)
    }
    const word = await buildMemoDocx(prepareMemo(result.memo!, result.sources), { title: 'Research', meta: 'Test' })
    const zip = await JSZip.loadAsync(await word.arrayBuffer())
    const wordText = await zip.file('word/document.xml')!.async('string')
    assert.ok(wordText.includes('CourtListener was rate-limited') && wordText.includes('The court should freely give leave'))
    assert.ok(!wordText.includes(falseRule))
    assert.ok(await zip.file('word/footnotes.xml')!.async('string'), 'Word export retains real footnotes')
    const imported = await mammoth.extractRawText({ buffer: Buffer.from(await word.arrayBuffer()) })
    assert.ok(imported.value.includes('CourtListener was rate-limited') && imported.value.includes('The court should freely give leave'), 'document import preserves the answer and limitations')
    const notes = renderToStaticMarkup(React.createElement(ResearchNotes, { delivery: result.delivery!, scopeRecord: ['<script>untrusted</script>'] }))
    assert.ok(notes.includes('<summary>Research notes') && notes.includes('CourtListener was rate-limited'))
    assert.ok(!notes.includes('not-for-display') && !notes.includes('<script>'))
    for (const failure of ['unsupported', 'unavailable', 'sparse'] as const) {
      mode = failure
      const rejected = await invoke([source])
      assert.equal(rejected.delivery?.status, 'no-answer', failure)
      assert.equal(rejected.findings.length, 0, failure)
      assert.ok(!rejected.memo?.paragraphs.flat().some(p => p.sourceIds.length), failure)
    }
    mode = 'memo-only'
    const memoOnly = await invoke([source], true)
    assert.equal(memoOnly.delivery?.status, 'limited-answer')
    assert.equal(memoOnly.findings.length, 0)
    assert.ok(!memoOnly.insufficientReason?.includes('nothing is asserted'))
    const callsBeforeEmpty = modelCalls
    for (const sources of [[], [{ ...source, excerpt: 'Heading only', textCompleteness: 'metadata-only' as const }]]) {
      const empty = await invoke(sources)
      assert.equal(empty.delivery?.status, 'no-answer')
      assert.equal(empty.problem, undefined, 'evidence gaps are research outcomes, not crashes')
      assert.ok(empty.memo?.paragraphs.flat().every(p => p.propositionKind === 'uncertainty' && p.sourceIds.length === 0))
    }
    assert.equal(modelCalls, callsBeforeEmpty, 'no synthesis on empty/metadata-only evidence')
    console.log('PASS actual POST: single-source answer during 429, mixed/sparse/unavailable verification, memo-only answer, empty evidence, safe notes and export disclosures')
  } finally {
    global.fetch = originalFetch
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]
    Object.assign(process.env, before)
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
