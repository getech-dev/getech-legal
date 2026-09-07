// Which legal system produced this source.
//
// `LegalSource.jurisdiction` has four values — us, ca, uk, eu. A single run's
// real records span roughly sixty systems. That gap is the cause of every
// retrieval failure measured on 31 July 2026, and the evidence is in
// docs/legal-system-ledger.md:
//
//   · a Birmingham warehouse matter returned The Insolvency (Northern Ireland)
//     Order 1989 and the Act of Sederunt (Rules of the Court of Session), because
//     both are `uk`;
//   · an Arizona Chapter 11 matter returned 29 state-court decisions from twelve
//     states — including the Texas Court of CRIMINAL Appeals and a Louisiana
//     civil-law decision — and zero Arizona courts, zero Ninth Circuit, because
//     all of them are `us`.
//
// Every rule below was written against a value read out of a real retrieved
// record, not from a spec. Where a signal proved insufficient in the real data,
// the comment says so — see `uksi` and `NCN_UK`.

import { impliedBy } from "./types";
import type { Jurisdiction, LegalSource, ProviderId } from "./types";

/**
 * A body of law with its own authority, expressed finely enough to filter on.
 *
 * Deliberately NOT an exhaustive enumeration of every court. It is the coarsest
 * split at which one authority stops binding another — which is the only
 * question retrieval needs to answer.
 */
export type LegalSystem =
  /** Federal United States: the Code, the CFR, and the federal courts. */
  | "us-fed"
  /** A US state's own law and courts. `detail` carries the state. */
  | "us-state"
  /** A UK court or instrument whose reach we could not narrow below the Union. */
  | "uk-wide"
  | "uk-ew"
  | "uk-sc"
  | "uk-ni"
  | "ca-fed"
  | "ca-prov"
  | "eu"
  /** Council of Europe, not the EU. Kept apart because it is a different order. */
  | "echr"
  /** The signal was absent or unrecognised. Never silently treated as anything. */
  | "unresolved";

/**
 * How confident the tag is in its own provenance.
 *
 * `declared` means the source itself said so — CLML's RestrictExtent is the
 * legislature's own statement of where a provision reaches. `inferred` means we
 * read it off a court name, a URL slug or an instrument's title. The two must
 * not be weighed as equal: a declared extent settles the question, an inference
 * is a good guess that a lawyer may need to overrule. Anything that reports on
 * this classification should be able to say which it was looking at.
 */
export type SystemBasis = "declared" | "inferred";

export type SystemTag = {
  /**
   * Every system this source's authority reaches.
   *
   * Usually one. UK legislation is routinely several: the Insolvency Act 1986
   * declares s. 178 as extending to England, Wales and Scotland — one provision,
   * three systems, and pointedly not Northern Ireland.
   */
  systems: LegalSystem[];
  basis: SystemBasis;
  /** The state, province, circuit or court the signal named, where it named one. */
  detail?: string;
  /** Which field decided it, so a wrong tag can be traced to its evidence. */
  signal: "extent" | "provider" | "court" | "url" | "citation" | "none";
};

const UNRESOLVED: SystemTag = { systems: ["unresolved"], basis: "inferred", signal: "none" };

/** Every US federal circuit as CourtListener actually spells them. */
const CIRCUIT =
  /Court of Appeals for the (First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth|Eleventh|D\.?C\.?|Federal) Circuit/i;

/**
 * A federal court, as the real `court` strings spell it.
 *
 * Read off actual records: "United States Bankruptcy Court, W.D. Texas",
 * "United States Court of Federal Claims", "District Court, D. Puerto Rico".
 * The bare "District Court, …" form matters — it has no "United States" prefix
 * and would otherwise fall through to `us-state`.
 */
const US_FEDERAL_COURT =
  /^(Supreme Court of the United States|United States (Bankruptcy Court|Bankruptcy Appellate Panel|District Court|Court of Federal Claims|Court of International Trade|Tax Court|Court of Appeals for (Veterans Claims|the Armed Forces))|Bankruptcy Appellate Panel|District Court,\s*([EWNSMD]\.?(\s*D\.)?|D\.)|Bankruptcy Court,\s*([EWNSMD]\.?(\s*D\.)?|D\.)|Judicial Panel)/i;

