// Legal-system resolution — does retrieval know WHICH law it retrieved?
//
// `LegalSource.jurisdiction` has four values and the real records span roughly
// sixty legal systems. These checks hold the line on the two failures that gap
// actually caused, both measured on 31 July 2026 and both preserved as manifests
// beside this file:
//
//   · a Birmingham warehouse matter came back citing The Insolvency (Northern
//     Ireland) Order 1989 and the Act of Sederunt;
//   · a Phoenix Chapter 11 matter came back with 29 state-court decisions from
//     twelve states, nothing from Arizona or the Ninth Circuit, and no § 365.
//
// The manifests carry the classifier's INPUTS only — id, provider, jurisdiction,
// type, title, citation, court, url — plus a hash and length of each excerpt.
// The excerpt text itself is deliberately not stored: it is licensed source
// material, and the classifier never reads it, so keeping it would be a licence
// risk in exchange for nothing.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LegalSource } from "../../src/types";
import {
  authorityWeight,
  engagedBy,
  systemOf,
  systemsFromExtent,
  type LegalSystem,
} from "../../src/legal-system";
import { extentAt, extentScopes } from "../../src/providers/legislation";
import { group, heading, invariant, invariantTrue, note, observed } from "./harness";

type ManifestRecord = Omit<LegalSource, "excerpt" | "citation" | "court"> & {
  citation: string | null;
  court: string | null;
  excerptHash: string;
  excerptChars: number;
};

type Manifest = {
  matter: string;
  expectedGoverningSystem: LegalSystem;
  mustExclude?: string[];
  mustRetrieve?: string[];
  knownFailure?: string;
  counts: { retrieved: number; findings: number };
  sources: ManifestRecord[];
};

