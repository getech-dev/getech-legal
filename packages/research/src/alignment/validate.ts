import {
  ALIGNMENT_RECOMMENDATIONS,
  ANALYSIS_MODES,
  type AlignmentAmbiguity,
  type AlignmentFact,
  type AlignmentIssue,
  type AlignmentPlan,
  type NamedAuthority,
} from "./types";
import {
  ALL_JURISDICTIONS,
  SELECTABLE_JURISDICTIONS,
  withImpliedJurisdictions,
  type Jurisdiction,
} from "../types";
import {
  defaultGoverningSystems,
  SYSTEMS_BY_JURISDICTION,
  type LegalSystem,
} from "../legal-system";

const AUTHORITY_KINDS: NamedAuthority["kind"][] = ["us-code", "us-state", "us-case", "cfr", "uk-legislation", "other"];
const MAX_AUTHORITIES = 8;

/**
 * The legal systems this matter governs, kept inside the buckets that were
 * actually selected.
 *
 * A model naming `uk-sc` on a US-only search is not a Scottish matter, it is a
 * mistake, and admitting it would let the plan widen its own scope past the
 * picker. Anything outside the selected buckets is dropped.
 *
 * WHEN THE MODEL NAMES NOTHING, EVERY SYSTEM IN THE BUCKET IS ENGAGED. That is
 * deliberately the wide answer rather than the narrow one: an empty list would
 * filter every source away and produce a confident "there is no authority",
 * which is the single most damaging output this engine can produce. Failing
 * open costs precision; failing closed invents an absence of law.
 */
function governingSystems(value: unknown, jurisdictions: Jurisdiction[]): LegalSystem[] {
  // What the plan MAY name is the full bucket — a UK matter that genuinely turns
  // on retained EU case law is entitled to say so, and naming `eu` is what opens
  // EUR-Lex for it.
  const allowed = new Set(jurisdictions.flatMap((j) => SYSTEMS_BY_JURISDICTION[j]));
  const named = strings(value, 12, 20).filter((item): item is LegalSystem =>
    allowed.has(item as LegalSystem),
  );
  // What is engaged when it names NOTHING is narrower for an implied bucket:
  // `echr` yes, `eu` no. Shared with the engine's no-plan path so the two cannot
  // drift — see `defaultGoverningSystems`.
  return named.length > 0 ? [...new Set(named)] : defaultGoverningSystems(jurisdictions);
}

/**
 * Authorities the lawyer named, retained even where they are not resolvable.
 *
 * A citation with no provision cannot be fetched, and carrying it would put a
 * row in the retrieval report that never resolves — the reader would read
 * "targeted" and get nothing. The targeted lane now displays that miss safely
 * without guessing or issuing a request for an incomplete identity.
 */
function namedAuthorities(value: unknown): NamedAuthority[] {
  if (!Array.isArray(value)) return [];
  const out: NamedAuthority[] = [];
  for (const raw of value.slice(0, MAX_AUTHORITIES)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const citation = typeof item.citation === "string" ? item.citation.trim().slice(0, 200) : "";
    const kind = AUTHORITY_KINDS.includes(item.kind as NamedAuthority["kind"])
      ? (item.kind as NamedAuthority["kind"])
      : "other";
    if (!citation) continue;
    const field = (name: string): string | undefined => {
      const v = item[name];
      return typeof v === "string" && v.trim() ? v.trim().slice(0, 120) : undefined;
    };
    const authority: NamedAuthority = {
      citation,
      kind,
      title: field("title"),
      provision: field("provision"),
      instrument: field("instrument"),
      caseName: field("caseName"),
    };
    {
      // The citation is the authority's stable identity. Alignment may retain
      // a corporate suffix that a scenario's structured caseName omits (or
      // vice versa); keying US cases by caption would then spend two provider
      // calls on the same reporter citation. Exact-case resolution still uses
      // caseName after this merge, so deduplication does not loosen matching.
      const key = `${kind}:${citation.toLocaleLowerCase("en").replace(/[^a-z0-9]+/g, " ").trim()}`;
      if (!out.some((item) => `${item.kind}:${item.citation.toLocaleLowerCase("en").replace(/[^a-z0-9]+/g, " ").trim()}` === key)) {
        out.push(authority);
      }
    }
  }
  return out;
}

