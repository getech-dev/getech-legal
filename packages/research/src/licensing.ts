// The licence register.
//
// What each repository permits, what it requires in return, and whether this
// engine is allowed to do to it what it actually does.
//
// This file exists because a licence position kept in a code comment is a
// licence position nobody can audit. Every entry names the instrument, links it,
// and answers one question the rest of the engine cannot answer for itself:
// is COMPUTATIONAL USE permitted? Computational use is what this engine does to
// every source it touches — issue a programmatic search, pull the full document,
// select passages algorithmically, and pass them to a language model. Several
// repositories license reading and republishing freely while treating that
// pipeline as a separate grant.
//
// A provider whose entry says the permission has not been obtained is not
// called at all. Not rate-limited, not degraded: not called. The only way to
// comply with an exclusion is to not do the excluded thing.
//
// HONESTY RULE FOR THIS FILE: `reviewed` is the date someone read the actual
// licence text, and `computationalUse: "unreviewed"` means exactly that. An
// unreviewed entry is NOT treated as a prohibition — blocking every repository
// nobody has got round to reading would take the product offline — but it is
// surfaced as outstanding work rather than quietly assumed to be fine. Do not
// upgrade an entry to "granted" without putting the URL you read in `url` and
// the date you read it in `reviewed`.

import type { LegalSource, ProviderId } from "./types";

export type ComputationalUse =
  /** The licence covers programmatic retrieval and model processing on its face. */
  | "granted"
  /** The licence expressly excludes it. Separate permission is required. */
  | "not_granted"
  /** No express grant; we proceed on a stated legal position. See `note`. */
  | "asserted"
  /** Nobody has read the terms yet. Allowed, but owed a review. */
  | "unreviewed";

export type ProviderLicence = {
  /** The instrument by name, as it would be cited. */
  instrument: string;
  url: string;
  computationalUse: ComputationalUse;
  /**
   * The notice the licence requires wherever the material appears. Reproduced
   * verbatim — this is prescribed wording, not a description of the source, so
   * it is not ours to paraphrase.
   */
  attribution?: string;
  attributionUrl?: string;
  /** ISO date the licence text was actually read, or null if it has not been. */
  reviewed: string | null;
  note?: string;
};

/**
 * Set to true ONLY once The National Archives has granted a computational
 * analysis licence for Find Case Law, and put the reference in the note below.
 *
 * The application is free and there is a published route for it:
 * https://caselaw.nationalarchives.gov.uk/when-you-need-permission
 * caselawlicence@nationalarchives.gov.uk
 *
 * Until then the UK case-law sweep does not run. UK statutes are unaffected —
 * legislation.gov.uk is Open Government Licence v3.0, which does grant this.
 */
export const FIND_CASE_LAW_COMPUTATIONAL_LICENCE = false;

