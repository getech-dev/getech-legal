# Verification evidence

Date: 9 September 2026. Environment: Windows, Node, local static server on 127.0.0.1:4173, Codex in-app Chromium browser. No production deployment or DNS change.

## Build and isolation

- `npm run check --workspace @getech/contractors`: 9/9 tests passed.
- `npm run build:production --workspace @getech/contractors`: passed. Indexable artifact generated and inspected, not deployed.
- `npm run build --workspace @getech/contractors`: passed. Final local output is noindex preview.
- `node --check apps/contractors/public/app.js`: passed.
- `git diff --check`: passed.
- `npm install --package-lock-only --ignore-scripts --offline`: passed, 0 reported vulnerabilities in that offline audit. No claim of a fresh comprehensive security scan.
- No files changed under apps/web or packages. Existing legal app build/runtime is outside the campaign's dependency graph; no legal research APIs were called. The original root build script is unchanged. Full legal application build was not rerun because this isolated static application does not import it.
- Static route probes `/workspace`, `/research`, `/api/health`, `/.env`, `/docs/campaign/source-register.md`, encoded parent traversal and `/index.html`: 404. POST `/`: 405. Root: 200.
- Build output has exactly eight allowlisted files. Unexpected files or non-file entries cause build failure. Private research/docs never enter the artifact.

## Browser and interaction results

| Check | Result |
|---|---|
| 1024px desktop hero and operation board | Inspected visually, coherent columns and readable content |
| 390px mobile hero and pricing | Inspected visually, stacked layout and sticky bottom navigation |
| Reflow at 320/390/768/1024/1440 | No horizontal document overflow; client widths 305/375/753/1009/1425 account for scrollbar |
| All six workflow steps | Selected state and matching human approval text verified |
| Keyboard next-stage | Enter advances; final stage wraps back to enquiry |
| Cookie settings Escape | Dialog closes and focus returns to cookie-settings, verified in browser after fix |
| Mobile navigation | How it works and Packages reach correct sections |
| Foundation and Connected details | Open and display expected setup, processing and storage allowances |
| Package comparison | Open, all four capacity columns and values visible in DOM |
| Definitions deep link | Initially reached collapsed details; fixed to open, browser recheck passed |
| Existing booking CTA | Navigated to https://getech.dev/book with campaign UTM labels, calendar page visible |
| Forms | No new form or data collection endpoint. Booking and mailto handoffs intentional. No real appointment booked or email sent |
| Consent rejection/reload | Dialog closes, preference persists, only local app.js in page |
| Consent acceptance | Local event queue active; production tag deliberately suppressed outside contractors.getech.dev |
| Consent withdrawal | Stops collection and reloads after saved rejection; only campaign cookies targeted |
| GPC and unavailable storage | Exercised in deterministic runtime tests, not by changing OS/browser global settings |
| Reduced motion | Browser CSSOM confirms reduce rule removes transitions/animation and smooth scrolling. OS preference emulation unavailable in provided browser API |
| Console warnings/errors | Empty on local page at inspection |
| Social image | PNG 1200 x 630 inspected; missing arrow glyph discovered and replaced by native drawn lines |

Browser captures: [desktop](evidence/desktop-1024.png), [workflow](evidence/workflow-desktop.png), [mobile](evidence/mobile-390.png), [mobile pricing](evidence/packages-mobile.png). Native screenshots at 1024/390 are reliable. A full-page screenshot at a viewport larger than the in-app display produced stitching duplication, so it was not retained as evidence of layout.

## Accessibility scope

Checked accessible page structure and names through the browser accessibility tree, one h1, labelled navigation, skip link, button selected states, polite live region, native details/table semantics, keyboard activation and visible focus styles. No autoplay, flashing effects or hover-only essential content. Six-step textual no-JavaScript fallback supplied; purchase details exist in HTML.

Calculated contrast for principal design pairs: ink on paper 11.80:1; muted copy on paper 5.42:1; muted copy on sage panel 4.90:1; pale copy on dark 8.36:1; hero button text on orange 4.55:1. This is not a full automated WCAG audit of every rendered element. No NVDA/VoiceOver audio pass was available, so screen-reader experience is not claimed fully certified. Pricing table is a labelled horizontal scroll region on narrow screens.

## Performance and analytics limits

At measurement, HTML 30,280 bytes (10,249 gzip), CSS 22,502 (5,566 gzip), JS 10,084 (3,748 gzip), social PNG 45,381. Later small privacy/disclosure fixes slightly change those totals. Social PNG is metadata-only and not requested by normal page rendering. No remote font, UI library, hero raster image or calendar embed on initial load. No third-party assets before analytics consent. Design budget: initial HTML/CSS/JS below 90 KB raw and 25 KB gzip.

Three local HTTP root requests returned 200 in 116.6 ms (first), 4.8 ms and 3.3 ms. These are local request timings, not LCP or field performance. Browser Performance API is unavailable in the provided read-only page environment, so no fabricated Core Web Vitals score is supplied. Verify actual mobile LCP/CLS/INP after authorised staging deployment.

Unit tests exercise the production-host tag gate with a DOM test double, consent-command ordering, accepted/rejected events, revocation, GPC, persistence errors and allowlisted event names. Local browser tests avoid polluting live GA4. Production receipt, account retention, enhanced measurement configuration and completed-calendar events remain launch checks. A click is not a conversion completion.

## Review findings reconciled

Independent Claude plan review completed. It requested better privacy scope, source verification context and non-JavaScript/screen-reader handling. Added campaign privacy disclosure, GPC enforcement and full textual journey; source register and primary links provided in artifact packet. Sitemap/canonical concern resolved with exact-host build tests. Competitor outcome attribution is directly adjacent and no third-party savings figure appears on the page. Independent critique does not itself verify sources.

Further direct review found and fixed mobile words joined by hidden line breaks, the collapsed definition target, a social-card missing glyph, malformed-request handling and withdrawal behavior when preference persistence fails. No native screen-reader audio test or external social scraper check claimed.

Final independent artifact review completed: PASS WITH KNOWN RISKS, contingent on verified UTF-8 and the prelaunch booking dependency. Source-byte inspection confirms actual curly apostrophes, arrows and checkmarks; suspected question marks were review-packet encoding loss, not shipped corruption. Adopted a dedicated gt_contractors cookie prefix following [Google documentation](https://developers.google.com/tag-platform/security/guides/customize-cookies), retaining the GA property but preventing identifier collisions with the legal site. Added exact-prefix deletion tests and native dialog-close focus restoration. Nine tests pass after these fixes.

Rejected proposed expansion of Service.areaServed to UK: US is the deliberate initial campaign market, and a manufacturing research alternative is not an advertised service geography. Stage-zero duplication is a small progressive-enhancement maintenance tradeoff, documented rather than adding a framework. The absent source packet in the plan pass was resolved by including the source register in the artifact pass, not by treating reviewer agreement as verification.

Gate: PASS WITH KNOWN RISKS for the requested local deliverable. Production release remains on HOLD pending explicit authorisation, booking reconciliation and deployed analytics/header checks. The targeted independent re-review of cookie/focus fixes failed with a provider tool-call parsing error. The two full critiques ran; the final targeted fixes were verified against official documentation, passing tests and browser evidence rather than implied independent model approval.