/** Scots instruments hide under UK-wide slugs. These names are the real tell. */
const SCOTTISH_NAME = /\b(Sederunt|Court of Session|Scotland|Scottish|Sheriff Appeal)\b/i;
const NI_NAME = /\bNorthern Ireland\b/i;
/** Wales-only instruments exist under uksi/wsi; England & Wales still governs. */
const WELSH_NAME = /\b(Wales|Cymru)\b/i;
/**
 * An instrument that names England as its own territory.
 *
 * Deliberately narrow. `\bEngland\b` on its own matches "Bank of England" and
 * every case with that party — see the note at its use site. This wants the
 * forms legislation actually uses to declare England-only application:
 * "(England)" in a title, "England and Wales" as a phrase, and the Civil
 * Procedure Rules, which govern England and Wales and nowhere else.
 */
const ENGLAND_ONLY_NAME = /(\(England\)|\bEngland and Wales\b|\bCivil Procedure Rules\b)/i;

/** Neutral-citation court codes, by the system whose courts issue them. */
const NCN_EW = /\b(EWCA|EWHC|EWFC|EWCOP|EWCC)\b/;
const NCN_NI = /\b(NICA|NIQB|NIFam|NICh|NIMaster|NICC)\b/;
const NCN_SC = /\b(CSOH|CSIH|HCJAC|HCJ|SAC|SLT)\b/;
/**
 * Courts that sit above, or across, all three UK systems.
 *
 * THIS SET IS A CORRECTION. The first version of this file put UKSC and UKPC in
 * NCN_EW, which is wrong in a way that would have caused the exact failure the
 * file exists to prevent: the Supreme Court hears civil appeals from the Court
 * of Session and appeals from Northern Ireland, so `[2019] UKSC 41` may be a
 * judgment on Scots law that would have been tagged England & Wales and then
 * offered as English authority. The neutral citation names the court, and this
 * court's own name does not name a system.
 *
 * The honest answer is that the NCN alone cannot narrow these below the Union,
 * so they resolve to `uk-wide` — admitted for any UK matter rather than
 * mis-attributed to one. The tribunals sit here for the same reason.
 */
const NCN_UK = /\b(UKSC|UKPC|UKUT|UKFTT|UKIPTRIB|UKEAT|UKAIT)\b/;
const NCN_CA = /\b(SCC|FCA|FC|ONCA|ONSC|BCCA|BCSC|ABCA|ABKB|SKCA|MBCA|NSCA|NBCA|QCCA|QCCS)\b/;

/** legislation.gov.uk encodes the system in the first path segment. */
const UK_SLUG: Record<string, LegalSystem> = {
  ukpga: "uk-wide",
  ukla: "uk-wide",
  uksi: "uk-wide", // NOT sufficient on its own — see resolveUk.
  nisi: "uk-ni",
  nia: "uk-ni",
  nisr: "uk-ni",
  apni: "uk-ni",
  mnia: "uk-ni",
  asp: "uk-sc",
  ssi: "uk-sc",
  aosp: "uk-sc",
  asc: "uk-ew", // Act of Senedd Cymru — Wales sits inside England & Wales.
  wsi: "uk-ew",
  anaw: "uk-ew",
  mwa: "uk-ew",
};

/** Providers whose entire corpus belongs to one system, by construction. */
const PROVIDER_SYSTEM: Partial<Record<ProviderId, LegalSystem>> = {
  govinfo: "us-fed",
  ecfr: "us-fed",
  federalregister: "us-fed",
  // The one US provider that is NOT federal. Its corpus filter requests state
  // statutes, state regulations, state constitutions and state court rules and
  // nothing else, so every source it returns is state law by construction.
  vaquill: "us-state",
  openuslaw: "us-state",
  eurlex: "eu",
  hudoc: "echr",
  justicelaws: "ca-fed",
  scotcourts: "uk-sc",
  judiciaryni: "uk-ni",
};

