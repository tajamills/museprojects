# zuriprophecies — deploy notes

Standalone static site for Zuri Prophecies (tarot readings, 10 Reiki currents,
four oils). Single self-contained index.html (built in Muse, exported Dec 26,
2026) served by a tiny Express static server, mirroring the other museprojects
apps on Railway.

## Railway setup (owner steps)

1. New service in the museprojects project, source repo `tajamills/museprojects`,
   **Root Directory: `zuriprophecies`**.
2. No variables required. `PORT` is injected by Railway automatically.
3. Verify the site live on the Railway-generated domain first.

## DNS (registrar — owner step)

Railway → service → Settings → Networking → Custom Domain: add
`zuriprophecies.com` (and `www`), then add the exact CNAME/A records Railway
shows at the registrar where the domain was bought.

## Payments

Not wired yet. Order flow currently collects the bag and sends it as a
pre-filled email. Payment decision (Cash App vs Stripe) is the owner's;
Stripe's card dispute window is ~120 days, Cash App payments are
effectively final on receipt.
