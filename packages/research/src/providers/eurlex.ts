// EUR-Lex via the CELLAR SPARQL endpoint — EU legislation and CJEU case law.
// No key required.
//
// A caveat worth stating plainly, because it shapes what this sweep can and
// cannot do: CELLAR indexes metadata, not full text. Matching therefore happens
// against document TITLES, and EU titles are unusually descriptive (a CJEU
// title carries the case number, the parties and the subject-matter keywords),
// so this works better than it sounds — but it is weaker retrieval than the
// full-text search behind CourtListener or legislation.gov.uk. The sweep
// reports that honestly rather than presenting itself as an equal.
//
// CELEX sectors used: 3 = legislation, 6 = case law.

import type { LegalSource } from "../types";
import { bestPassages, decodeEntities, queryTerms, scoreText, stripTags } from "./query-terms";

const SPARQL = "https://publications.europa.eu/webapi/rdf/sparql";
const ENG = "<http://publications.europa.eu/resource/authority/language/ENG>";
const SPARQL_TIMEOUT_MS = 35_000;
const TEXT_TIMEOUT_MS = 20_000;
const FULL_TEXT_DEPTH = 2;
const MAX_TEXT_CHARS = 1_500_000;

const EU_STOP = ["european", "europe", "union", "member", "state", "states", "community"];

type Row = { celex: string; title: string; date?: string; ecli?: string };