export const PROVIDER_LICENCES: Record<ProviderId, ProviderLicence> = {
  officialus: {
    instrument: "Official publisher terms; bounded individual retrieval only",
    url: "https://www.uscourts.gov/",
    computationalUse: "unreviewed", reviewed: null,
    note: "Publisher-specific terms vary. Curated origin checks do not grant reuse rights. No bulk ingestion or cross-matter full-text archive.",
  },
  judiciaryni: {
    instrument: "Open Government Licence v3.0",
    url: "https://www.judiciaryni.uk/crown-copyright",
    computationalUse: "granted",
    attribution: "Contains public sector information licensed under the Open Government Licence v3.0.",
    attributionUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    reviewed: "2026-07-31",
    note: "The Judiciary NI copyright notice makes website material available under OGL v3.0 unless otherwise indicated; judgment titles and source URLs remain visible in every result.",
  },
  scotcourts: {
    instrument: "Open Government Licence v3.0",
    url: "https://www.scotcourts.gov.uk/scts-crown-copyright-policy/",
    computationalUse: "granted",
    attribution: "Contains public sector information licensed under the Open Government Licence v3.0.",
    attributionUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    reviewed: "2026-07-31",
    note: "SCTS permits reuse of website information except logos, photographs and identified third-party material under OGL v3.0.",
  },
  findcaselaw: {
    instrument: "Open Justice Licence v2.0",
    url: "https://caselaw.nationalarchives.gov.uk/open-justice-licence/version/2",
    // Read 30 July 2026. The licence permits commercial exploitation and
    // incorporation into a product, and then excludes the one thing this engine
    // is: "This licence does not cover: computational analysis of the
    // Information (including indexing by search engines)." The permission page
    // spells out what that captures — "natural language processing of judgment
    // text", "text mining across large numbers of judgments", and "building
    // services or products using AI or large language models". Manual download
    // of an individual judgment stays inside the licence; this pipeline does not.
    computationalUse: FIND_CASE_LAW_COMPUTATIONAL_LICENCE ? "granted" : "not_granted",
    attribution: "Contains information licensed under the Open Justice - Licence v2.0.",
    attributionUrl: "https://caselaw.nationalarchives.gov.uk/open-justice-licence/version/2",
    reviewed: "2026-08-07",
    note: "Computational analysis needs a separate licence from The National Archives. Free to apply for; caselawlicence@nationalarchives.gov.uk.",
  },

  legislation: {
    instrument: "Open Government Licence v3.0",
    url: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    // Read 30 July 2026 via legislation.gov.uk's own copyright notice. OGL v3.0
    // grants copying, publishing, adapting and commercial exploitation with no
    // computational-analysis carve-out, which is the material difference from
    // the Open Justice Licence above. Attribution is a condition, not a courtesy.
    computationalUse: "granted",
    attribution:
      "Contains public sector information licensed under the Open Government Licence v3.0.",
    attributionUrl: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
    reviewed: "2026-07-30",
    note: "Content derived from EUR-Lex is reused under Commission Decision 2011/833/EU and carries its own terms.",
  },

  a2aj: {
    instrument: "Mixed — per-document upstream licence, shown on the desk",
    url: "https://api.a2aj.ca/docs",
    // Ife's position, on the record 29 July 2026: a judgment is public law, and
    // a website's terms of use do not convert the Crown's material into the
    // repository's property. Strongest for the federally constituted courts
    // (Reproduction of Federal Law Order), weakest for the provincial courts
    // whose King's Printers assert Crown copyright directly. Currently dormant:
    // Canada is a coming-soon jurisdiction, so nothing calls this provider.
    computationalUse: "asserted",
    reviewed: "2026-07-29",
    note: "82% of A2AJ case documents carry non-commercial upstream restrictions. Position is asserted, not granted — revisit before Canada is enabled.",
  },

  justicelaws: {
    instrument: "Reproduction of Federal Law Order, SI/97-5",
    url: "https://laws-lois.justice.gc.ca/eng/regulations/SI-97-5/FullText.html",
    // Permits reproduction of federal enactments without charge or permission,
    // conditional on accuracy and on not representing the copy as official.
    computationalUse: "granted",
    reviewed: "2026-07-30",
    note: "Conditional on accuracy and on not presenting the reproduction as the official version.",
  },

  courtlistener: {
    instrument: "CourtListener / Free Law Project terms of use",
    url: "https://www.courtlistener.com/terms/",
    computationalUse: "asserted",
    reviewed: "2026-07-30",
    attribution:
      "CourtListener data is provided by Free Law Project, which does not endorse or verify this analysis.",
    note:
      "Automated access uses the configured Getech account token, account-wide database-backed rate reservations, and honest attribution. A populated opinion field can still be fragmentary, so text completeness is independently gated.",
  },
  govinfo: {
    instrument: "govinfo public-domain and copyright policy",
    url: "https://www.govinfo.gov/about/policies",
    computationalUse: "granted",
    reviewed: "2026-07-30",
    note:
      "US Government works are generally public domain; third-party material embedded in a publication can retain copyright.",
  },
  ecfr: {
    instrument: "eCFR — US Government works",
    url: "https://www.ecfr.gov/reader-aids/information-and-policies",
    computationalUse: "granted",
    reviewed: "2026-07-30",
    note: "Federal regulatory text; the eCFR is authoritative but not the official legal edition.",
  },
  vaquill: {
    instrument: "Vaquill Developer API terms (commercial subscription)",
    url: "https://www.vaquill.ai/docs/introduction",
    // NOT read yet. The position here is stronger on its face than any other
    // entry in this file: Vaquill sells a developer API, metered in credits,
    // whose entire purpose is programmatic retrieval into another product, so
    // computational use is what is being bought rather than something the
    // licence has to be read to permit. That is still an inference, and this
    // file does not run on inferences. Read the subscription terms and record
    // the date. Watch specifically for redistribution limits on the retrieved
    // text and for anything about training or model input.
    computationalUse: "unreviewed",
    reviewed: null,
    note: "Outstanding: read the commercial terms, checking redistribution of retrieved text and any model-input restriction. Paid API whose stated purpose is programmatic access, so it runs meanwhile per the honesty rule above.",
  },
  openuslaw: {
    instrument: "CC BY 4.0 (compilation) over public-domain statutory text",
    url: "https://huggingface.co/datasets/vaquill/open-us-law",
    // Read 6 August 2026 from the dataset card and the mirror manifest at
    // oss-data-us.vaquill.ai/index.json, which states the split expressly:
    // "license_data": "CC-BY-4.0", "license_scripts": "Apache-2.0", over text
    // that is public domain under the government edicts doctrine (Georgia v.
    // Public.Resource.Org, 590 U.S. 255 (2020)). CC BY 4.0 grants reproduction,
    // adaptation and commercial use with no computational-analysis carve-out —
    // the material difference from the Open Justice Licence above — so the one
    // thing this engine does to every source it touches is covered on the face
    // of the licence rather than by inference.
    computationalUse: "granted",
    attribution:
      "State statutory text is retrieved from Getech's private Open US Law index. Source dataset by Vaquill AI, CC BY 4.0, snapshot v2026.07; verify against current official text.",
    attributionUrl: "https://huggingface.co/datasets/vaquill/open-us-law",
    reviewed: "2026-08-06",
    note:
      "Attribution is a CONDITION of the compilation licence, not a courtesy, and the snapshot version belongs in it: the corpus is a dated archive, so a notice that omits which snapshot was used misstates what the reader is looking at.",
  },
  federalregister: {
    instrument: "Federal Register (Office of the Federal Register) terms of use",
    url: "https://www.federalregister.gov/reader-aids/developer-resources",
    // NOT read yet, and marked accordingly. Federal Register documents are US
    // Government works and almost certainly sit where govinfo and the eCFR sit,
    // but "almost certainly" is the reasoning this file exists to stop. The
    // terms page could not be read on 3 August 2026: federalregister.gov serves
    // automated requests for its HTML pages a bot-block redirect, while the JSON
    // API answers normally. Someone needs to open that page in a browser and
    // upgrade this entry with the date they read it.
    computationalUse: "unreviewed",
    reviewed: null,
    note: "Outstanding: read the terms in a browser (the site bot-blocks automated fetches of its HTML) and record the date here. Runs meanwhile, per the honesty rule at the top of this file.",
  },
  canlii: {
    instrument: "CanLII API terms of use",
    url: "https://www.canlii.org/en/info/terms.html",
    computationalUse: "granted",
    reviewed: "2026-08-03",
    note:
      "API key issued after written acceptance: metadata only; no document content or full-text search; maximum 5,000 queries/day, 2 requests/second, and 1 request at a time.",
  },
  eurlex: {
    instrument: "Commission Decision 2011/833/EU",
    url: "https://eur-lex.europa.eu/content/legal-notice/legal-notice.html",
    computationalUse: "granted",
    reviewed: "2026-07-30",
    attribution: "Source: EUR-Lex. Reuse under Commission Decision 2011/833/EU.",
    note:
      "Commercial and non-commercial reuse is permitted unless a document states special third-party conditions; source acknowledgement and non-distortion apply.",
  },
  hudoc: {
    instrument: "Council of Europe / HUDOC terms",
    url: "https://www.echr.coe.int/disclaimer",
    computationalUse: "not_granted",
    reviewed: "2026-07-30",
    note:
      "The reviewed public material did not establish computational-reuse permission across HUDOC texts and translations. Withheld until the Council of Europe confirms the intended use.",
  },
};

