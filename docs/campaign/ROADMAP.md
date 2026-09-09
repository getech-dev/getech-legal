# Contractor deployment and contact correction

Updated 9 September 2026. Deployment now authorised to contractors.getech.dev on Coolify.

1. Complete: dedicated contractor contact page, local CTAs, email scheduling, optional analytics safe on both routes.
2. Complete: separate Calendly draft with contractor title, description and question. Activation blocked by Free plan, which allows only one active event. Existing legal event preserved. No subscription purchased.
3. Complete: ten local tests and desktop/mobile browser checks, no overflow at 320/390/768/1024/1440.
4. Complete: independent release review, isolated Docker build, commits and push.
5. Complete: Coolify deployment, healthy container, HTTPS and live route verification. Scheduling uses email pending a calendar plan decision.

Coolify app: getech-contractors (lwgzrvco9r84qwbsb6fad5fl), existing production environment, versioned Docker image built from codex/contractor-campaign and context /apps/contractors, port8080. Stored repository key failed, so deployment uses the server-local registry. Automatic and preview deploys disabled. Other apps unchanged.

Scheduling fallback is explicit email coordination. /book redirects to /contact#arrange-call. No links send contractor visitors to the legal contact/calendar. The new Calendly draft is not linked until it can be activated. User asked how to resolve the plan limit; awaiting preference.

## Earlier local-delivery record

Updated: 9 September 2026. Branch: codex/contractor-campaign.

## Status: 100% of the authorised local deliverable

1. Complete: inspect repository, existing public site and prior conversation; verify primary market and buyer sources.
2. Complete: decision, claim register, offer, ICP and page specification.
3. Complete: independent Claude plan review, isolated static implementation, source-linked claims, package model, workflow visual and consent controls.
4. Complete: browser QA, accessibility structure and contrast checks, consent/conversion hooks, build, independent artifact review and material fixes.
5. Complete: deployment checklist, evidence report and handoff. No deployment or DNS changes authorised.

## Evidence and constraints

The checkout is the private legal operations app, not the public marketing site. Add a separate static application under apps/contractors. Do not alter apps/web, its authentication, root redirect or routes. No .openai/hosting.json exists. Existing public booking route is https://getech.dev/book and public GA property is G-NJKN9BQRNL. The booking page currently has law-firm wording and a Calendly URL ending in /15mins despite displaying 30 minutes. Preserve the requested existing route; record this release dependency.

Research supports a bounded contractor campaign test, not a proven market or guaranteed retainer willingness. Prices and delivery targets are Getech proposals. No public claim of being underserved. No fabricated client proof. No outreach.

## Risks

Retainer price acceptance, US working-hour overlap and sufficient enquiry volume need paid discovery. Current booking wording is unsuitable for an unrestricted launch. Independent model review availability is not guaranteed. Browser tests must distinguish local behavior from unverified production analytics delivery.

## Completed verification

Desktop and 390px mobile inspected; no document overflow at 320/390/768/1024/1440. All six interactive stages, keyboard wrap, mobile anchors, package details/comparison, deep-linked definitions, consent withdrawal and Escape focus restoration verified. Production and preview builds succeed. Nine security/consent/build tests pass. Existing booking destination verified without creating an appointment. Screenshots and local performance limits recorded in verification.md.

Independent Claude plan and artifact critiques completed. Fixed cookie identifier collision risk with a campaign prefix, focus restoration, mobile word spacing, the definitions disclosure target and a social-card missing glyph. UTF-8 byte inspection rejected the review packet's suspected punctuation corruption. The targeted Claude re-review failed with a provider tool-call parsing error, so no independent approval of the final cookie/focus fix is claimed; official Google documentation, runtime tests and browser evidence support the fixes.

Local gate: PASS WITH KNOWN RISKS. No native screen-reader audio pass, field Core Web Vitals, real GA ingestion or social crawler fetch can be claimed from this environment. Production release remains on HOLD pending booking wording/duration reconciliation, live-host configuration checks and explicit publishing authorisation. These are documented release dependencies, not unfinished local implementation.

## Short form follow-up, in progress

User requested a short enquiry form delivering to the Getech inbox. Three-field form and Resend server handler implemented;18 tests pass, including input rejection, oversized payloads, provider failure, retry deduplication and daily quota limits. Browser required-field and failure-state checks pass, with no overflow at five viewport sizes. Existing transcription project supplies the Resend account information. A separate sending-only key was created and stored in contractor runtime config without copying the original key. Independent review and live deployment verification pending.

## Short form release complete

The short form is now live and a labelled browser test was confirmed delivered by Resend to contact@getech.dev. Source f7a40a7; successful Coolify deployment hcrp8k4qjajdaq3nqngzrsrm.22 automated checks pass, with real browser failure and success verification. Independent initial and follow-up reviews completed; remaining risks are documented in verification.md. No new subscription or changes to the transcription/legal services. Publishing remains manual, as before.
