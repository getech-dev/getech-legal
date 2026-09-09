# Second vertical campaign

Updated: 9 September 2026. Branch: codex/contractor-campaign.

## Status: 75%

1. Complete: inspect repository, existing public site and prior conversation; verify primary market and buyer sources.
2. Complete: decision, claim register, offer, ICP and page specification.
3. Complete: independent Claude plan review, isolated static implementation, source-linked claims, package model, workflow visual and consent controls.
4. Current: browser QA, accessibility, consent, conversion hooks, build, independent artifact review and fixes.
5. Remaining: deployment checklist and handoff. No deployment or DNS changes authorised.

## Evidence and constraints

The checkout is the private legal operations app, not the public marketing site. Add a separate static application under apps/contractors. Do not alter apps/web, its authentication, root redirect or routes. No .openai/hosting.json exists. Existing public booking route is https://getech.dev/book and public GA property is G-NJKN9BQRNL. The booking page currently has law-firm wording and a Calendly URL ending in /15mins despite displaying 30 minutes. Preserve the requested existing route; record this release dependency.

Research supports a bounded contractor campaign test, not a proven market or guaranteed retainer willingness. Prices and delivery targets are Getech proposals. No public claim of being underserved. No fabricated client proof. No outreach.

## Risks

Retainer price acceptance, US working-hour overlap and sufficient enquiry volume need paid discovery. Current booking wording is unsuitable for an unrestricted launch. Independent model review availability is not guaranteed. Browser tests must distinguish local behavior from unverified production analytics delivery.

## Completed verification

Desktop and 390px mobile inspected; interactive stage changes and mobile anchors work. Production and preview builds succeed. Initial security and consent tests cover rejection, withdrawal, GPC, storage failure, hidden routes and production sitemap isolation. Independent plan critique prompted campaign-specific privacy disclosures, GPC enforcement and a no-JavaScript job-journey explanation. Remaining review includes local browser interaction evidence, test rerun and final artifact critique.
