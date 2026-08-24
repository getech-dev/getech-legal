// Vaquill: US STATE statutes, regulations, constitutions and court rules.
// Commercial API, key required. Docs: https://www.vaquill.ai/docs/introduction
//
// This is the only provider in the engine that answers a state-law question.
// Everything else on the US side is federal by construction: govinfo and the
// eCFR and Federal Register providers are all pinned to `us-fed`, so a matter
// governed by state law alone dropped every one of them as off-system and came
// back with case law and no statute of any kind. That was not a gap in ranking.
// There was no state statutory source at all.
//
// STATE CORPORA ONLY, DELIBERATELY. Vaquill also carries USC, CFR, the Federal
// Register, federal rules, executive actions and agency guidance. None of it is
// requested here. Those are already retrieved from the government's own APIs,
// which are authoritative, free, and not a reseller's copy: paying credits to
// get the US Code second-hand would cost money to make the evidence weaker. The
// corpus filter below is what keeps that true, so do not widen it casually.
//
// Verified against the live API on 3 August 2026: 53 jurisdictions, all with
// data. All 50 states carry statutes. Five carry no regulations at all (TN, UT,
// NH, KS, DE), which is why `covers` does not claim 50-state regulatory reach.

import type { LegalSource, SourceNote } from "../types";
import { PASSAGE_BUDGET } from "./query-terms";

const BASE = "https://api.vaquill.ai/api/v1";
const TIMEOUT_MS = 25_000;

/**
 * Set to true ONLY when a paid Vaquill subscription is actually in force.
 *
 * False since 6 August 2026: the free credits are exhausted and the renewal is
 * $10,000/year, which Ife declined. The key in the environment is still a valid
 * key — it simply has no credits behind it — and that is precisely why this
 * constant exists rather than a check for `VAQUILL_API_KEY`. Presence of a key
 * was the old test for "connected", so the desk went on reporting
 * "Authenticated — state statutes, regulations and constitutions" while every
 * call failed. A lawyer reading that would believe the engine had searched 45
 * states of regulations before telling them there was nothing.
 *
 * Overstating coverage is the failure this codebase exists to prevent, so the
 * provider now reports the truth and costs nothing: no request is issued, and
 * the sweep records `not_connected` rather than an error, because the
 * repository is not broken — it is unpaid.
 *
 * Flipping this back to true is the whole of turning the provider on again.
 */
export const VAQUILL_SUBSCRIPTION_ACTIVE = false;

/**
 * State material only. `STATE` is the statutory code, `REGULATION` the state
 * administrative regulations, and the other two are exactly what they say.
 * The federal corpora Vaquill also offers are deliberately absent: see header.
 */
const STATE_CORPORA = ["STATE", "REGULATION", "STATE_CONSTITUTION", "STATE_RULES"] as const;

/** States with no administrative regulations ingested. Verified 3 August 2026. */
export const STATES_WITHOUT_REGULATIONS = ["tn", "ut", "nh", "ks", "de"];

type VaquillResult = {
  actId?: string;
  citation?: string;
  title?: string;
  corpusType?: string;
  state?: string;
  year?: number;
  excerpt?: string;
  /** "good_law" | "not_good_law". See `isGoodLaw` below. */
  goodLawStatus?: string;
  actStatus?: string;
  currencyNote?: string | null;
  /** The official government URL. Prefer this over Vaquill's own mirror. */
  externalUrl?: string | null;
  htmlUrl?: string | null;
  stateHtmlUrl?: string | null;
  displayPath?: string;
};

/**
 * How a lawyer writes a forum, mapped to the code Vaquill filters on.
 *
 * Kept here rather than imported from the engine, which would be a circular
 * dependency. It is also a different mapping from the engine's: that one takes a
 * state to its federal circuit, this one takes it to a two-letter code.
 */
const STATE_CODE: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md",
  massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms",
  missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok",
  oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc",
  "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt",
  virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi",
  wyoming: "wy", "district of columbia": "dc", "puerto rico": "pr",
};

/**
 * Longest name first, so "west virginia" is not matched as "virginia" and
 * "new york" is not lost to a bare "york". Returns undefined when the forum
 * names no state, which searches every jurisdiction rather than guessing one.
 */
export function stateCodeOf(forum: string): string | undefined {
  const text = forum.toLowerCase();
  const names = Object.keys(STATE_CODE).sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (text.includes(name)) return STATE_CODE[name];
  }
  return undefined;
}

/**
 * A repealed section is not law, and this engine hands its excerpts to a model
 * that has been told everything it receives is authority.
 *
 * `goodLawStatus` is a real signal, not a constant: a query worded around
 * repeal and amendment returns twenty results all marked `not_good_law`, while
 * an ordinary substantive query returns `good_law`. Since the status travels as
 * `meta`, which is never shown to the model, keeping a repealed section would
 * put its text in front of the model with nothing to say it had been repealed.
 * So it is dropped rather than demoted.
 *
 * This does mean a deliberately historical question ("what did the statute say
 * before 2019") cannot be answered from this provider. That is the right trade
 * while the product's promise is current law, and it is a one-line change if
 * that stops being true.
 */
