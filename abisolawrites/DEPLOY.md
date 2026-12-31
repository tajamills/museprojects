# abisolawrites — deploy notes

Rebuild of abisolawrites.com (The Abisola Writes Library) off Emergent,
mirroring the other museprojects apps: Node 20 + Express + React 19 +
Tailwind v4, esbuild bundles, multi-stage Dockerfile.

## Railway setup (owner steps)

1. New service in the museprojects project, source repo `tajamills/museprojects`,
   **Root Directory: `abisolawrites`**.
2. Variables:
   - `SITE_URL` — the public URL (Railway domain first, `https://abisolawrites.com` after DNS).
   - `DATABASE_URL` — **owner step, needed for durable accounts/entitlements:**
     add a Postgres database to this Railway service (Add → Database →
     PostgreSQL) and reference its `DATABASE_URL` variable here. Without it
     the server falls back to a local file store, which Railway can wipe on
     redeploy — lifetime book entitlements must live in Postgres.
   - `STRIPE_SECRET_KEY` — when ready to take payments. Until set, all buy/book
     buttons land on the honest "checkout is being reconnected" notice.
   - `STRIPE_WEBHOOK_SECRET` — after creating the webhook endpoint
     `{SITE_URL}/webhooks/stripe` in the Stripe Dashboard (event:
     `checkout.session.completed`). The webhook is what grants a buyer's
     book entitlement after payment.
   - `ADMIN_TOKEN` — optional; when set, enables `POST /api/admin/grant` and
     `/api/admin/revoke` (Bearer token) for manual entitlement grants, e.g.
     honoring a buyer from before the move.
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — later, if Google sign-in
     is ever connected. Email sign-in is the live system (see below);
     `/auth/google` redirects to `/signin` until then.
   - `PORT` is injected by Railway automatically.
3. Accounts + entitlements (built Oct 27, 2026): email sign-up/sign-in with
   scrypt-hashed passwords and server-side sessions; a completed Stripe
   checkout grants a **lifetime** entitlement for the purchased book, keyed
   to the buyer's account (email fallback). Chapter text is served by the
   server only — free chapters publicly, paid chapters to entitled
   accounts — and is never in the client bundle.

## DNS cutover (registrar — owner step)

Point the domain at the Railway service (Railway → service → Settings →
Networking → Custom Domain gives the exact CNAME/A target). Verify the new
site live on the Railway domain first; cancel Emergent only after the custom
domain serves the new build.

## Local run

```sh
npm install
npm run build
npm start          # http://localhost:3000
# or dev-style: PORT=3100 node dist/server.js
```

## Zuri Kids Doodle Club (Dec 31, 2026)

- **Route:** `/doodle` — a kids' finger-coloring pad (Pointer-Events
  canvas, 14 colors, 3 brush sizes, eraser, undo, clear, save-as-PNG)
  plus six outline coloring pages extracted from the Book 1 PDF into
  `server/assets/doodle/` (copied to `dist/downloads/doodle/` at build;
  streamed ONLY to verified subscribers via `GET /api/doodle/pages/:name`,
  never statically served). Nav: "Doodle Club" in the header + a card on
  the home page next to the book grid.
- **Subscription:** $3.88/month, Stripe Checkout in **subscription mode**
  with inline `price_data` (no pre-created Price), product name
  **"Zuri Kids Doodle Club"**, catalog id `doodleclub`
  (`DOODLE_SUBSCRIPTION` in `server/src/catalog.ts`). No trial; a card
  is collected because $3.88 is due at subscribe time.
- **Anchor (the doodle twin of the book anchor):** access is granted
  ONLY by `verifyDoodleSubscription` in `server/src/billing.ts` —
  subscription status active/trialing + `metadata.itemId === "doodleclub"`
  + exactly one item, quantity 1, 388¢ USD, recurring monthly, and the
  EXPANDED product name "Zuri Kids Doodle Club". Every path (webhook
  subscription events + doodle checkout completion, per-user access
  check, checkout return confirm, interval sweep) funnels through
  `applyDoodleSubscriptionState`, which reconciles the store's
  `doodleclub` entitlement with Stripe's current truth — **a
  cancelled/lapsed subscription is revoked on the next sync.** Foreign
  subscriptions on the shared account (CryptoBagTracker, Kovala…)
  verify false and grant nothing; the billing harness covers this
  (section "zuri kids doodle club").
- **Flag:** `DOODLE_CHECKOUT_ENABLED` in `catalog.ts` (default `true`)
  AND Stripe env present — otherwise the subscribe button lands on the
  same `/checkout-unavailable` "being reconnected" notice as the books.
  The book flag and book billing paths are untouched.
