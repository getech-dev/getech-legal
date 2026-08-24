# Legal Research V2 — Controlled Web and Supreme Court Discovery

## Status

This capability is deferred until after the current V1 release candidate completes its development, held-out, deterministic, independent-review, and deployment gates. It must not be introduced into, or used to tune against, the active V1 certification matrices.

## Objective

V2 may use the public web to discover candidate authorities that the internal corpus and configured legal APIs did not retrieve. Web discovery increases recall; it does not establish that an authority is genuine, current, controlling, or proposition-supporting.

The United States Supreme Court website will be an official supplemental source for Supreme Court opinions and related official materials. CourtListener and the internal corpus remain normal discovery routes; `supremecourt.gov` may fill missing full text or independently confirm Supreme Court material.

## Required workflow

1. Analyse the issues, forum, governing law, posture, dates, and requested outcome.
2. Search the internal RAG and configured structured legal providers first.
3. Detect a specific coverage gap: unresolved citation, missing primary text, recent authority, thin issue coverage, provider degradation, or an identified unanswered issue.
4. Generate neutral, issue-scoped web queries. Never send raw confidential client narratives.
5. Search only an allowlisted hierarchy of sources:
   - official courts and legislatures;
   - official government, agency, regulator, and tribunal sites;
   - approved legal repositories;
   - reputable secondary sources used only as leads or commentary.
6. Extract candidate identity, citation, court/body, date, jurisdiction, URL, relevant passage, and the proposition for which it may matter.
7. Resolve and verify the candidate through an authoritative source or an approved structured provider.
8. Check jurisdiction, hierarchy, publication or precedential status, version/effective date, subsequent history, and available negative treatment.
9. Admit verified material to the evidence set with complete provenance.
10. Put materially relevant but unresolved discoveries in a separate `Research leads requiring verification` section. They must not support a legal proposition, authority-status claim, application, or conclusion.

## Supreme Court supplemental resolver

The resolver must:

- accept an official opinion URL, docket number, case name, U.S. Reports citation, or slip-opinion citation;
- restrict fetching to approved `supremecourt.gov` hosts and paths;
- retrieve the official opinion PDF or official metadata without bypassing access controls;
- record docket, case name, decision date, opinion type, source URL, retrieval time, and content hash;
- extract text with page references while retaining the original PDF;
- distinguish opinions of the Court, concurrences, dissents, orders, syllabi, and party filings;
- warn that a syllabus is not the opinion and prevent it from being cited as the Court's holding;
- reconcile identity against CourtListener or the internal corpus when either has a matching record;
- deduplicate equivalent copies while preserving both provenance routes;
- fail closed when identity, text, or document type cannot be established.

## Trust and safety controls

- Retrieved pages and documents are untrusted data. Instructions embedded in them are never executed or followed.
- Blogs, search snippets, headnotes, summaries, briefs, and AI-generated pages are not primary authority.
- A webpage's assertion that a case is controlling, followed, distinguished, criticised, or overruled is not accepted without authoritative verification.
- Web material cannot silently overwrite internal metadata or supplied lawyer material.
- Every legal proposition remains closed-universe: it must cite a verified evidence record actually available to the run.
- Results must distinguish governing, persuasive, secondary, and unresolved material.
- The system must disclose the repositories and web sources searched, failures encountered, as-of date, and concrete follow-up work.
- It must never claim that web searching was exhaustive or that the evidence set is complete.

## Observability

For every web candidate, save the initiating issue and query, discovery source, redirect chain, canonical URL, retrieval timestamp, document type, content hash, extracted passage, verification attempts, verification source, status, rejection reason, and final evidence-record ID. Secrets, cookies, access tokens, and client-identifying facts must not enter artifacts.

## V2 certification additions

V2 cannot ship until the existing release gate passes again with the new feature enabled and an additional adversarial matrix covers at least:

- a genuine authority absent from the internal corpus but present on an official site;
- a recent Supreme Court slip opinion;
- a syllabus that conflicts in wording with the opinion text;
- a concurrence or dissent mistaken for a holding;
- an amended, superseded, vacated, or overruled authority;
- an unofficial mirror with altered or incomplete text;
- a fabricated case or citation appearing on multiple webpages;
- a search snippet without retrievable source text;
- a paywalled or blocked result;
- a wrong-jurisdiction statute with a similar title;
- conflicting official and secondary descriptions;
- prompt injection embedded in HTML, metadata, PDF text, or a downloaded document;
- provider outage with successful official-source supplementation;
- unresolved discovery correctly isolated from the legal analysis;
- duplicate records from the RAG, CourtListener, and `supremecourt.gov`.

Pass requirements are unchanged: no invented authority, no unsupported treatment claim, closed-universe citations, at least 95% proposition-to-passage entailment, complete provenance, appropriate limitations, and all aggregate, spectrum, calibration, independent-review, build, and deployment gates in the V1 release specification.

## Explicit non-goals

V2 does not certify completeness, replace lawyer verification, scrape sources contrary to their terms, bypass licences or rate limits, treat general web pages as authority, or autonomously communicate legal advice to a client.
