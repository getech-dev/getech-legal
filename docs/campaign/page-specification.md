# Contractor landing page specification

## Audience, promise and primary action

US specialist trade owner or operations lead. Recognisable problem: the crew finished but the paperwork is still moving between inboxes. Primary action: existing 30-minute booking route https://getech.dev/book with static campaign attribution. Secondary action: explore one fictional job journey. No new lead database or production form endpoint. Email fallback uses contact@getech.dev. No invented submission success state.

## Hierarchy and visual direction

1. Restrained brand/navigation, dedicated contractor identity, no legal-site navigation additions.
2. Editorial hero: "The job moves. The paperwork should too." Plain-language AI/operations partnership proposition and booking CTA.
3. Bespoke interactive operations board: core-drilling request moves through enquiry, quote, schedule, job record, invoice, follow-up. Paper-like job ticket over a technical line drawing, warm orange annotation marks, dark ink, muted mineral background. Clickable stages and a next-step control. Each stage shows the old bottleneck, Getech's role and the human decision. Fictional demonstration label stays visible.
4. Three before/after situations: missing request details, job handover, invoice evidence. Connect to existing software, avoid a logo wall implying integrations already delivered.
5. Market evidence strip with restrained direct citations S1/S2, then named vendor adoption examples C2/C5 with clear non-client attribution.
6. Paid review and 30/60/90 path; continued ownership explanation.
7. Three package cards plus Elastic, expandable details and native comparison table. Commercial allowances linked to visible unit definitions; no vague unlimited promises.
8. Founder section with owner-supplied lawyer/senior developer background and Nigeria delivery. No construction qualification claim.
9. FAQ covering software replacement, approvals, access, support, costs and exit.
10. Strong closing booking CTA; privacy link, cookie controls and source links.

Typography: expressive Georgia headline with tightly set modern system sans body, avoiding remote font requests. Palette: chalk #f2f1e9, ink #18342f, safety-orange #ed632b, pale sage #dce5d9. Generous whitespace and asymmetric hero; geometry and typography, not generic gradient cards. Custom code-native SVG drawing is more useful than stock site imagery or generated raster decoration, and supports the operational illustration. Social card should match and use PNG for major platforms.

## Architecture and safety

Separate dependency-free static application apps/contractors within existing npm workspace convention. Node build copies only an explicit public-file allowlist to dist. Unknown routes return 404, never SPA fallbacks into private app routes. No database, authentication or root legal-route changes. Existing root build command remains intact. Separate scripts within campaign package.

Only root campaign URL in its sitemap. Canonical and OG URLs are fixed to contractors.getech.dev, never derived from untrusted host headers. Structured data: Service and Organization only, no reviews, ratings or unsupported LocalBusiness premises. Staging build defaults to noindex with blocked robots; production-indexable build requires explicit build flag. No deployment in this task.

## Interaction, accessibility and consent

Semantic headings/landmarks; skip link; keyboard-operable buttons with visible focus and selected states; native details for pricing/FAQ. Sticky mobile anchor navigation and adequate bottom padding. Touch targets at least 44px, 320px reflow, horizontal comparison table has a labelled region. Demo transitions only after interaction, optional playback with pause and reduced-motion support. Complete initial content and all purchase details without JS.

Reuse observed GA4 property G-NJKN9BQRNL only after affirmative analytics consent. Equal accept/reject choices, persist host-scoped preference with expiry, footer reopening, revoke and remove campaign analytics cookies. No analytics or calendar embed before consent. Booking is a normal external navigation. Events: booking_intent, package_expand, workflow_step, review_interest, email_intent; event parameters from fixed allowlists, no user content/query strings. Click intent is never labelled completed booking. The external booking journey needs its own completion event.

## Acceptance evidence

Build production and preview outputs, inspect canonical/OG/JSON-LD/robots/sitemap; assert no hidden routes exposed. Browser inspect desktop and mobile, interact through all stages, keyboard controls, package expansion, consent accept/reject/revoke/reload, links and email fallback. Check no third-party request before consent, no tracking on rejection, no horizontal overflow, reduced-motion response, console errors and a meaningful accessibility scan where tools allow. Capture desktop/mobile images, asset sizes and local navigation timing with clearly stated limits. Independently review plan/artifact and reconcile material findings. Booking wording/duration is a release dependency outside this repository.