/**
 * May the engine call this repository at all?
 *
 * Only an express exclusion stops a sweep. "unreviewed" runs — see the honesty
 * rule at the top of this file — but `unreviewedProviders()` lists them so the
 * gap stays visible instead of decaying into an assumption.
 */
export function computationalUsePermitted(provider: ProviderId): boolean {
  if (PROVIDER_LICENCES[provider].computationalUse !== "not_granted") return true;
  return localUnlicensedOverride(provider);
}

/**
 * A development-only override for a repository whose licence has not been granted.
 *
 * Ife's call, 31 July 2026, with the reasoning on the record: the work is local,
 * nothing is served to a user, and the UK sweep will not be enabled in a
 * deployed environment until The National Archives grants the computational
 * analysis licence (application CAS-343889-Z8K2M3).
 *
 * WHY THIS IS NOT JUST `FIND_CASE_LAW_COMPUTATIONAL_LICENCE = true`. That
 * constant is the licence REGISTER — it records what we have been granted, and
 * flipping it would make this file assert a licence that does not exist. The
 * register has to stay true, because it is the thing an auditor reads and the
 * thing the attribution notices are derived from. So the override sits beside
 * the register rather than inside it: `PROVIDER_LICENCES.findcaselaw` still
 * reads "not_granted" and the Open Justice notice is still attached to whatever
 * it returns.
 *
 * WHAT THE OVERRIDE DOES CHANGE is everything downstream of "may we call it" —
 * the sweep runs, and the desk therefore shows the repository as searchable.
 * That is deliberate. A repository that is being called must not be displayed as
 * one that is not; the failure mode this file exists to prevent is a lawyer
 * misreading coverage, and "withheld" over live results would be a worse lie
 * than "searchable". Visibility comes from `locallyOverriddenProviders()`
 * instead, which names every repository running on the override rather than a
 * licence.
 *
 * TWO LOCKS, because an override that can reach production is not an override:
 *   · it is refused outright when NODE_ENV is "production";
 *   · it requires an explicit opt-in env var, so it cannot be on by accident.
 */
