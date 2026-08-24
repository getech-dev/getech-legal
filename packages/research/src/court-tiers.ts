/**
 * Where a court sits in its state hierarchy, taken from CourtListener's own
 * declaration rather than inferred from the court's name.
 *
 * WHY THIS FILE EXISTS. Reading a court's rank off its name is guesswork, and it
 * has been wrong in both directions on live runs. New York is the standing
 * example: its trial court is the "Supreme Court", its court of last resort is
 * the "Court of Appeals", so a name reader that assumes "supreme = highest"
 * reported a Westchester County trial decision as "the state's highest court,
 * binding throughout new york" while demoting the actual Court of Appeals to
 * intermediate. Presenting a trial decision as binding authority is the specific
 * failure this programme exists to prevent.
 *
 * WHERE THE DATA COMES FROM. CourtListener's `/api/rest/v4/courts/` endpoint
 * declares a `jurisdiction` code per court. The search API returns `court_id` on
 * every hit, so the tier is a table lookup at zero runtime cost. Fetched
 * 2026-08-20, restricted to `in_use` courts.
 *
 * WHY `SA` IS NOT COPIED WHOLESALE. `jurisdiction: "S"` means a state court of
 * last resort and is used as-is. `jurisdiction: "SA"` is NOT "intermediate
 * appellate court" — CourtListener files several genuine TRIAL courts under it,
 * confirmed against the full names it serves:
 *
 *   connsuperct      Connecticut Superior Court
 *   delsuperct       Superior Court of Delaware
 *   delch            Court of Chancery of Delaware
 *   delorphct        Orphan's Court of Delaware
 *   calappdeptsuper  Appellate Division of the Superior Court of California
 *
 * Mapping `SA` straight to "binding intermediate appellate court" would relabel
 * Delaware Chancery and Connecticut Superior as binding authority — the New York
 * bug again, moved to other states. So `SA` is curated: an id is admitted as
 * intermediate only once its CourtListener full name has been read and confirms
 * it. The `superct` fragment alone cannot decide it, because Pennsylvania's
 * Superior Court IS an intermediate appellate court while Connecticut's,
 * Delaware's and North Carolina's are trial courts.
 *
 * An id absent from every table below returns `null`, and the caller falls back
 * to name-based inference. Absence is normal and is not evidence of anything:
 * the citation-lookup path carries no court id at all (verified — CourtListener
 * clusters return neither `court` nor `court_id`).
 */

export type CourtTier = "highest" | "intermediate" | "trial";

/**
 * CourtListener `jurisdiction: "S"` — a state court of last resort. Used as
 * declared. Two entries look surprising and are correct: Texas splits its final
 * appeal in two, so `tex` and `texcrimapp` are both courts of last resort; and
 * `kyctapphigh` is the Kentucky Court of Appeals as it existed before 1976, when
 * it was that state's highest court.
 */
const HIGHEST = new Set([
  "ala", "alaska", "ariz", "ark", "cal", "colo", "conn", "dc", "del", "fla",
  "ga", "haw", "idaho", "ill", "ind", "iowa", "kan", "ky", "kyctapphigh", "la",
  "mass", "md", "me", "mich", "minn", "miss", "mo", "mont", "nc", "nd",
  "neb", "nev", "nh", "nj", "nm", "ny", "ohio", "okla", "or", "pa",
  "ri", "sc", "sd", "tenn", "tex", "texcrimapp", "utah", "va", "vt", "wash",
  "wis", "wva", "wyo",
]);

/**
 * Curated from `jurisdiction: "SA"`. Every id here has had its CourtListener
 * full name read and confirmed as an intermediate appellate court.
 */
const INTERMEDIATE = new Set([
  "alacivapp",    // Court of Civil Appeals of Alabama
  "alacrimapp",   // Court of Criminal Appeals of Alabama
  "alactapp",     // Alabama Court of Appeals
  "alaskactapp",  // Court of Appeals of Alaska
  "arizctapp",    // Court of Appeals of Arizona
  "arkctapp",     // Court of Appeals of Arkansas
  "calctapp",     // California Court of Appeal
  "coloctapp",    // Colorado Court of Appeals
  "connappct",    // Connecticut Appellate Court
  "nyappdiv",     // Appellate Division of the Supreme Court of the State of New York
  "nyappterm",    // Appellate Terms of the Supreme Court of New York
]);

/**
 * Filed by CourtListener under `SA`, but trial courts as a matter of law. Listed
 * explicitly rather than merely omitted, so that a later widening of the
 * intermediate table cannot quietly sweep them in.
 */
const TRIAL = new Set([
  "calappdeptsuper", // Appellate Division of the Superior Court of California
  "connsuperct",     // Connecticut Superior Court
  "delch",           // Court of Chancery of Delaware
  "delorphct",       // Orphan's Court of Delaware
  "delsuperct",      // Superior Court of Delaware
]);

/**
 * The declared tier for a CourtListener court id, or `null` when the id is
 * unknown, uncurated, or absent. `null` means "this table has nothing to say" —
 * never "this court binds nobody".
 */
export function declaredCourtTier(providerCourtId?: string): CourtTier | null {
  const id = providerCourtId?.trim().toLowerCase();
  if (!id) return null;
  if (HIGHEST.has(id)) return "highest";
  if (INTERMEDIATE.has(id)) return "intermediate";
  if (TRIAL.has(id)) return "trial";
  return null;
}