export async function searchEuLaw(query: string, limit = 6): Promise<LegalSource[]> {
  const terms = queryTerms(query, EU_STOP);
  if (terms.length === 0) return [];

  const perSector = Math.max(2, Math.ceil(limit / 2));
  const [legislation, caseLaw] = await Promise.all([
    sectorSearch("3", terms).catch(() => [] as Row[]),
    sectorSearch("6", terms).catch(() => [] as Row[]),
  ]);

  // Rank inside each sector on the full term set — the query only narrowed on
  // the two most distinctive words — then interleave so neither sector can
  // crowd the other out of a mixed question.
  const ranked = [rank(legislation, terms, perSector), rank(caseLaw, terms, perSector)];
  const picked: { row: Row; sector: "3" | "6" }[] = [];
  for (let i = 0; i < perSector; i += 1) {
    if (ranked[0][i]) picked.push({ row: ranked[0][i], sector: "3" });
    if (ranked[1][i]) picked.push({ row: ranked[1][i], sector: "6" });
  }
  const chosen = picked.slice(0, limit);
  if (chosen.length === 0) return [];

  const excerpts = await Promise.all(
    chosen.map((c, i) =>
      i < FULL_TEXT_DEPTH ? documentExcerpt(c.row.celex, terms).catch(() => "") : Promise.resolve(""),
    ),
  );

  return chosen.map(({ row, sector }, i) => {
    const isCase = sector === "6";
    return {
      id: `eur-${row.celex}`,
      provider: "eurlex" as const,
      jurisdiction: "eu" as const,
      // EU legislative instruments sit where statutes sit in a lawyer's mental
      // model — binding enacted law — so they are modelled as statutes rather
      // than as regulations in this engine's narrower sense.
      type: (isCase ? "case" : "statute") as LegalSource["type"],
      title: isCase ? caseTitle(row.title) : instrumentCitation(row.title) || truncate(row.title, 180),
      citation: isCase
        ? row.ecli || caseNumber(row.title) || `CELEX:${row.celex}`
        : instrumentCitation(row.title) || `CELEX:${row.celex}`,
      court: isCase ? courtOf(row.celex) : undefined,
      date: row.date,
      url: `https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:${row.celex}`,
      // "#" is CELLAR's field separator inside a title, not punctuation a
      // reader should ever see in an evidence excerpt.
      excerpt: excerpts[i] || truncate(decodeEntities(row.title).replace(/#/g, " — "), 700),
      // CELEX is how anything in EU law is actually looked up — it is the key
      // a reader needs to find this again, and nothing the model should reason
      // from. See `SourceNote`.
      meta: [{ label: "CELEX", value: row.celex }],
    };
  });
}

/**
 * Two terms narrow well; when a question's two most distinctive words never
 * co-occur in a title, one retry on the single most distinctive word keeps it
 * from coming back empty. Each round trip is about a second.
 */
async function sectorSearch(sector: "3" | "6", terms: string[]): Promise<Row[]> {
  const rows = await runQuery(sector, terms.slice(0, 2));
  if (rows.length > 0 || terms.length < 2) return rows;
  return runQuery(sector, terms.slice(0, 1));
}

async function runQuery(sector: "3" | "6", terms: string[]): Promise<Row[]> {
  // bif:contains hits Virtuoso's free-text index. The obvious alternative —
  // FILTER(CONTAINS(LCASE(?title), …)) — forces a full scan of every English
  // expression title in CELLAR: measured at ~35s per sector against ~1s here,
  // and with visibly worse hits, because the index ranks and the scan does not.
  const clause = terms.map((t) => `'${escapeFullText(t)}'`).join(" and ");

  const query = `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT DISTINCT ?celex ?title ?date ?ecli WHERE {
  ?e cdm:expression_uses_language ${ENG} ;
     cdm:expression_title ?title ;
     cdm:expression_belongs_to_work ?w .
  ?title bif:contains "${clause}" .
  ?w cdm:resource_legal_id_celex ?celex .
  OPTIONAL { ?w cdm:work_date_document ?date }
  OPTIONAL { ?w cdm:case-law_ecli ?ecli }
  FILTER(STRSTARTS(STR(?celex), "${sector}"))
} LIMIT 25`;

  const rows = await sparql(query);
  return dedupe(
    rows
      .map((r) => ({ celex: r.celex ?? "", title: r.title ?? "", date: r.date, ecli: r.ecli }))
      .filter((r) => r.celex && r.title),
  );
}

/**
 * A CJEU case reaches CELLAR more than once: the judgment itself (…CJ…/…TJ…)
 * and the notice summarising it in the Official Journal (…CA…/…TA…). They are
 * the same authority, so keep one — the judgment, which carries the ECLI.
 */
function dedupe(rows: Row[]): Row[] {
  const byCase = new Map<string, Row>();
  const out: Row[] = [];
  for (const row of rows) {
    const parts = /^(\d)(\d{4})([A-Z]{1,2})(\d+.*)$/.exec(row.celex);
    if (!parts) {
      out.push(row);
      continue;
    }
    const key = `${parts[1]}${parts[2]}${parts[3].slice(-1)}${parts[4]}`;
    const held = byCase.get(key);
    if (!held || rankDescriptor(row.celex) < rankDescriptor(held.celex)) byCase.set(key, row);
  }
  return [...out, ...byCase.values()];
}

/** Lower is preferred: the judgment beats the Official Journal notice. */
function rankDescriptor(celex: string): number {
  const d = /^\d{5}([A-Z]{1,2})/.exec(celex)?.[1] ?? "";
  if (/^(CJ|TJ|FJ)$/.test(d)) return 0;
  if (/^(CO|TO)$/.test(d)) return 1;
  if (/^(CA|TA)$/.test(d)) return 3;
  return 2;
}

async function sparql(query: string): Promise<Record<string, string | undefined>[]> {
  const body = new URLSearchParams({ query, format: "application/sparql-results+json" });
  const res = await fetch(SPARQL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/sparql-results+json",
    },
    body,
    signal: AbortSignal.timeout(SPARQL_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`EUR-Lex SPARQL HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: { bindings?: Record<string, { value?: string }>[] };
  };
  return (data.results?.bindings ?? []).map((binding) =>
    Object.fromEntries(Object.entries(binding).map(([k, v]) => [k, v?.value])),
  );
}

function rank(rows: Row[], terms: string[], take: number): Row[] {
  return rows
    .map((row) => ({ row, score: scoreText(row.title, terms) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, take)
    .map((r) => r.row);
}

/** Full text from EUR-Lex itself — CELLAR's resource endpoint does not serve it. */
async function documentExcerpt(celex: string, terms: string[]): Promise<string> {
  const res = await fetch(
    `https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:${encodeURIComponent(celex)}`,
    { signal: AbortSignal.timeout(TEXT_TIMEOUT_MS) },
  );
  if (!res.ok) return "";
  const html = (await res.text()).slice(0, MAX_TEXT_CHARS);
  const paragraphs = (
    html
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      .match(/<p\b[^>]*>[\s\S]*?<\/p>/g) ?? []
  ).map(stripTags);
  return bestPassages(paragraphs, terms);
}

/**
 * "Regulation (EU) 2015/848 of the European Parliament … on insolvency
 * proceedings (recast)" → "Regulation (EU) 2015/848". The formal designation is
 * how the instrument is cited; the rest of the title is description.
 */
function instrumentCitation(title: string): string | null {
  const m =
    /((?:Council\s+|Commission\s+)?(?:Implementing\s+|Delegated\s+)?(?:Regulation|Directive|Decision|Recommendation)\s*(?:\((?:EU|EC|EEC|Euratom)(?:,\s*Euratom)?\)\s*)?(?:No\s*)?\d{1,4}\/\d{2,4}(?:\/(?:EU|EC|EEC|Euratom))?)/i.exec(
      decodeEntities(title),
    );
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}

function caseNumber(title: string): string | null {
  const m = /\b(Joined\s+Cases?|Cases?)\s+([CTF]-\d+\/\d+(?:\s*(?:,|and)\s*[CTF]-\d+\/\d+)*)/i.exec(
    decodeEntities(title),
  );
  return m ? `${m[1].replace(/\s+/g, " ")} ${m[2].replace(/\s+/g, " ")}`.trim() : null;
}

/**
 * CJEU titles are one long official blurb, in two shapes:
 *   judgment — "Judgment of the Court…#Kirtruna SL v Red Elite…#…#Case C-313/07."
 *   OJ notice — "Case C-126/16: Judgment of the Court… — Federatie … v Smallsteps BV (…)"
 * The parties are the part a reader recognises, so lead with them and keep the
 * case number alongside. An unfamiliar shape falls back to a truncated title
 * rather than a guess.
 */
function caseTitle(rawTitle: string): string {
  const title = decodeEntities(rawTitle);
  const number = caseNumber(title);

  const parties = title.includes("#")
    ? title
        .split("#")
        .map((segment) => segment.trim().replace(/\.$/, ""))
        .find((segment) => / v /i.test(segment) && !/^Judgment|^Order|^Opinion/i.test(segment))
    : /—\s*([^—(]*?\s+v\s+[^—(]*?)\s*(?:\(|$)/i.exec(title)?.[1]?.trim();

  if (parties && number) return `${truncate(parties, 140)} (${number})`;
  if (parties) return truncate(parties, 180);
  if (number) return `${number}${/Judgment/i.test(title) ? " — Judgment" : ""}`;
  return truncate(title, 180);
}

/** The CELEX descriptor names the court: 6-YYYY-TJ-… is the General Court. */
function courtOf(celex: string): string {
  const descriptor = /^6\d{4}([A-Z]{2})/.exec(celex)?.[1] ?? "";
  if (descriptor.startsWith("T")) return "General Court";
  if (descriptor.startsWith("F")) return "Civil Service Tribunal";
  return "Court of Justice of the European Union";
}

function truncate(s: string, n: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length > n ? `${clean.slice(0, n - 1)}…` : clean;
}

function escapeLiteral(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * bif:contains carries its own query language inside the string, where quotes
 * and operators are syntax rather than text. Query terms are already reduced to
 * letters, digits and hyphens; this makes that a guarantee rather than an
 * assumption, so a stray character cannot turn into an injected operator.
 */
function escapeFullText(s: string): string {
  return s.replace(/[^a-z0-9-]/gi, "");
}

/**
 * Does this European Case Law Identifier exist? Used by the verifier.
 * true — resolved · false — no such ECLI · null — lookup unavailable.
 */
export async function resolveEcli(ecli: string): Promise<boolean | null> {
  try {
    const rows = await sparql(
      `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?celex WHERE {
  ?w cdm:case-law_ecli ?ecli ; cdm:resource_legal_id_celex ?celex .
  FILTER(STR(?ecli) = "${escapeLiteral(ecli.trim())}")
} LIMIT 1`,
    );
    return rows.length > 0;
  } catch {
    return null;
  }
}

/** Same contract as resolveEcli, for a bare CELEX number. */
export async function resolveCelex(celex: string): Promise<boolean | null> {
  try {
    const rows = await sparql(
      `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?w WHERE {
  ?w cdm:resource_legal_id_celex ?celex .
  FILTER(STR(?celex) = "${escapeLiteral(celex.trim().toUpperCase())}")
} LIMIT 1`,
    );
    return rows.length > 0;
  } catch {
    return null;
  }
}

export function eurLexConnected(): { connected: boolean; detail: string } {
  return {
    connected: true,
    detail: "Public CELLAR SPARQL — no key required (title-level matching)",
  };
}