function localUnlicensedOverride(provider: ProviderId): boolean {
  if (process.env.NODE_ENV === "production") return false;
  // A deployed preview or CI job is not a developer's local machine even when
  // NODE_ENV was misconfigured. Refuse ambiguous hosted execution explicitly.
  if (process.env.VERCEL !== undefined || process.env.CI !== undefined) return false;
  if (process.env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS === undefined) return false;
  return process.env.RESEARCH_LOCAL_UNLICENSED_PROVIDERS.split(",")
    .map((entry) => entry.trim())
    .includes(provider);
}

/**
 * Repositories running under the development override rather than a licence.
 *
 * Exposed so a check, a log line or a health view can say so out loud — the one
 * thing worse than a local override is a local override nobody can see.
 */
export function locallyOverriddenProviders(): ProviderId[] {
  return (Object.keys(PROVIDER_LICENCES) as ProviderId[]).filter(
    (p) =>
      PROVIDER_LICENCES[p].computationalUse === "not_granted" && localUnlicensedOverride(p),
  );
}

/** Providers whose terms nobody has read yet. Outstanding work, not a blocker. */
export function unreviewedProviders(): ProviderId[] {
  return (Object.keys(PROVIDER_LICENCES) as ProviderId[]).filter(
    (p) => PROVIDER_LICENCES[p].computationalUse === "unreviewed",
  );
}

export type Attribution = {
  provider: ProviderId;
  text: string;
  url?: string;
};

/**
 * The notices that must appear because of what this particular run used.
 *
 * Keyed off the sources actually retrieved, not off the provider list: a licence
 * requires acknowledgement where its material appears, so a run that surfaced
 * no UK legislation should not claim to contain any. Deduplicated by notice
 * text, because two providers can share one instrument.
 */
export function requiredAttributions(sources: LegalSource[]): Attribution[] {
  const seen = new Set<string>();
  const out: Attribution[] = [];
  for (const source of sources) {
    const licence = PROVIDER_LICENCES[source.provider];
    if (!licence?.attribution || seen.has(licence.attribution)) continue;
    seen.add(licence.attribution);
    out.push({
      provider: source.provider,
      text: licence.attribution,
      url: licence.attributionUrl,
    });
  }
  return out;
}

/** The same notices as one line, for a plain-text or single-line surface. */
export function attributionLine(sources: LegalSource[]): string {
  return requiredAttributions(sources)
    .map((a) => a.text)
    .join(" ");
}
