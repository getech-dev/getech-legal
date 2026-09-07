import { isSubstantive } from './evidence';
import type { ProviderId, ResearchDelivery, ResearchRun, Sweep } from './types';

const NAMES: Record<ProviderId, string> = {
  courtlistener: 'CourtListener', govinfo: 'GovInfo', ecfr: 'eCFR', federalregister: 'Federal Register',
  vaquill: 'Vaquill', openuslaw: 'US state-law repository', canlii: 'CanLII', a2aj: 'A2AJ',
  justicelaws: 'Justice Laws', legislation: 'UK legislation', findcaselaw: 'Find Case Law',
  scotcourts: 'Scottish Courts', judiciaryni: 'Northern Ireland Judiciary', eurlex: 'EUR-Lex',
  hudoc: 'HUDOC', officialus: 'Official US publications',
};

/** Classify provider failures without forwarding untrusted HTTP/error payloads. */
export function providerResearchNote(sweep: Sweep): string | undefined {
  const name = NAMES[sweep.provider] ?? 'A research repository';
  if (!['error', 'partial', 'not_connected', 'not_licensed'].includes(sweep.status)) return;
  if (/\b429\b|rate.?limit|cooldown/i.test(sweep.detail ?? ''))
    return `${name} was rate-limited. Some searches could not finish; missing results do not establish that no authority exists.`;
  if (sweep.status === 'not_connected' || /not configured|DATABASE_URL is required/i.test(sweep.detail ?? ''))
    return `${name} was not connected for this run. Its coverage could not be checked.`;
  if (sweep.status === 'not_licensed') return `${name} was unavailable under the current access permissions.`;
  return `${name} ${sweep.status === 'partial' ? 'returned only partial results' : 'was temporarily unavailable'}. Its missing results were not used to draw conclusions.`;
}

/** Call only after verification (or an empty-evidence halt), never on a draft. */
export function researchDelivery(run: ResearchRun): ResearchDelivery {
  const usable = new Set(run.sources.filter(isSubstantive).map(source => source.id));
  const claims = run.verification.propositionVerification === 'model' && !run.refused
    ? [...run.findings, ...(run.memo?.paragraphs.flat() ?? [])].filter(claim =>
      claim.sourceIds.some(id => usable.has(id)))
    : [];
  const verifiedPropositions = new Set(claims.map(claim => claim.text.trim().replace(/\s+/g, ' '))).size;
  const notes: ResearchDelivery['notes'] = [];
  for (const sweep of run.sweeps) {
    const text = providerResearchNote(sweep);
    if (text) notes.push({ kind: 'provider', text });
  }
  const answered = new Set(claims.map(claim => claim.issueId).filter(Boolean));
  for (const issue of run.retrieval?.issueCoverage ?? []) {
    if (issue.status !== 'covered' || !answered.has(issue.issueId)) notes.push({ kind: 'scope', text:
      `${answered.has(issue.issueId) ? 'Only part of this issue is supported' : 'No verified conclusion was reached on this issue'}: ${issue.question}` });
  }
  if (run.verification.propositionVerification === 'unavailable') notes.push({ kind: 'verification', text: 'Independent verification was unavailable. Unverified legal claims were withheld.' });
  if (run.verification.dropped.length) notes.push({ kind: 'verification', text: `${run.verification.dropped.length} draft assertions were withheld because they did not pass verification.` });
  if (run.sources.some(source => source.officialProvenance && !source.officialProvenance.versionQuote))
    notes.push({ kind: 'version', text: 'An official publication did not establish its applicable version or effective date. Current applicability remains unverified.' });
  if (run.refused) notes.push({ kind: 'verification', text: 'The request was declined; no legal answer was supplied.' });
  // A legacy incomplete flag may describe a gap not captured by the issue map.
  if (run.insufficient && !notes.length) notes.push({ kind: 'scope', text: verifiedPropositions
    ? 'The available evidence did not establish the full requested scope. The answer is limited to the cited, verified propositions.'
    : 'No responsive legal proposition could be verified from the available source text.' });
  return { status: verifiedPropositions === 0 ? 'no-answer' : notes.length ? 'limited-answer' : 'answer',
    verifiedPropositions, sourceCount: new Set(claims.flatMap(claim => claim.sourceIds).filter(id => usable.has(id))).size, notes };
}
