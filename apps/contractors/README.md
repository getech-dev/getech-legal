# Getech contractor campaign

Dedicated static campaign for the proposed contractors.getech.dev subdomain. It has no dependency on the private legal app, no new lead database and no runtime npm dependencies.

From the repository root:

```powershell
npm run check --workspace @getech/contractors
npm run build --workspace @getech/contractors
npm run start --workspace @getech/contractors
```

Preview: http://127.0.0.1:4173. Default output is noindex. `build:production` makes a separately reviewed indexable artifact but does not deploy. Only dist is publishable. Keep unknown routes as 404 responses.

Source files are in public. The PNG social card is committed; regenerating it with social-card.py requires Pillow and Windows Georgia/Arial fonts, but normal build does not require Python. The interactive hero illustration is native SVG/HTML. GA4 uses the verified public Getech property, only after consent and only on the production campaign hostname. Local tests queue events without external measurement.

Read [decision memo](../../docs/campaign/decision-memo.md), [offer](../../docs/campaign/offer-and-competition.md), [specification](../../docs/campaign/page-specification.md), [sources](../../docs/campaign/source-register.md), [verification](../../docs/campaign/verification.md) and [deployment checklist](../../docs/campaign/deployment-checklist.md).

Do not deploy or change DNS without explicit owner authorisation. The existing shared booking experience needs wording and duration reconciliation before launch.

## Coolify runtime

Deploy this directory as the Docker build context, with `/Dockerfile` and internal port `8080`. The two-stage image copies only the public build and static server, runs as the `node` user, and checks `/contact`. Set the domain to `https://contractors.getech.dev` and enable HTTPS redirection. Do not publish a host port or attach application secrets. Production uses `HOST=0.0.0.0`; local preview remains loopback only.

Contact requests use an explicit email link. `/book` redirects to `/contact#arrange-call`. A separate contractor Calendly event has been prepared but cannot be activated on the current Free plan. Do not reconnect the law-firm event as a fallback.

## Short enquiry form

The contact page posts name, email and message to /api/contact. Resend delivers plain text to the fixed recipient contact@getech.dev. Reply-To is the visitor's validated email. The server requires runtime-only RESEND_API_KEY and CONTACT_FROM. Use a dedicated sending-only key; never put credentials in the public build or source. CONTACT_ORIGIN defaults to https://contractors.getech.dev. CONTACT_TRUST_PROXY=1 is appropriate only behind the private Coolify proxy network, with no published container port.

The form validates input on both sides, limits request bodies to8KB, applies a honeypot, caps attempts at5 per address per15minutes and accepted sends at10 per address and30 globally per24hours, and uses Resend idempotency keys for retries. Failed provider calls return daily capacity while retaining the short-term attempt limit. Memory counters reset on container restart; this design assumes one replica. Provider errors retain the form input and never return a success response. The UI has a visible email fallback and requires JavaScript. No autoresponder or attachments. Request contents are not stored in an application database or sent to analytics.

The existing Resend account has mail.munai.dev verified. The internal notification sender is Getech website <noreply@mail.munai.dev>; the public contact destination remains contact@getech.dev. A separate sending-only key is held in this app's Coolify runtime configuration. No transcription configuration or existing keys were changed.