/**
 * CLML extent tokens, as legislation.gov.uk writes them, to legal systems.
 *
 * England and Wales are separate tokens and one legal system — a provision
 * extending to England alone is still English law, administered by the courts
 * of England and Wales, so both map to `uk-ew`.
 */
const EXTENT_SYSTEM: Record<string, LegalSystem> = {
  E: "uk-ew",
  W: "uk-ew",
  S: "uk-sc",
  "N.I.": "uk-ni",
  NI: "uk-ni",
};

/** The systems a declared territorial extent reaches. Empty if unrecognised. */
export function systemsFromExtent(extent: string): LegalSystem[] {
  const out: LegalSystem[] = [];
  for (const token of extent.split("+")) {
    const system = EXTENT_SYSTEM[token.trim()];
    if (system && !out.includes(system)) out.push(system);
  }
  return out;
}

function resolveUs(source: LegalSource): SystemTag {
  const court = (source.court ?? "").trim();
  if (!court) {
    // A US case with no court is unresolvable. It must NOT default to federal:
    // guessing federal on a state decision is exactly the error being fixed.
    return UNRESOLVED;
  }
  const circuit = CIRCUIT.exec(court);
  if (circuit) {
    return {
      systems: ["us-fed"],
      basis: "inferred",
      detail: `${circuit[1]} Circuit`,
      signal: "court",
    };
  }
  if (US_FEDERAL_COURT.test(court)) {
    const district = /,\s*([EWNSMD]\.?\s?D\.?\s+[A-Za-z .]+|D\.\s+[A-Za-z .]+)$/.exec(court);
    return {
      systems: ["us-fed"],
      basis: "inferred",
      detail: district?.[1]?.trim(),
      signal: "court",
    };
  }
  return { systems: ["us-state"], basis: "inferred", detail: court, signal: "court" };
}

function resolveUk(source: LegalSource): SystemTag {
  // The instrument's own declaration of where it reaches, which is the only
  // signal here that is law rather than inference. Provision-level, because
  // provisions are what this engine retrieves and one Act can carry several
  // extents — see providers/legislation.ts.
  if (source.extent) {
    const systems = systemsFromExtent(source.extent);
    if (systems.length > 0) {
      return { systems, basis: "declared", detail: source.extent, signal: "extent" };
    }
  }

  const name = `${source.title} ${source.citation ?? ""}`;

  // Neutral citations name their own court and are the strongest inference.
  if (NCN_NI.test(name)) return { systems: ["uk-ni"], basis: "inferred", signal: "citation" };
  if (NCN_SC.test(name)) return { systems: ["uk-sc"], basis: "inferred", signal: "citation" };
  if (NCN_EW.test(name)) return { systems: ["uk-ew"], basis: "inferred", signal: "citation" };
  if (NCN_UK.test(name)) return { systems: ["uk-wide"], basis: "inferred", signal: "citation" };

  const slug = /legislation\.gov\.uk\/([a-z]+)\//.exec(source.url)?.[1];
  const bySlug = slug ? UK_SLUG[slug] : undefined;

  // THE RULE THAT THE REAL DATA FORCED. A UK-wide slug is not proof of UK-wide
  // reach: `uksi` returned the Act of Sederunt (Rules of the Court of Session
  // 1994), which is Scottish. Resolving on the slug alone would have closed the
  // Northern Ireland leak and left Scotland wide open. The instrument's own name
  // overrides the slug wherever it names a nation.
  if (NI_NAME.test(name)) return { systems: ["uk-ni"], basis: "inferred", signal: "citation" };
  if (SCOTTISH_NAME.test(name)) return { systems: ["uk-sc"], basis: "inferred", signal: "citation" };
  if (bySlug === "uk-wide" && WELSH_NAME.test(name)) {
    return { systems: ["uk-ew"], basis: "inferred", signal: "citation" };
  }
  // An England-only instrument, by its own name. LAST among the name rules and
  // below both the declared extent and the neutral citations, because this is
  // the weakest signal in the file and it was briefly the strongest.
  //
  // Placed at the top, it did the two things this module exists to prevent.
  // `[2019] CSOH 41  Bank of England v Macleod` resolved to England & Wales —
  // "Bank of England" is not exotic in commercial litigation, and the tag then
  // dropped a Court of Session judgment from a Scottish matter and offered it to
  // an English one. And a provision declaring RestrictExtent="E+W+S+N.I." whose
  // marginal note read "Application to England and Wales" came back `uk-ew`,
  // `basis: "inferred"` — an inference overruling the legislature's own
  // statement of extent, with the basis field reporting the wrong provenance.
  //
  // A nation's name inside a title is evidence about the instrument only when
  // nothing better has spoken. Here, nothing better has.
  if (ENGLAND_ONLY_NAME.test(name)) {
    return { systems: ["uk-ew"], basis: "inferred", signal: "citation" };
  }

  if (bySlug) return { systems: [bySlug], basis: "inferred", signal: "url" };
  return UNRESOLVED;
}

