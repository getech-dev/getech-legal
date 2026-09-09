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