function isGoodLaw(r: VaquillResult): boolean {
  return r.goodLawStatus !== "not_good_law";
}

function typeOf(corpusType: string | undefined): LegalSource["type"] {
  return corpusType === "REGULATION" || corpusType === "STATE_RULES" ? "regulation" : "statute";
}

function notes(r: VaquillResult): SourceNote[] | undefined {
  const out: SourceNote[] = [];
  if (r.state) out.push({ label: "Jurisdiction", value: r.state.toUpperCase() });
  if (r.actStatus) out.push({ label: "Status", value: r.actStatus.replace(/_/g, " ") });
  if (r.year) out.push({ label: "Edition", value: String(r.year) });
  // The repository's own caveat about how current this text is. Reproduced
  // rather than summarised, and shown to the reader only.
  if (r.currencyNote) out.push({ label: "Currency", value: r.currencyNote });
  return out.length > 0 ? out : undefined;
}

export async function searchUsStateLaw(
  query: string,
  forum = "",
  limit = 6,
): Promise<LegalSource[]> {
  const key = process.env.VAQUILL_API_KEY;
  // Fail before the request, not after. An unfunded account answers with an
  // error that looks like an outage, and a sweep that records "error" invites
  // someone to retry a repository that will never answer again.
  if (!VAQUILL_SUBSCRIPTION_ACTIVE || !key) throw new Error("not_connected");

  const state = stateCodeOf(forum);
  const res = await fetch(`${BASE}/statutes/search`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // The API caps the query at 500 characters and rejects anything longer.
      query: query.slice(0, 500),
      corpusType: [...STATE_CORPORA],
      // Omitted entirely when the forum names no state, which searches all of
      // them. Guessing a state would be worse than searching broadly: it would
      // answer a Texas question with Wisconsin law and look confident doing it.
      ...(state ? { state } : {}),
      // Over-fetch, because the good-law filter below removes some.
      limit: Math.min(limit * 2, 25),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Vaquill HTTP ${res.status}`);
  const data = (await res.json()) as { results?: VaquillResult[] };

  return (data.results ?? [])
    .filter(isGoodLaw)
    .slice(0, limit)
    .map((r, i) => ({
      id: `vq-${r.actId || i}`,
      provider: "vaquill" as const,
      jurisdiction: "us" as const,
      type: typeOf(r.corpusType),
      title: r.title || r.citation || "State law provision",
      // Vaquill publishes the citation in the form a lawyer writes it
      // ("Tex. Property Code § 92.052"), so there is nothing to assemble.
      citation: r.citation || undefined,
      date: r.year ? String(r.year) : undefined,
      // The official state source, not Vaquill's mirror of it. A reader
      // following a citation needs the government's copy, and `externalUrl`
      // was populated on every result checked.
      url: r.externalUrl || r.stateHtmlUrl || r.htmlUrl || "https://www.vaquill.ai",
      excerpt: (r.excerpt ?? "").trim().slice(0, PASSAGE_BUDGET.maxChars),
      meta: notes(r),
    }));
}

/**
 * Does this state citation exist?
 *   true — resolved · false — no such provision · null — lookup unavailable
 *
 * Same contract as `resolveCfrNode`, `resolveUkNeutralCitation` and
 * `resolveEcli`, so the verifier can treat it identically. This is the first
 * thing the engine has ever had that can catch a fabricated STATE citation:
 * CourtListener's citation-lookup covers case law, govinfo's resolver covers the
 * Code and the eCFR covers federal regulations, and until now a made-up
 * "Tex. Property Code § 99999.999" would have passed unchallenged.
 *
 * Verified live on 3 August 2026: a real section returns `resolved: true`, an
 * invented one `resolved: false`, at 2 credits a call.
 *
 * NOT YET WIRED INTO verify.ts. Exported and ready; wiring it is a separate
 * change, and claiming state citations are verified before that lands would be
 * worse than not having it.
 */
export async function resolveStateCitation(cite: string): Promise<boolean | null> {
  const key = process.env.VAQUILL_API_KEY;
  if (!key) return null;
  try {
    const res = await fetch(`${BASE}/statutes/resolve?cite=${encodeURIComponent(cite.trim())}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { resolved?: boolean };
    return typeof data.resolved === "boolean" ? data.resolved : null;
  } catch {
    return null;
  }
}

export function vaquillConnected(): { connected: boolean; detail: string } {
  if (!VAQUILL_SUBSCRIPTION_ACTIVE) {
    return {
      connected: false,
      detail: "Subscription not funded — free credits exhausted 6 Aug 2026; state statutes and constitutions now served locally by Open US Law, state REGULATIONS are not covered by any repository",
    };
  }
  return process.env.VAQUILL_API_KEY
    ? { connected: true, detail: "Authenticated — state statutes, regulations and constitutions" }
    : { connected: false, detail: "Add VAQUILL_API_KEY (commercial, app.vaquill.ai)" };
}