/** The system that produced a source, from the fields it already carries. */
export function systemOf(source: LegalSource): SystemTag {
  // Extent is checked before the provider shortcut so that a declared extent
  // always wins: `legislation` is not in PROVIDER_SYSTEM precisely because its
  // corpus spans all four UK systems, but the ordering should not depend on
  // that staying true.
  if (source.jurisdiction === "uk" && source.extent) return resolveUk(source);
  if (source.provider === "officialus" && source.officialProvenance) {
    return { systems: [source.officialProvenance.system], basis: "declared", signal: "provider", detail: source.officialProvenance.state };
  }
  const byProvider = PROVIDER_SYSTEM[source.provider];
  if (byProvider) return { systems: [byProvider], basis: "inferred", signal: "provider" };

  if (source.jurisdiction === "uk") return resolveUk(source);

  switch (source.jurisdiction) {
    case "us":
      return resolveUs(source);
    case "ca": {
      const name = `${source.title} ${source.citation ?? ""}`;
      return NCN_CA.test(name)
        ? {
            systems: ["ca-prov"],
            basis: "inferred",
            detail: source.court,
            signal: "citation",
          }
        : UNRESOLVED;
    }
    case "eu":
      return { systems: ["eu"], basis: "inferred", signal: "provider" };
    default:
      return UNRESOLVED;
  }
}

/**
 * Does a source belong to a system this matter engages?
 *
 * A source reaching several systems is engaged if ANY of them is engaged — that
 * is what a multi-nation extent means. `uk-wide` is admitted for any UK matter
 * because it marks a source we could not narrow, not one we know to be
 * universal. `unresolved` is admitted rather than dropped: the filter exists to
 * exclude the demonstrably wrong system, and silently deleting everything we
 * could not classify would trade a precision problem for a recall problem — the
 * worse of the two for legal research.
 */
export function engagedBy(tag: SystemTag, engaged: LegalSystem[]): boolean {
  if (tag.systems.includes("unresolved")) return true;
  if (tag.systems.some((system) => engaged.includes(system))) return true;
  if (tag.systems.includes("uk-wide") && engaged.some((s) => s.startsWith("uk-"))) return true;
  return false;
}

/**
 * How much weight an authority carries for a matter, before relevance.
 *
 * A decision from an unrelated legal system is not authority on the question at
 * all, so it is heavily discounted. Being ON the governing system earns only a
 * small uplift.
 *
 * WHY THE UPLIFT IS SMALL, AND WHY THERE IS NO "IT IS A STATUTE" BONUS. The first
 * version of this function returned 1.6 for a statute or regulation in the
 * governing system, on the reasoning that the governing instrument outranks what
 * interprets it. Run against the real Arizona records, that gave its HIGHEST
 * weight to `32 C.F.R. § 644.529` — a military land-acquisition regulation that
 * was pure noise, and which BM25 had already ranked fourth because it repeats the
 * word "lease". The rule promoted the exact garbage it was meant to outrank.
 *
 * The lesson is that system and instrument type say nothing about topicality. A
 * federal regulation about army real estate is no more on point for a bankruptcy
 * lease question than an Oregon state case is — and a bonus keyed to "federal
 * regulation" cannot tell them apart. So this function now does one thing only:
 * it discounts the wrong system. Getting the RIGHT statute is the job of asking a
 * precise question, not of weighting a vague one — which is why per-issue
 * retrieval is the other half of this fix and not an optional extra.
 */
