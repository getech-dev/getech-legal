# US state authority-index source matrix

**Research date:** 5 August 2026

**Scope:** the 50 states plus the District of Columbia (not Puerto Rico or other territories)
**Decision informed:** where GE Tech may bulk-download current statutes, constitutions, administrative codes, and rulemaking history for private internal storage and indexing without Vaquill. Public republication, resale, and licensing of the stored corpus are outside this phase.

## Executive decision

There is no single official, machine-readable source covering all 51 jurisdictions. Public web access is common, but bulk-download mechanisms and acceptable automated request patterns vary. The national adapter therefore must be a registry of source-specific downloaders, not one generic scraper.

Do not start a nationwide crawl. Every row below is a directory-discovered publisher candidate, not ingestion approval or a primary-source verification of official status. `WITHHOLD` means that a public source appears to exist but automated computational use has not yet been affirmatively cleared. It must never be reported as absence of law.

Washington is the leading first-download candidate: the legislature publishes current and annual authenticated RCW material and exposes documented legislative web services. Prefer the published archives and bounded documented services over crawling individual pages. Confirm request limits before any high-volume API work; downstream public republication remains out of scope.

New York is technically attractive for private internal storage. The Senate's Open Legislation API offers JSON, weekly updates, hierarchy, and versions back to roughly October 2014. Its CC BY-NC-ND 3.0 notice is no longer a commercial-use blocker under the stated noncommercial scope, although API registration terms, attribution, request limits, and any future sharing of transformed data still require care.

Texas and Arizona expose official current text, but this pass found no official bulk/API grant or explicit automation permission for their codified-law sites. Keep both withheld pending publisher confirmation. This changes the original NY/TX/AZ-first implementation assumption: technical convenience cannot override permission.

## Status vocabulary

- `DISCOVERED`: a government or authoritative directory points to the entry point; publisher authority still requires primary-source confirmation.
- `PRIMARY-CONFIRMED`: the publisher's own material confirms the relevant official/API/version claim. This does not imply reuse clearance.
- `VENDOR`: the state routes the public to Lexis, Westlaw, or another contracted platform; state and vendor rights must both be resolved.
- `WITHHOLD`: no affirmative computational-use clearance has yet been recorded.
- `CANDIDATE`: merits a focused technical and terms audit; it is not permission to crawl.
- `CLEARED`: reserved for a source with recorded terms, robots result, attribution, rate limits, and publisher/API confirmation. No nationwide source is assigned this status in this discovery pass.

## Nationwide discovery matrix

The links are candidate publisher entry points discovered through current government/authoritative directories. Only the NY and Washington claims discussed below were deeply checked against publisher material in this pass. Constitutions are ordinarily exposed alongside the statute source; administrative-code authentication, registers, and historical holdings require a second-pass artifact-level inventory before an adapter is enabled.

