# Deployment and DNS checklist

No publishing, push, DNS changes or production configuration changes were performed. This is a local, reviewable campaign, on branch codex/contractor-campaign.

## Release boundaries and prerequisites

- Obtain explicit owner authorisation before publishing or changing DNS. Do not merge into a branch that automatically deploys the legal app as a substitute for separate campaign deployment.
- Resolve the existing booking experience at https://getech.dev/book: law-firm metadata and copy remain; the embedded provider URL ends in /15mins while the page says 30 minutes. Confirm actual event duration and neutral/contractor wording in the owning marketing repository. Do not create a second unverified calendar.
- Confirm offered staffing, US Eastern overlap, prices, tax treatment, technology rate card and cancellation terms before public sale. They are proposed launch terms, not existing contracted capacity.
- Confirm campaign privacy/controller wording, hosting logs and retention, Google Analytics property access and retention settings. Test that this site's cookie choice has no effect on the legal site's independent consent.
- Recheck S1/S2/C2/C5 source links and contextual claims. No launch requires a fabricated testimonial. Keep B1 and other buyer briefs out of public social proof.

## Build and deploy a separate static origin

1. From this repository, run `npm run check --workspace @getech/contractors` and `npm run build:production --workspace @getech/contractors`. Node 20.9+ is sufficient; no runtime packages are added. The committed social PNG avoids a Python build dependency.
2. Publish only `apps/contractors/dist` to a dedicated static host. Do not publish the repository root, apps/web, research outputs, secrets or docs. Build uses an explicit public allowlist and rejects unexpected output entries.
3. Configure root `/` to index.html. Unknown URLs must return 404.html with status 404, with no SPA fallback. Redirect `/index.html` to `/` at the edge if the static host serves it directly. No rewrites into the private legal app.
4. Port the security headers from server.mjs to the static host. Enforce HTTPS, TLS, HSTS after domain validation, `nosniff`, frame denial, restrictive referrer policy and the documented CSP. No calendar iframe is embedded here. Enable gzip/Brotli for text. HTML should revalidate; use short cache lifetimes unless asset filenames are fingerprinted.
5. Preview deployments must use the default `build` command (noindex/nofollow, robots disallow, empty sitemap) and preferably access protection. Canonical remains the eventual campaign URL. Never expose preview records through root-site navigation or sitemaps.

## DNS change, only after approval

1. Inspect existing contractors.getech.dev records and take a rollback snapshot. Do not touch apex getech.dev, www, mail, admin, research or wildcard records.
2. Create only the campaign host record requested by the chosen provider, typically a CNAME. Use the provider's actual returned target, never a guessed address. Validate existing CAA rules before certificate issuance.
3. Use a short initial TTL such as 300 seconds if supported. Verify certificate coverage for contractors.getech.dev and HTTPS redirect. Use origin verification rather than publishing an unfinished placeholder.
4. Confirm root 200; private/hidden path probes 404; social.png 200 image/png; CSS and JS load; no accidental directory listing.
5. Inspect canonical, OG and X tags, JSON-LD, production robots and sitemap. Sitemap contains exactly `https://contractors.getech.dev/`. Do not add this campaign to the legal navigation or sitemap without a separate request.

## Conversion and privacy verification after authorised launch

- Reject or dismiss consent: zero Google tag/measurement requests. GPC overrides saved acceptance. No embedded Calendly requests on the campaign page.
- Accept: property G-NJKN9BQRNL loads on contractors.getech.dev only, analytics consent granted, ads consent denied. Verify page_view and campaign_vertical=contractors, then booking_intent, review_interest, email_intent, package_expand and workflow_step. Parameters contain fixed labels, not names, email, job information or incoming query strings.
- Disable unwanted enhanced-measurement features at the Google property/stream if they would capture extra data outside the declared event set. Verify real network payloads and account retention. Local tests do not establish ingestion in Google Analytics.
- Confirm cookies are named gt_contractors_ga and gt_contractors_ga_NJKN9BQRNL and are host-scoped. The campaign deliberately uses a separate cookie prefix while retaining the shared measurement property, so visitors may be counted separately across the legal site and campaign. Do not remove the prefix to pursue cross-site identity without a privacy review.
- Withdrawal: disable analytics, remove only campaign host-scoped analytics cookies and reload to unload listeners. Repeat in a browser with blocked storage. If preference persistence fails, the current page stops tracking but future visits may ask again or read older storage; provide clear support guidance.
- Booking intent is a click, never a completed booking. Completion tracking belongs to the existing calendar flow and must be verified separately with the marketing owner. Preserve static UTM campaign labels. Do not book a real appointment or send test enquiries without authority.
- Use platform preview debuggers for Facebook, LinkedIn, WhatsApp and X after DNS works. PNG is 1200 x 630, with absolute metadata URLs. Local rendering is verified; external scraper caches cannot be verified predeployment.

## Rollback and operation

Keep the previous campaign release and DNS snapshot. Revert the campaign artifact or remove its new DNS record if launch checks fail, without touching the legal site. Monitor campaign root status, broken assets, booking availability and consent errors. Assign an owner for weekly conversion review and monthly source/price review. Measure real mobile performance after deployment; local timing is not a Core Web Vitals result.

## Local review

Run `npm run build --workspace @getech/contractors` then `npm run start --workspace @getech/contractors`. The local server binds only to 127.0.0.1:4173 and serves a strict allowlist. It is a preview server, not the proposed public infrastructure.

## Current release override, 9 September 2026

Authorised manual deployment is complete. See verification.md for source, image digest, Coolify identifiers and live checks. The earlier HOLD checklist is the historical pre-authorisation record. Calls are arranged by email; the separate Calendly event remains inactive due to the Free-plan limit. No contractor auto-deployment workflow exists.

For another manual release, archive the apps/contractors subtree from the pushed commit, build its Dockerfile with the archive directory as context under /var/lock/getech-production-build.lock, and tag/push only 127.0.0.1:5000/getech-contractors with that commit identifier. Set that image tag on Coolify app lwgzrvco9r84qwbsb6fad5fl, deploy and wait for success. Keep health host127.0.0.1, port8080 and path/contact. Recheck HTTPS, routes and the other app statuses. Do not use the legal deployer, which is bound to legal web/worker targets.

Rollback: redeploy a previously verified contractor image tag on this app only. For this first release, stopping only the contractor app withdraws the site. Never change shared proxy settings, legal domains or legal application image tags as a contractor rollback.

## Form-era rollback and configuration

Current application includes a server-side Resend contact handler. Keep RESEND_API_KEY and CONTACT_FROM as runtime-only configuration. The key has sending-only permissions; use the existing verified sender described in README.md. Do not put it in an image, GitHub artifact, build argument or source file. CONTACT_TRUST_PROXY=1 depends on the single private Coolify proxy and absence of a published application port.

Rollback to d50c586 restores the previous working email-link page if form delivery fails. Restore only this contractor app image. The new form's30/day global allowance intentionally protects the existing shared delivery quota; a larger campaign requires reviewing that limit and provider capacity. See verification.md for live delivery evidence and known limits.