export function authorityWeight(tag: SystemTag, governing: LegalSystem[]): number {
  const onSystem = tag.systems.some((s) => governing.includes(s) || s === "uk-wide");
  if (onSystem) return 1.15;
  if (tag.systems.includes("unresolved")) return 1;
  // Another system's law. Persuasive at best, and frequently not even that.
  return 0.4;
}

/**
 * What an IMPLIED bucket contributes to a plan that names no governing system.
 *
 * The `eu` bucket rides along with a UK selection so that both European
 * repositories are reachable, but the two halves of it do not deserve the same
 * standing on a UK matter and this is where they part company.
 *
 * `echr` is engaged by default because the Convention is UK law — the Human
 * Rights Act 1998 domesticated it, so Strasbourg authority is not another
 * system's law and must not be discounted as such.
 *
 * `eu` is deliberately absent. The UK left the Union, and the EU-derived
 * legislation that still binds is published as UK law on legislation.gov.uk,
 * which this engine already searches under licence — so EUR-Lex adds CJEU case
 * law and little else to a UK matter. Engaging it by default would hand every EU
 * document the on-system weight of 1.15 instead of 0.4 on questions with no EU
 * dimension at all, which is the promotion-of-noise this file's `authorityWeight`
 * comment was written about. A plan that genuinely turns on retained EU case law
 * may still NAME `eu`, and `providerAppliesToSystems` opens EUR-Lex when it does.
 */
export const IMPLIED_ENGAGED_SYSTEMS: Partial<Record<Jurisdiction, LegalSystem[]>> = {
  eu: ["echr"],
};

/**
 * What a scope engages when nothing has said otherwise.
 *
 * Two callers, and they must not drift apart: the alignment validator uses it
 * when a plan names no governing system, and the engine uses it when there is no
 * plan at all. Before this existed the second case passed an empty list, and
 * `providerAppliesToSystems` fails open on empty — so an unplanned UK run reached
 * EUR-Lex, which is exactly what carrying Europe with the UK is not supposed to
 * mean. Failing open is right in general (filtering all law away on a vague plan
 * would invent an absence of law); it is wrong as a way of ADDING another
 * system's law, and this is the difference.
 */
export function defaultGoverningSystems(
  jurisdictions: readonly Jurisdiction[],
): LegalSystem[] {
  return [
    ...new Set(
      jurisdictions.flatMap((j) => {
        // The narrowing applies to a bucket that CAME ALONG, not to one that is
        // the subject. `["uk","eu"]` is a UK matter carrying Strasbourg, so `eu`
        // contributes `echr` only. A scope of `["eu"]` on its own is a question
        // about European law, and answering it without EUR-Lex would be absurd —
        // so the carrier has to be present for the narrowing to bite.
        const carrier = impliedBy(j);
        const cameAlong = carrier !== undefined && jurisdictions.includes(carrier);
        return cameAlong
          ? (IMPLIED_ENGAGED_SYSTEMS[j] ?? [])
          : SYSTEMS_BY_JURISDICTION[j];
      }),
    ),
  ];
}

/** The systems a country bucket can resolve to, for validating a plan. */
export const SYSTEMS_BY_JURISDICTION: Record<Jurisdiction, LegalSystem[]> = {
  us: ["us-fed", "us-state"],
  ca: ["ca-fed", "ca-prov"],
  uk: ["uk-wide", "uk-ew", "uk-sc", "uk-ni"],
  eu: ["eu", "echr"],
};