| Jurisdiction | Current statutes / constitution publisher | Administrative code publisher | Host risk | Automation decision |
|---|---|---|---|---|
| Alabama | [Legislature](https://legislature.state.al.us/) | [Legislative Services Agency](https://admincode.legislature.state.al.us/) | Government | WITHHOLD; candidate |
| Alaska | [Legislature](https://www.akleg.gov/) | [Legislature / Alaska Administrative Code](https://www.akleg.gov/basis/aac.asp) | Government | WITHHOLD; candidate |
| Arizona | [Legislature](https://www.azleg.gov/arstitle/) | [Secretary of State](https://azsos.gov/rules/arizona-administrative-code) | Government, largely HTML/PDF | WITHHOLD; priority contact |
| Arkansas | [Legislature](https://www.arkleg.state.ar.us/) / state-linked Lexis code | [Secretary of State](https://www.sos.arkansas.gov/rules-regulations) | VENDOR for statutes | WITHHOLD |
| California | [Legislative Information](https://leginfo.legislature.ca.gov/faces/codes.xhtml) | [Office of Administrative Law](https://oal.ca.gov/publications/ccr/) / contracted CCR publisher | Mixed / VENDOR | WITHHOLD |
| Colorado | [General Assembly](https://leg.colorado.gov/agencies/office-legislative-legal-services/colorado-revised-statutes) / linked Lexis | [Secretary of State](https://www.sos.state.co.us/CCR/Welcome.do) | VENDOR for statutes | WITHHOLD |
| Connecticut | [General Assembly](https://www.cga.ct.gov/current/pub/titles.htm) | [eRegulations](https://eregulations.ct.gov/) | Government | WITHHOLD; candidate |
| Delaware | [Delaware Code](https://delcode.delaware.gov/) | [Administrative Code](https://regulations.delaware.gov/AdminCode/) | Government | WITHHOLD; candidate |
| District of Columbia | [Council Code](https://code.dccouncil.gov/) | [D.C. Register and Municipal Regulations](https://dcregs.dc.gov/) | Government/state-sanctioned application | WITHHOLD; candidate |
| Florida | [Florida Statutes](https://www.leg.state.fl.us/Statutes/) | [Florida Administrative Code and Register](https://www.flrules.org/) | Government/state-contracted application | WITHHOLD; candidate |
| Georgia | [General Assembly](https://www.legis.ga.gov/) / linked Lexis code | [Secretary of State Rules](https://rules.sos.ga.gov/) | VENDOR for statutes | WITHHOLD |
| Hawaii | [Legislature](https://www.capitol.hawaii.gov/hrscurrent/) | [Lieutenant Governor](https://ltgov.hawaii.gov/the-office/administrative-rules/) and agencies | Government, fragmented rules | WITHHOLD |
| Idaho | [Legislature](https://legislature.idaho.gov/statutesrules/idstat/) | [Administrative Rules](https://adminrules.idaho.gov/) | Government | WITHHOLD; candidate |
| Illinois | [General Assembly](https://www.ilga.gov/legislation/ilcs/ilcs.asp) | [Administrative Code](https://www.ilga.gov/commission/jcar/admincode/titles.html) | Government | WITHHOLD; candidate |
| Indiana | [General Assembly](https://iga.in.gov/laws) | [Publisher / Administrative Code](https://www.in.gov/legislative/iac/) | Government | WITHHOLD; candidate |
| Iowa | [Legislature](https://www.legis.iowa.gov/law/iowaCode) | [Administrative Code](https://www.legis.iowa.gov/law/administrativeRules) | Government | WITHHOLD; candidate |
| Kansas | [Legislature](https://www.kslegislature.gov/li/b2025_26/statute/) | [Secretary of State](https://sos.ks.gov/publications/pubs_kar.aspx) | Government; regulations often documents | WITHHOLD |
| Kentucky | [Legislature / KRS](https://apps.legislature.ky.gov/law/statutes/) | [Legislature / KAR](https://apps.legislature.ky.gov/law/kar/titles.htm) | Government | WITHHOLD; candidate |
| Louisiana | [Legislature](https://legis.la.gov/Legis/Laws.aspx) | [Office of State Register](https://www.doa.la.gov/doa/osr/louisiana-administrative-code/) | Government, mixed HTML/PDF | WITHHOLD |
| Maine | [Legislature](https://legislature.maine.gov/statutes/) | [Secretary of State](https://www.maine.gov/sos/cec/rules/) | Government, fragmented documents | WITHHOLD |
| Maryland | [General Assembly](https://mgaleg.maryland.gov/mgawebsite/Laws/Statutes) / linked publisher | [Division of State Documents](https://dsd.maryland.gov/Pages/COMARHome.aspx) | Mixed / VENDOR | WITHHOLD |
| Massachusetts | [General Court](https://malegislature.gov/Laws/GeneralLaws) | [Commonwealth / CMR](https://www.mass.gov/law-library/Code-of-Massachusetts-Regulations-CMR) | Government, regulations fragmented | WITHHOLD |
| Michigan | [Legislature](https://legislature.mi.gov/Laws/MCL) | [Administrative Rules](https://ars.apps.lara.state.mi.us/AdminCode/AdminCode) | Government | WITHHOLD; candidate |
| Minnesota | [Revisor](https://www.revisor.mn.gov/statutes/) | [Revisor](https://www.revisor.mn.gov/rules/) | Government but compilation copyright asserted | WITHHOLD; rights clarification required |
| Mississippi | [Legislature](https://www.legislature.ms.gov/) / linked Lexis code | [Secretary of State](https://www.sos.ms.gov/adminsearch/) | VENDOR for statutes | WITHHOLD |
| Missouri | [Revisor](https://revisor.mo.gov/main/Home.aspx) | [Secretary of State](https://www.sos.mo.gov/adrules/csr/current) | Government | WITHHOLD; candidate |
| Montana | [Legislature / MCA](https://leg.mt.gov/bills/mca/index.html) | [Secretary of State MAR](https://rules.mt.gov/) | Government/state-sanctioned application | WITHHOLD; candidate |
| Nebraska | [Legislature](https://nebraskalegislature.gov/laws/browse-statutes.php) | [Secretary of State](https://sos.nebraska.gov/rules-and-regulations) | Government, regulations document-oriented | WITHHOLD |
| Nevada | [Legislature](https://www.leg.state.nv.us/NRS/) | [Legislature / NAC](https://www.leg.state.nv.us/NAC/) | Government | WITHHOLD; candidate |
| New Hampshire | [General Court](https://www.gencourt.state.nh.us/rsa/html/indexes/default.html) | [Administrative Rules](https://www.gencourt.state.nh.us/rules/about_rules/listagencies.aspx) | Government, rules document-oriented | WITHHOLD |
| New Jersey | [Legislature statutes](https://lis.njleg.state.nj.us/nxt/gateway.dll/statutes/1/1) | State-linked Lexis administrative code | VENDOR for regulations | WITHHOLD |
| New Mexico | [Legislature](https://www.nmlegis.gov/) / [NMOneSource](https://nmonesource.com/) | [NMOneSource](https://nmonesource.com/) | State-sanctioned VENDOR | WITHHOLD |
| New York | [Senate Laws](https://www.nysenate.gov/legislation/laws) / [Open Legislation API](https://openleg.nysenate.gov/) | State-linked Westlaw NYCRR | API plus VENDOR; API content says BY-NC-ND | CANDIDATE for private statute storage; NYCRR separate |
| North Carolina | [General Assembly](https://www.ncleg.gov/Laws/GeneralStatutes) | [Office of Administrative Hearings](https://reports.oah.state.nc.us/ncac.asp) | Government | WITHHOLD; candidate |
| North Dakota | [Legislative Branch](https://ndlegis.gov/general-information/north-dakota-century-code) | [Administrative Code](https://ndlegis.gov/information/acdata/html/contents.html) | Government | WITHHOLD; candidate |
| Ohio | [Ohio Laws and Rules](https://codes.ohio.gov/) | [Ohio Laws and Rules](https://codes.ohio.gov/ohio-administrative-code) | Government | WITHHOLD; candidate |
| Oklahoma | [Legislature](https://www.oklegislature.gov/osstatuestitle.html) / OSCN | [Oklahoma Administrative Rules](https://rules.ok.gov/) | Mixed government applications | WITHHOLD |
| Oregon | [Legislature](https://www.oregonlegislature.gov/bills_laws/Pages/ORS.aspx) | [Secretary of State](https://secure.sos.state.or.us/oard/displayChapterRules.action) | Government | WITHHOLD; candidate |
| Pennsylvania | [General Assembly consolidated statutes](https://www.legis.state.pa.us/cfdocs/legis/LI/consIndex.cfm) plus state-linked Westlaw unconsolidated laws | [Pennsylvania Code](https://www.pacodeandbulletin.gov/) | Mixed / VENDOR | WITHHOLD |
| Rhode Island | [General Assembly](https://webserver.rilegislature.gov/Statutes/) | [Secretary of State](https://rules.sos.ri.gov/) | Government | WITHHOLD; candidate |
| South Carolina | [State House Code](https://www.scstatehouse.gov/code/statmast.php) | [State House Regulations](https://www.scstatehouse.gov/coderegs/statmast.php) | Government | WITHHOLD; candidate |
| South Dakota | [Legislature / Codified Laws](https://sdlegislature.gov/Statutes) | [Legislature / Administrative Rules](https://sdlegislature.gov/Rules/Administrative) | Government | WITHHOLD; candidate |
| Tennessee | Legislature-linked Lexis Tennessee Code | [Secretary of State Rules](https://publications.tnsosfiles.com/rules/rules.htm) | VENDOR for statutes | WITHHOLD |
| Texas | [Legislature / Statutes](https://statutes.capitol.texas.gov/) | [Secretary of State / TAC](https://texreg.sos.state.tx.us/public/readtac$ext.ViewTAC) | Government, legacy applications | WITHHOLD; priority contact |
| Utah | [Legislature / Utah Code](https://le.utah.gov/xcode/code.html) | [Office of Administrative Rules](https://adminrules.utah.gov/publications/utah-adm-code/) | Government | WITHHOLD; candidate |
| Vermont | [Legislature / Statutes](https://legislature.vermont.gov/statutes/) | State-linked Lexis administrative code | VENDOR for regulations | WITHHOLD |
| Virginia | [Legislative Information System](https://law.lis.virginia.gov/vacode) | [Administrative Code](https://law.lis.virginia.gov/admincode) | Government | WITHHOLD; candidate |
| Washington | [RCW](https://app.leg.wa.gov/RCW/default.aspx) | [WAC](https://app.leg.wa.gov/WAC/default.aspx) and [State Register](https://leg.wa.gov/state-laws-and-rules/washington-state-register/) | Government; authenticated archives and web services | WITHHOLD pending operational confirmation; best first candidate |
| West Virginia | [Legislature Code](https://code.wvlegislature.gov/) | [Secretary of State](https://apps.sos.wv.gov/adlaw/csr/) | Government | WITHHOLD; candidate |
| Wisconsin | [Legislature](https://docs.legis.wisconsin.gov/statutes/statutes) | [Legislature](https://docs.legis.wisconsin.gov/code/admin_code) | Government | WITHHOLD; candidate |
| Wyoming | [Legislature](https://wyoleg.gov/statutes/compress/title01.pdf) | [Secretary of State Rules](https://rules.wyo.gov/) | Government; statutes PDF-oriented | WITHHOLD |

## Nationwide aggregators and bulk archives

- Justia and Cornell are useful discovery and parity-check sources, but neither should be the production authority layer. Justia's terms require access through its provided interface and prohibit disproportionate load; its state-law pages are not blocked by `robots.txt`, but that is not a bulk-download grant. Justia expressly points bulk users to Public.Resource.Org.
- Cornell's `robots.txt` currently specifies a 10-second crawl delay. That makes a nationwide page crawl slow and does not establish permission to copy or redistribute the compilation. Use Cornell for sampled cross-checks, not a high-volume bootstrap.
- Public.Resource.Org provides an explicit "Bulk Access to Primary Legal Materials" directory, but the current state-code directory covers only Arkansas, California, Colorado, Delaware, Georgia, Idaho, and Mississippi, plus separate Oregon and Tennessee litigation material. Most listed code snapshots are dated 2013-2017; California is dated 2021. It is therefore a supplemental historical/bootstrap source, not a current nationwide corpus.
- Any aggregator artifact must be tagged `bootstrap-unverified`, retain its source URL and retrieval date, and remain ineligible for verified-answer citations until its text and currency are reconciled against the responsible official publisher.

## Primary-source-checked priority findings

### Washington

- The official RCW page describes the RCW as permanent laws currently in force, states that the online version is updated twice yearly, and links annual versions back to 1973.
- The 2026 archive labels its certified publication official.
- RCW 1.08.080 requires current and historical digital copies of the RCW, WAC, State Register, and session laws to remain freely and permanently accessible. Use published archive artifacts where possible instead of generating avoidable page traffic.
- Public legislative web services return XML/JSON for citation lookup and legislation affecting RCW provisions. These services help build change relationships but do not appear to be a complete text bulk feed.
- Remaining gate for high-volume services: request budget, attribution, snapshot-storage expectations, and an identifiable user agent. Published archive downloads can be tested first at fixture scale.

### New York

- The Senate's Open Legislation service is an official public JSON API with API-key registration.
- Its Laws API exposes law identifiers, hierarchy, current text, date-based versions, document updates, and weekly batch update semantics.
- The service publishes a CC BY-NC-ND 3.0 content notice. The underlying enacted law and the API/compilation are distinct rights layers. Under the stated private, noncommercial storage scope, this is not the commercial blocker previously described. Register for the API, retain attribution and raw responses, follow documented limits, and do not publicly distribute a transformed corpus without a separate review.
- NYCRR is routed through a Westlaw-hosted state portal, creating a separate vendor-contract and automation question.

### Texas (publisher confirmation still incomplete)

- The Legislature publishes current statutes and dated statute snapshots through its official portal; the Secretary of State publishes the Texas Administrative Code and Texas Register through a separate system.
- The public interfaces are legacy HTML/document applications. This pass did not locate a state-published bulk/API contract or affirmative automation license.
- Remaining gate: contact the Texas Legislative Council for statutes and the Secretary of State for TAC/Register permissions, formats, cadence, and update identifiers.

### Arizona (publisher confirmation still incomplete)

- The Legislature publishes current Arizona Revised Statutes by title and individual HTML sections; the Secretary of State publishes the Arizona Administrative Code and Register.
- The statutory site exposes stable section URLs, but this pass did not locate bulk/API documentation or an affirmative automation license. Administrative material is substantially PDF/document oriented.
- Remaining gate: contact Legislative Council and the Secretary of State separately; request a bulk export or documented feed before considering bounded HTML/PDF ingestion.

## Repository findings

- `packages/research/src/providers/vaquill.ts` is the sole state-law provider and filters to state statutes, regulations, constitutions, and state rules.
- Its search results already prefer a government `externalUrl`, but the provider controls text, citation identity, status, and currency metadata.
- `resolveStateCitation` exists but is explicitly not wired into `verify.ts`; fabricated state citations therefore do not yet receive deterministic provider verification.
- The state routing map covers all 50 states, D.C., and Puerto Rico. The replacement registry can reuse the state-name normalization while separating U.S. territories from the present 51-jurisdiction scope.
- `apps/worker/src/index.ts` has durable job claiming, retry attempts, stale-lock recovery, and R2 connectivity, but `execute` currently accepts only `system.healthcheck`; ingestion job kinds, checkpoints, and authority snapshots do not exist.
- R2 attachment cleanup is client-data oriented. Public authority snapshots need a separate immutable prefix and must never share attachment expiry behavior.
- No root `AGENTS.md` exists in `getech-legal`, despite the older handoff saying to read it. That instruction is stale and should be corrected rather than silently assumed satisfied.

## Required permission record before enabling any source

Each source row should become a database-backed record containing:

1. Exact artifact/API endpoints and official-publisher identity.
2. Terms URL, captured terms hash, review date, and controlling publisher/vendor.
3. `robots.txt` URL and captured result, while recognizing that robots is not a license.
4. Published bulk/API mechanism, API registration terms, robots guidance, and any correspondence needed for sustained automated retrieval.
5. Attribution, rate limit, concurrency, user-agent, and contact requirements.
6. Formats, identifiers, ETag/Last-Modified behavior, cadence, and history window.
7. Separate authentication status for constitutions, statutes, administrative codes, and registers.
8. Promulgation, effective, repeal, supersession, and publisher-version dates needed for deterministic as-of resolution.
9. Embedded third-party material exclusions (notably standards incorporated by reference).
10. Coverage manifest and known omissions.

## Recommended next actions

1. Send focused permission/technical-format requests to Washington, Texas, Arizona, and New York publishers. Ask for bulk feeds before proposing HTML crawling.
2. Probe Washington's documented services and one authenticated RCW title with a tiny fixture-only adapter; do not backfill.
3. Run artifact-level audits on the direct-government `candidate` group, prioritizing sources that expose JSON/XML, archives, and deterministic version identifiers.
4. Keep every vendor-hosted source withheld until both the state publisher and platform terms are resolved.
5. Design coverage so statutes, constitution, administrative code, and register can have independent statuses; a state is not simply “supported” or “unsupported.”
6. Keep Vaquill as a feature-flagged fallback until at least one source is production-cleared, indexed, and passes official-text/citation parity tests. Do not trade API cost for a silent state-law coverage failure.

## Research sources

- [Library of Congress, Guide to Law Online: U.S. States and Territories](https://www.loc.gov/research-centers/law-library-of-congress/researcher-resources/guide-to-law-online/)
- [Congress.gov, State Legislature Websites](https://www.congress.gov/state-legislature-websites)
- [USAGov, State Governments](https://www.usa.gov/state-governments/)
- [Administrative Codes & Registers Section of NASS](https://administrativerules.org/about-acr/)
- [U.S. Court of Appeals for the Tenth Circuit, State and Territorial Administrative Codes Online](https://www.ca10.uscourts.gov/library/state-and-territorial-administrative-codes-online)
- [NYS Open Legislation](https://openleg.nysenate.gov/)
- [NYS Laws API documentation](https://openleg.nysenate.gov/static/docs/html/laws.html)
- [Washington Revised Code](https://app.leg.wa.gov/RCW/default.aspx)
- [Washington 2026 RCW archive](https://leg.wa.gov/state-laws-and-rules/state-laws-rcw/past-versions-of-state-laws/2026-rcw-archive/)
- [RCW 1.08.080, permanent public digital access](https://app.leg.wa.gov/rcw/default.aspx?cite=1.08.080)
- [Washington RCW citation API documentation](https://lawdoccitelookup.leg.wa.gov/v1/Help/Api/GET-rcw-citeCode-numberOfResults)
- [Washington RCW legislation-affected web service](https://wslwebservices.leg.wa.gov/rcwciteaffectedservice.asmx?op=GetLegislationAffectingRcw)
- [Justia Terms of Service](https://www.justia.com/terms-of-service/)
- [Justia robots.txt](https://law.justia.com/robots.txt)
- [Cornell LII robots.txt](https://www.law.cornell.edu/robots.txt)
- [Public.Resource.Org bulk state-code directory](https://law.resource.org/pub/us/code/)

## Limitations

This is a nationwide **discovery and gating matrix**, not a representation that every linked web compilation is legally official, complete, current to the same date, machine-readable, or suitable for unattended bulk download. Individual artifacts and request patterns must be verified before implementation. A missing register link in the table does not mean that the jurisdiction lacks a register; register inventory is the next source-level pass. Public republication, resale, or licensing of the resulting corpus requires a separate review.