const MAX_ISSUES = 12;
const MAX_FACTS = 40;
const MAX_AMBIGUITIES = 8;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Alignment output was not an object.");
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string, max = 1_000): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Alignment output omitted ${name}.`);
  }
  return value.trim().slice(0, max);
}

function strings(value: unknown, max: number, itemMax = 300): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, itemMax))
    .filter(Boolean)
    .slice(0, max);
}

function idsUnique<T extends { id: string }>(items: T[], prefix: string): T[] {
  const seen = new Set<string>();
  return items.map((item, index) => {
    const candidate = item.id.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    const base = candidate || `${prefix}-${index + 1}`;
    let id = base;
    let suffix = 2;
    while (seen.has(id)) id = `${base}-${suffix++}`;
    seen.add(id);
    return { ...item, id };
  });
}

function facts(value: unknown, origin: AlignmentFact["origin"]): AlignmentFact[] {
  if (!Array.isArray(value)) return [];
  return idsUnique(
    value.slice(0, MAX_FACTS).map((raw, index) => {
      const item = record(raw);
      return {
        id: typeof item.id === "string" ? item.id : `fact-${index + 1}`,
        text: text(item.text, "fact text", 500),
        origin,
        material: item.material === true,
      };
    }),
    origin === "user-supplied" ? "fact" : "assumption",
  );
}

/**
 * The model's query for one issue, or "" when it did not give a usable one.
 *
 * FAILS OPEN in every direction. A missing, empty, non-string or absurdly long
 * value returns "", and the engine then distils the issue text as it always
 * did. A model that cannot write a query must cost the run a worse query, never
 * the issue.
 *
 * Field filters are stripped rather than rejected. The application appends the
 * court filter itself from the forum and governing systems, so a court_id the
 * model wrote as well would either duplicate that or fight it, and a filter on
 * a field this index does not have would return nothing at all. Silently
 * dropping the filter leaves a query that still searches for the right words.
 */
function searchQuery(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/[a-z_]+:\s*\S+/gi, " ")
    .replace(/\s+(?:AND|OR)\s*$/i, "")
    .replace(/^\s*(?:AND|OR)\s+/i, "")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // An unbalanced quote or bracket would be sent verbatim and match nothing.
  const balanced = (cleaned.match(/"/g)?.length ?? 0) % 2 === 0 &&
    (cleaned.match(/\(/g)?.length ?? 0) === (cleaned.match(/\)/g)?.length ?? 0);
  if (!balanced) return "";
  return cleaned.length >= 3 && cleaned.length <= 400 ? cleaned : "";
}

/**
 * The statute-index query: short, unquoted, no operators.
 *
 * govinfo ORs its terms, so length is the enemy — every extra word widens the
 * match. Anything sentence-shaped, or carrying the boolean syntax the case
 * index wants, is rejected back to "" and the issue prose is used instead. That
 * is no worse than the behaviour this replaces.
 */
function statuteQuery(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = value
    .replace(/[a-z_]+:\s*\S+/gi, " ")
    .replace(/["()]/g, " ")
    .replace(/(?:^| )(?:AND|OR|NOT)(?= |$)/g, " ")
    .replace(/[?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  // Ten words is already generous for an index that ORs them.
  const words = cleaned.split(" ");
  if (words.length > 10) return "";
  return cleaned.length >= 3 && cleaned.length <= 120 ? cleaned : "";
}

function issues(value: unknown): AlignmentIssue[] {
  if (!Array.isArray(value)) return [];
  const parsed = idsUnique(
    value.slice(0, MAX_ISSUES).map((raw, index) => {
      const item = record(raw);
      return {
        id: typeof item.id === "string" ? item.id : `issue-${index + 1}`,
        question: `${text(item.question, "issue question", 499).replace(/\?+$/, "")}?`,
        material: item.material !== false,
        rationale: text(item.rationale, "issue rationale", 500),
        searchQuery: searchQuery(item.searchQuery),
        statuteQuery: statuteQuery(item.statuteQuery),
      };
    }),
    "issue",
  );
  if (parsed.length <= 1) return parsed;
  // Counterauthority belongs inside each doctrinal issue. A catch-all adverse
  // authority row duplicates the issue tree, spends a provider slot, and can
  // never prove coverage of a distinct legal question.
  return parsed.filter((issue) => !(
    /\b(?:all )?(?:preceding|foregoing|above) (?:issues|questions)\b/i.test(issue.question) &&
    /\b(?:adverse|authority|authorities|defen[cs]e|arguments?|synthesi[sz])\b/i.test(issue.question)
  ));
}

function ambiguities(value: unknown): AlignmentAmbiguity[] {
  if (!Array.isArray(value)) return [];
  return idsUnique(
    value.slice(0, MAX_AMBIGUITIES).map((raw, index) => {
      const item = record(raw);
      return {
        id: typeof item.id === "string" ? item.id : `ambiguity-${index + 1}`,
        question: text(item.question, "ambiguity question", 500),
        whyItMatters: text(item.whyItMatters, "ambiguity rationale", 500),
        blocking: item.blocking === true,
      };
    }),
    "ambiguity",
  );
}

export function validateAlignmentPlan(value: unknown): AlignmentPlan {
  const raw = record(value);
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== "alignment-v2") {
    throw new Error("This research plan uses an outdated alignment schema.");
  }
  // Selectable first, so the plan cannot widen the run to a jurisdiction the
  // user did not choose; then implied, so a UK plan may name Convention issues
  // and have `echr` survive as a governing system below.
  const jurisdictions = withImpliedJurisdictions(
    strings(raw.jurisdictions, ALL_JURISDICTIONS.length)
      .filter((item): item is Jurisdiction =>
        ALL_JURISDICTIONS.includes(item as Jurisdiction),
      )
      .filter((item) => SELECTABLE_JURISDICTIONS.includes(item)),
  );
  const outputMode = ANALYSIS_MODES.includes(
    raw.outputMode as (typeof ANALYSIS_MODES)[number],
  )
    ? (raw.outputMode as AlignmentPlan["outputMode"])
    : "predictive";
  const recommendation = ALIGNMENT_RECOMMENDATIONS.includes(
    raw.recommendation as (typeof ALIGNMENT_RECOMMENDATIONS)[number],
  )
    ? (raw.recommendation as AlignmentPlan["recommendation"])
    : "clarification-required";

  const plan: AlignmentPlan = {
    schemaVersion: "alignment-v2",
    // Trimmed hard: this is a list label, and a model asked for eight words
    // will occasionally write a sentence. A trailing stop reads wrong in a list.
    // A label, not a finding. If the model omits it the plan is still perfectly
    // good research — every caller falls back to the understanding or the
    // question — so rejecting the whole plan over a missing name would trade a
    // complete piece of work for a cosmetic one. Trimmed hard because a model
    // asked for eight words occasionally writes a sentence, and a trailing stop
    // reads wrong in a list.
    matterTitle: typeof raw.matterTitle === "string"
      ? raw.matterTitle.trim().slice(0, 90).replace(/[.\s]+$/, "")
      : "",
    understanding: text(raw.understanding, "understanding", 1_500),
    jurisdictions,
    governingSystems: governingSystems(raw.governingSystems, jurisdictions),
    forum:
      typeof raw.forum === "string" && raw.forum.trim()
        ? raw.forum.trim().slice(0, 120)
        : undefined,
    namedAuthorities: namedAuthorities(raw.namedAuthorities),
    clientPerspective:
      typeof raw.clientPerspective === "string"
        ? raw.clientPerspective.trim().slice(0, 300)
        : "",
    proceduralPosture:
      typeof raw.proceduralPosture === "string"
        ? raw.proceduralPosture.trim().slice(0, 300)
        : "",
    asOfDate:
      typeof raw.asOfDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.asOfDate)
        ? raw.asOfDate
        : new Date().toISOString().slice(0, 10),
    outputMode,
    suppliedFacts: facts(raw.suppliedFacts, "user-supplied"),
    assumptions: facts(raw.assumptions, "system-assumption"),
    proposedIssues: issues(raw.proposedIssues),
    exclusions: strings(raw.exclusions, 12),
    ambiguities: ambiguities(raw.ambiguities),
    recommendation,
  };

  if (plan.proposedIssues.length === 0) {
    throw new Error("Alignment output contained no research issues.");
  }
  if (plan.jurisdictions.length === 0) {
    plan.recommendation = "clarification-required";
    if (!plan.ambiguities.some((item) => /jurisdiction/i.test(item.question))) {
      plan.ambiguities.unshift({
        id: "ambiguity-jurisdiction",
        question: "Which jurisdiction governs this matter?",
        whyItMatters: "The governing law controls which authorities are binding.",
        blocking: true,
      });
    }
  }
  if (plan.ambiguities.some((item) => item.blocking)) {
    plan.recommendation = "clarification-required";
  }

  return plan;
}