- **Live state at delivery (Dec 31, 2026):** code-complete and verified
  locally (build + typecheck + harness + live HTTP checks). The
  production Stripe env state is the owner's: if `STRIPE_SECRET_KEY` is
  absent in production, the page serves the paywall landing with the
  honest reconnect notice and nobody can subscribe yet — same seam as
  the books.

## Delivery system state (Oct 27, 2026)

- **Billing anchor (redo, Nov 5, 2026 — owner order "Redo billing for ALL"):** all of Layla's apps share ONE Stripe account, so entitlement grants are now anchored to THIS product in `server/src/billing.ts`: a completed Checkout Session grants a book ONLY after verification against Stripe's own records — mode "payment", status complete, payment_status paid/no_payment_required, metadata.itemId naming a catalog book, AND the session's line items read back from Stripe matching the catalog item exactly (one item, qty 1, catalog amount in USD, catalog product name). Checkout builds sessions with inline `price_data` (no pre-created Stripe Price objects exist for these books), so the line-item match is the price anchor. Webhook, per-user reconcile, and the global sweep all funnel through the same verified grant — foreign-product sessions (subscriptions, CryptoAlerts, Kovala) grant nothing here. Refund rule (unchanged): refunds/chargebacks do NOT revoke lifetime access; only `/api/admin/revoke` removes it. Manual comps via `/api/admin/grant` (source "manual", ADMIN_TOKEN) are untouched. `/healthz` carries a `build` tag so deploys are provable. Harness: `node scripts/run-billing-tests.mjs`.

- **Manuscript text** — served from the server (`server/src/content-data.ts`,
  generated by `scripts/build-content.mjs` from the manuscripts). Doors:
  Prologue + Chapters 1–14 loaded (canonical v2, ~42k words); Chapters
  15–17 have NO text anywhere we hold — the catalog lists 18 chapters.
  **Trust: NO manuscript text exists in the workspace at all** — all 10
  chapter slots are structured but empty until Layla supplies the text.
  Quietly Ready: all 17 entries loaded from the guide draft. Never paste
  manuscript text into the client bundle (Layla's anti-sharing decision,
  2026-10-15) — regenerate `content-data.ts` instead.
- **Zuri Kids coloring books (added Dec 15, 2026, LOCAL ONLY — not yet deployed):** two PDF download products, `zuricoloring1` ("Book 1: Animals, Letters & Numbers", `/book/zuri-kids-coloring-book-1`) and `zuricoloring2` ("Book 2: Animals", `/book/zuri-kids-coloring-book-2`), $1.88 each in both catalogs. No reader/chapters: buying grants the usual verified lifetime entitlement (billing anchor unchanged — catalog name + 188¢ + qty 1 for that item only; the two books do NOT alias each other), which unlocks `GET /api/books/:id/download`. Source PDFs live in `server/assets/`; `scripts/build-server.mjs` copies them to `dist/downloads/` (beside the bundle, never into `dist/client/`, so they are not publicly served) and the route streams them to signed-in owners only (401 signed-out, 403 unentitled, with the reconcile heal). Deploy = the normal Railway deploy of this project; no new env vars. The live public purchase path is UNPROVEN until a real test purchase passes on the deployed site.
- **The Kitchen Cabinet (added Dec 24, 2026, LIVE):** a third PDF download product, `kitchencabinet` ("The Kitchen Cabinet: Home Remedies Your Grandmother Knew", `/book/the-kitchen-cabinet`), $1.88, same pattern as the Zuri Kids books (catalog + PDF_ITEM_IDS + PDF_DOWNLOADS + `server/assets/kitchen-cabinet-remedies.pdf` + client PdfBook with cover `/kitchen-cabinet-cover.png`). Verified live Dec 24 (build `2026-12-24-v36-kitchen-cabinet`): page 200, download route 401 signed-out. The paid purchase path for this book is UNPROVEN until a real $1.88 test purchase passes (live Stripe = real charge).
- **Book checkout** — DISABLED by one flag: `BOOK_CHECKOUT_ENABLED = false`
  in `server/src/catalog.ts`. Re-enable (after a real test purchase passes)
  by flipping it to `true`: the unlock buttons reappear (the client reads
  `/api/config`) and `/api/checkout` starts creating book sessions for
  signed-in buyers, with the webhook granting entitlements. Nothing else
  needs to change.
- **Booking** — the 1:1 pay path is DISABLED (client + server): the old
  flow charged $48.88 and delivered nothing (no record, confirmation, or
  session link; slots could double-sell). `/booking` shows availability
  only. Re-enable only with the booking-delivery build (records,
  confirmation email, slot inventory) — remove `booking-1to1` from
  `BOOKING_ITEM_IDS` in `server/src/catalog.ts` as part of that build.
- **Stripe** — env-var only; see `.env.example`.
- **Google sign-in** — not connected; `/auth/google` redirects to the
  working email sign-in at `/signin`. Connecting Google later needs a
  Google Cloud OAuth client (owner step).
