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

## Live contractor release, 9 September 2026

Live: https://contractors.getech.dev/contact. Source commit d50c586c090008edac3bcded955d29030c0e62e6 on codex/contractor-campaign. Registry image 127.0.0.1:5000/getech-contractors:d50c586, digest sha256:16d555c7cfb9a255e542813e0e84f9c465029818deea5f27a9ca38ce8bae31f8. Coolify application lwgzrvco9r84qwbsb6fad5fl; successful deployment ssjk1sxasjn34wky5opcasjr. Container reported healthy.

The stored Coolify deploy key could not read this repository. Used the established server-local registry approach: archive only apps/contractors from the pushed commit, build its Dockerfile under the existing production-build lock, push the separately named image, and deploy that image through the contractor Coolify app. No existing app or deploy script was modified. Health host is explicitly 127.0.0.1 because the image binds IPv4 and the initial localhost probe resolved incorrectly. The initial failed deployments did not replace existing legal containers. One duplicate contractor deployment was cancelled while still queued.

Production HTTP checks: / and /contact return200; /book returns308 to /contact#arrange-call; /contact/ returns308 to /contact; HTTP redirects302 to HTTPS. Styles, JavaScript, social image, robots and sitemap return200. /.env and /workspace return404. Production contact is indexable with its own canonical. Live JavaScript contains the correct UTF-8 apostrophe and arrow; suspected question marks in Claude's packet are a transport artifact.

Eleven automated tests pass. Real local browser: contact consent accept and reject work; no document overflow at viewport widths320,390,768,1024,1440; desktop/mobile screenshots saved. Live browser: no analytics script before acceptance, script added only after acceptance; rejection clicked. Browser session ended before post-reload inspection, so final live cookie deletion and GA ingestion are not claimed. The browser DOM inspection API does not expose document.cookie. These remain measurement verification limitations, not a claim of a full browser privacy audit.

Claude reviewed the diff and targeted follow-up, both PASS WITH KNOWN RISKS. Closed redirect-test and contact-page script-initialization gaps. Confirmed UTF-8 source and live response. Cookie-name behavior remains covered by local unit tests and prior provider documentation, not live cookie inspection. Optional HSTS and broader cross-browser checks deferred.

Calendar: separate event prepared with contractor title, description and question. Free plan blocks a second active event. No plan upgrade, appointment, email or legal event change. Live page offers clearly labelled email scheduling and a visible address. Awaiting user's preference for future self-service scheduling.

GitHub: existing CI workflow runs on pushes, but existing deploy-legal.yml runs only on main. There is no contractor deployment Action. Coolify automatic and preview deployments are disabled. Future releases require a new immutable contractor image and an explicit Coolify deployment; pushing this branch alone does not release it.

## Live short enquiry form, 9 September 2026

Released source f7a40a7 on codex/contractor-campaign. Image 127.0.0.1:5000/getech-contractors:f7a40a7, digest sha256:ab38dfd44ba308bba5f58f8a94211ed606fe4d473b0697d91afe142eb187d909. Coolify deployment hcrp8k4qjajdaq3nqngzrsrm finished; contractor container healthy. Existing legal web/worker and admin images and uptimes remained unchanged.

Three-field form is live at https://contractors.getech.dev/contact. The live browser submission showed the success message and focused its status region. One clearly labelled test was sent, with marker FORM-VERIFY-20260909-F7A40A7. Resend reports delivered for email c0c7fbbc-087b-48d3-bd18-9edf78635582, recipient contact@getech.dev, with the supplied reply address retained. This confirms receiving-server delivery, not the mailbox folder where the message appears. No visitor autoresponder was sent.

The existing transcription project's Resend account and verified mail.munai.dev sender were reused. The contractor app has its own sending-only key, stored only as a Coolify runtime variable. Original transcription credentials and configuration are unchanged. No new plan, domain or DNS changes. Internal notifications use Getech website <noreply@mail.munai.dev> and go only to contact@getech.dev.

Automated coverage:22 tests across the existing suite and contact suite pass. Covers malformed/oversized input, injection attempts, cross-origin rejection, unavailable service, provider failure, concurrency, provider idempotency, per-address and global quota expiry, failed-send refunds, frontend retry state and forwarding-prefix spoof resistance. Real browser validates required fields, preserves input after failure, and completes a successful live send. Desktop/mobile reviewed; no overflow at320/390/768/1024/1440. Screenshots: form-mobile.png and form-live-success.png.

Live HTTP checks: contact page and form script200, server module and .env404, GET/api/contact405, foreign-origin POST403, /book308 to contractor contact section. Runtime variables confirmed runtime-only, not build-time. CONTACT_TRUST_PROXY=1 is configured for the current single private Coolify proxy. Multi-proxy/CDN changes require revisiting address resolution; no two-external-IP production rate-limit exercise was performed.

Claude's initial and targeted reviews completed with PASS WITH KNOWN RISKS. Closed the daily-cap test gap, added a10/address/day cap, returned failed-send daily capacity while retaining5 attempts/15minutes, and prevented edits being lost during an in-flight send. Retained the deliberate30/day global ceiling to protect the shared free-plan quota. Distributed spam can consume that allowance; the visible email address and error-message fallback remain available. Counters are in memory and reset on restart; one replica only. Review packet punctuation concerns were transport artifacts, as verified in rendered pages and UTF-8 source. Resend's documented provider idempotency window is24hours. No claim of CAPTCHA-level bot prevention or a full cross-browser accessibility audit.

Reference: https://resend.com/docs/api-reference/emails/send-email and https://resend.com/docs/dashboard/emails/idempotency-keys. Release gate: PASS WITH KNOWN RISKS.