function manifest(name: string): Manifest {
  const path = join(__dirname, "manifests", `${name}.json`);
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

/** A manifest record as the classifier sees it. Excerpt is not an input. */
function asSource(record: ManifestRecord): LegalSource {
  return {
    ...record,
    citation: record.citation ?? undefined,
    court: record.court ?? undefined,
    excerpt: "",
  };
}

/**
 * The nesting the Insolvency Act 1986 actually uses, reduced to its shape.
 *
 * Verified live on 31 July 2026: <Body> declares E+W+S+N.I., the crossheading
 * <Pblock> narrows it to E+W+S, and <P1group>/<P1> declare nothing at all. So
 * s. 178 does not extend to Northern Ireland, s. 315 does, and reading the
 * attribute off the provision's own tag finds neither.
 */
const CLML_FIXTURE = `<Legislation RestrictExtent="E+W+S+N.I.">
<Body RestrictExtent="E+W+S+N.I.">
<Part RestrictExtent="E+W+S+N.I." id="part-IV">
<Pblock DocumentURI="…/crossheading/disclaimer-england-and-wales-only" RestrictExtent="E+W+S">
<P1group><Title>Power to disclaim onerous property.</Title>
<P1 DocumentURI="https://www.legislation.gov.uk/ukpga/1986/45/section/178"><Pnumber>178</Pnumber>
<P1para><Text>The liquidator may disclaim any onerous property.</Text></P1para></P1></P1group>
</Pblock>
<Pblock DocumentURI="…/crossheading/disclaimer-of-onerous-property">
<P1group><Title>Disclaimer (general power).</Title>
<P1 DocumentURI="https://www.legislation.gov.uk/ukpga/1986/45/section/315"><Pnumber>315</Pnumber>
<P1para><Text>The trustee may, by the giving of the prescribed notice, disclaim.</Text></P1para></P1></P1group>
</Pblock>
</Part>
</Body>
</Legislation>`;

function extentOfProvision(xml: string, sectionUrl: string): string | undefined {
  const scopes = extentScopes(xml);
  for (const match of xml.matchAll(/<P1group[^>]*>[\s\S]*?<\/P1group>/g)) {
    if (match[0].includes(sectionUrl)) return extentAt(scopes, match.index);
  }
  return undefined;
}

/** A UK legislation source carrying a declared extent, as the provider now emits it. */
function ukProvision(url: string, title: string, extent?: string): LegalSource {
  return {
    id: url,
    provider: "legislation",
    jurisdiction: "uk",
    type: "statute",
    title,
    citation: title,
    url,
    excerpt: "x",
    extent,
  };
}

export async function run(): Promise<void> {
  heading("Legal system — US court boundary cases");
  group("us-courts");
  const usCourt = (court: string): LegalSource => ({
    id: court,
    provider: "courtlistener",
    jurisdiction: "us",
    type: "case",
    title: "Boundary fixture",
    court,
    url: "https://www.courtlistener.com/",
    excerpt: "x",
  });
  for (const court of [
    "Supreme Court of the United States",
    "United States Court of International Trade",
    "United States Court of Appeals for Veterans Claims",
  ]) {
    invariant(`${court} is federal`, systemOf(usCourt(court)).systems, ["us-fed"]);
  }
  invariant(
    "a Texas county district court is state, not federal",
    systemOf(usCourt("District Court, Harris County, Texas")).systems,
    ["us-state"],
  );

  heading("Legal system — territorial extent");
  group("extent");

  // ── B′. Extent is inherited, and one Act carries several. ────────────────
  invariant(
    "s. 178 takes its extent from the enclosing crossheading, not its own tag",
    extentOfProvision(CLML_FIXTURE, "/section/178"),
    "E+W+S",
  );
  invariant(
    "s. 315 of the SAME Act inherits the wider Body extent",
    extentOfProvision(CLML_FIXTURE, "/section/315"),
    "E+W+S+N.I.",
  );
  invariant(
    "an extent naming three nations resolves to three systems",
    systemsFromExtent("E+W+S"),
    ["uk-ew", "uk-sc"],
  );
  invariant("Northern Ireland is not among them", systemsFromExtent("E+W+S").includes("uk-ni"), false);
  invariant("a Scotland-only extent resolves to Scotland alone", systemsFromExtent("S"), ["uk-sc"]);
  invariant("an unrecognised extent resolves to nothing, not to everything", systemsFromExtent("??"), []);

  // ── Regression 9. A declared extent excludes the wrong nation. ───────────
  group("declared extent governs");
  const s178 = ukProvision(
    "https://www.legislation.gov.uk/ukpga/1986/45/section/178",
    "Insolvency Act 1986, s. 178 — Power to disclaim onerous property.",
    "E+W+S",
  );
  const s315 = ukProvision(
    "https://www.legislation.gov.uk/ukpga/1986/45/section/315",
    "Insolvency Act 1986, s. 315 — Disclaimer (general power).",
    "E+W+S+N.I.",
  );

  invariant("s. 178 is declared, not inferred", systemOf(s178).basis, "declared");
  invariant("s. 178 answers an England & Wales matter", engagedBy(systemOf(s178), ["uk-ew"]), true);
  invariantTrue(
    "s. 178 does NOT answer a Northern Ireland matter",
    engagedBy(systemOf(s178), ["uk-ni"]) === false,
    "an E+W+S provision was admitted to an NI matter — this is why the NI Order exists separately",
  );
  invariant("s. 315 of the same Act DOES answer it", engagedBy(systemOf(s315), ["uk-ni"]), true);
  invariantTrue(
    "two provisions of one Act classify differently",
    JSON.stringify(systemOf(s178).systems) !== JSON.stringify(systemOf(s315).systems),
    "one extent was applied to the whole Act",
  );
  invariantTrue(
    "the URL slug alone would have got both wrong",
    systemOf(ukProvision(s178.url, s178.title)).basis === "inferred",
    "a source with no declared extent should not claim to be declared",
  );

  // ── The UKSC correction. ─────────────────────────────────────────────────
  group("UK-wide courts");
  const uksc: LegalSource = {
    id: "uksc-2019-41",
    provider: "findcaselaw",
    jurisdiction: "uk",
    type: "case",
    title: "Test Claimant v Respondent",
    citation: "[2019] UKSC 41",
    court: "United Kingdom Supreme Court",
    url: "https://caselaw.nationalarchives.gov.uk/uksc/2019/41",
    excerpt: "x",
  };
  invariant("a UKSC judgment is not tagged England & Wales", systemOf(uksc).systems, ["uk-wide"]);
  invariantTrue(
    "it stays available to a Scottish matter",
    engagedBy(systemOf(uksc), ["uk-sc"]),
    "the Supreme Court hears civil appeals from the Court of Session",
  );
  invariant(
    "an EWHC judgment is still England & Wales",
    systemOf({ ...uksc, citation: "[2019] EWHC 41 (Ch)" }).systems,
    ["uk-ew"],
  );

  // ── The measured runs, replayed. ─────────────────────────────────────────
  heading("Legal system — the two measured runs, replayed");
  group("UK — Birmingham warehouse (24 sources)");
  const uk = manifest("uk-birmingham-disclaimer");
  const ukTagged = uk.sources.map(asSource).map((s) => ({ source: s, tag: systemOf(s) }));
  const ukEngaged = ukTagged.filter((t) => engagedBy(t.tag, [uk.expectedGoverningSystem]));

  invariant("every source classified", ukTagged.filter((t) => t.tag.systems.includes("unresolved")).length, 0);
  for (const title of uk.mustExclude ?? []) {
    invariantTrue(
      `dropped: ${title}`,
      !ukEngaged.some((t) => t.source.title.includes(title)),
      `${title} survived a ${uk.expectedGoverningSystem} matter`,
    );
  }
  for (const citation of uk.mustRetrieve ?? []) {
    invariantTrue(
      `kept: ${citation}`,
      ukEngaged.some((t) => t.source.citation?.includes(citation)),
      `${citation} was filtered out of its own matter`,
    );
  }
  // Pinned, not descriptive. A classifier change that quietly starts admitting
  // or dropping a source should have to justify itself here.
  invariant("24 retrieved → 18 engaged (3 NI + 3 Scots dropped)", ukEngaged.length, 18);
  note(`${uk.sources.length} retrieved → ${ukEngaged.length} engaged for ${uk.expectedGoverningSystem}`);
  note(
    `dropped: ${ukTagged
      .filter((t) => !engagedBy(t.tag, [uk.expectedGoverningSystem]))
      .map((t) => t.tag.systems.join("/"))
      .join(", ")}`,
  );

  group("US — Phoenix Chapter 11 (90 sources)");
  const us = manifest("us-arizona-chapter11");
  const usTagged = us.sources.map(asSource).map((s) => ({ source: s, tag: systemOf(s) }));
  const usEngaged = usTagged.filter((t) => engagedBy(t.tag, [us.expectedGoverningSystem]));

  invariant("every source classified", usTagged.filter((t) => t.tag.systems.includes("unresolved")).length, 0);
  invariantTrue(
    "no state-court decision survives a federal matter",
    !usEngaged.some((t) => t.tag.systems.includes("us-state")),
    "state authority was admitted to a federal Bankruptcy Code question",
  );
  invariantTrue(
    "the Texas Court of Criminal Appeals is gone",
    !usEngaged.some((t) => (t.source.court ?? "").includes("Criminal Appeals")),
    "a criminal appeals court survived a commercial bankruptcy matter",
  );
  const aState = usTagged.find((t) => t.tag.systems.includes("us-state"));
  const aFederal = usTagged.find((t) => t.tag.systems.includes("us-fed"));
  invariantTrue(
    "a federal authority outweighs a state one on a federal question",
    aState !== undefined &&
      aFederal !== undefined &&
      authorityWeight(aFederal.tag, ["us-fed"]) > authorityWeight(aState.tag, ["us-fed"]),
    `federal ${aFederal && authorityWeight(aFederal.tag, ["us-fed"])} vs state ${aState && authorityWeight(aState.tag, ["us-fed"])}`,
  );
  invariant("90 retrieved → 63 engaged (27 state decisions dropped)", usEngaged.length, 63);
  note(`${us.sources.length} retrieved → ${usEngaged.length} engaged for ${us.expectedGoverningSystem}`);

  // The gap this manifest froze, and the reason filtering alone could never
  // close it. § 365 is still absent HERE because this is the record of the run
  // that failed; the live check that it now arrives is in targeted.ts.
  group("US — the failure filtering does not fix");
  const hasS365 = us.sources.some((s) => `${s.title} ${s.citation ?? ""}`.includes("365"));
  invariantTrue(
    "§ 365 is absent from the failing run — filtering cannot retrieve what was never fetched",
    hasS365 === false,
    "the frozen manifest changed; it is a historical record and should not",
  );
  note(us.knownFailure ?? "");

  // ── Live: the attribute is really there, and really says E+W+S. ──────────
  group("live legislation.gov.uk");
  try {
    const res = await fetch("https://www.legislation.gov.uk/ukpga/1986/45/section/178/data.xml", {
      signal: AbortSignal.timeout(20_000),
    });
    const xml = await res.text();
    observed("s. 178 declares E+W+S upstream", extentOfProvision(xml, "/section/178"), "E+W+S");
    observed(
      "the document as a whole still declares E+W+S+N.I.",
      /<Body[^>]*RestrictExtent="([^"]+)"/.exec(xml)?.[1],
      "E+W+S+N.I.",
    );
  } catch (err) {
    observed("legislation.gov.uk reachable", (err as Error).message, "ok");
  }
}
