// Server-side purchasable catalog. Amounts live ONLY here (never trusted
// from the client) and mirror the prices captured from the live site on
// 2026-10-14. `returnPath` is where Stripe sends the buyer back to.
export interface CatalogItem {
  id: string;
  name: string;
  description: string;
  amountCents: number;
  returnPath: string;
}

// Book sales were DISABLED (Layla's ruling, Oct 27, 2026) after the audit
// found a buyer who paid could not read what they bought. The delivery seam
// (accounts + entitlements + server-served chapters) was built Oct 27, 2026,
// the Postgres store was connected, and the Trust manuscript was loaded.
//
// >>> RE-ENABLED Oct 27, 2026 on Layla's instruction ("put checkout up —
// how will I test without it being live"): she runs the real end-to-end
// test purchase against the live checkout. <<<
// /api/checkout creates Stripe sessions for books (signed-in buyers only,
// entitlement granted by the Stripe webhook) and /api/config tells the
// client to render the unlock buttons again.
export const BOOK_CHECKOUT_ENABLED = true;

export const BOOK_ITEM_IDS: ReadonlySet<string> = new Set([
  "doors1",
  "trust",
  "quietlyready",
  "fbguide",
  "nodebook",
  "nodebook2",
  "zuricoloring1",
  "zuricoloring2",
  "kitchencabinet",
]);

/**
 * PDF download products (Dec 15, 2026; Kitchen Cabinet added Dec 24,
 * 2026): the two Zuri Kids coloring books and The Kitchen Cabinet
 * remedies book are NOT chapter-reader books — there is no reader and
 * no chapter text.
 * Buying one grants the same lifetime entitlement as any book (through
 * the same verified Stripe anchor in billing.ts — catalog name + $1.88
 * amount + quantity 1 for THIS item only), and the entitlement unlocks
 * exactly one thing: the authenticated PDF download route
 * GET /api/books/:id/download (see PDF_DOWNLOADS in server/src/index.ts).
 * No ENTITLEMENT_ALIAS entry: Book 1 and Book 2 are separate products —
 * owning one does NOT unlock the other.
 */
export const PDF_ITEM_IDS: ReadonlySet<string> = new Set([
  "zuricoloring1",
  "zuricoloring2",
  "kitchencabinet",
]);

/**
 * Title-experiment pair (Dec 10, 2026): the node book is sold under TWO
 * titles as separate catalog items — "nodebook" ("AI TOOK THE JOB.
 * CRYPTO PAYS THE RENT!") and "nodebook2" ("COINS THAT PAY RENT
 * MONEY!") — so the author can compare which title sells. The CONTENT
 * is the same book, so ownership crosses over: an entitlement for
 * either id counts as owning both (the store's hasEntitlement /
 * listEntitlements expand through this map). The GRANT itself still
 * records the exact item purchased, so per-title sales stay
 * distinguishable in Stripe and in the entitlements table.
 */
export const ENTITLEMENT_ALIAS: Readonly<Record<string, string>> = {
  nodebook: "nodebook2",
  nodebook2: "nodebook",
};

/** Every book id an entitlement for `bookId` effectively unlocks. */
export function entitlementBookIds(bookId: string): string[] {
  const alias = ENTITLEMENT_ALIAS[bookId];
  return alias ? [bookId, alias] : [bookId];
}

// 1-to-1 booking checkout is DISABLED (audit finding, Oct 27, 2026): the
// $48.88 payment delivered nothing — no booking record, no confirmation,
// no session link, and slots could be double-sold. /api/checkout refuses
// this id server-side and the booking page shows availability with no pay
// path. Re-enable only with the separate booking-delivery build (records,
// confirmation email, slot inventory).
export const BOOKING_ITEM_IDS: ReadonlySet<string> = new Set([
  "booking-1to1",
]);

// ---------------------------------------------------------------------------
// Zuri Kids Doodle Club (added Dec 31, 2026): the site's ONE subscription
// product — a kids' finger-coloring area at /doodle, $3.88/month. It is
// deliberately NOT a CATALOG entry and NOT in BOOK_ITEM_IDS: the book
// checkout (/api/checkout, payment mode) and the book grant anchor never
// see it. It has its own checkout endpoint (/api/doodle/checkout,
// subscription mode) and its own anchor in billing.ts
// (verifyDoodleSubscription): an active/trialing Stripe subscription
// whose ONE item is exactly this amount, monthly, under this product
// name, carrying this id in its metadata. Because every app shares one
// Stripe account, that anchor is the whole ballgame — a CryptoBagTracker
// or Kovala subscription at any price grants NOTHING here.
//
// Doodle checkout gate, same style as BOOK_CHECKOUT_ENABLED: the flag
// below is the owner's kill switch, and the endpoint ADDITIONALLY
// requires Stripe to be configured — with no STRIPE_SECRET_KEY the
// subscribe button lands on the same honest "checkout is being
// reconnected" notice as every other product (see /api/config's
// doodleCheckoutEnabled, which ANDs the two). A balance is due ($3.88)
// at subscribe time, so Stripe collects a card — the owner's card rule
// is satisfied. No free trial: Makarios did not ask for one.
export const DOODLE_CHECKOUT_ENABLED = true;

export const DOODLE_SUBSCRIPTION = {
  /** Entitlement id recorded in the store while a subscription is live. */
  id: "doodleclub",
  /** Stripe product name (inline product_data) — part of the anchor. */
  name: "Zuri Kids Doodle Club",
  description:
    "A finger-coloring doodle pad for kids: bright colors, big brushes, and Zuri Kids coloring pages to color in. New pages over time. Cancel any time.",
  amountCents: 388,
  interval: "month" as const,
  returnPath: "/doodle",
};

export const CATALOG: Record<string, CatalogItem> = {
  doors1: {
    id: "doors1",
    name: "Doors — Book One (full unlock)",
    description: "All 18 chapters, yours to keep, forever.",
    amountCents: 299,
    returnPath: "/reader/doors1",
  },
  trust: {
    id: "trust",
    name: "The Trust I Built Before I Needed It (full unlock)",
    description: "All 10 chapters, yours to keep, forever.",
    amountCents: 1888,
    returnPath: "/reader/trust",
  },
  quietlyready: {
    id: "quietlyready",
    name: "Quietly Ready (full unlock)",
    description: "All 14 chapters plus the appendix worksheets, yours to keep, forever.",
    amountCents: 1888,
    returnPath: "/reader/quietlyready",
  },
  fbguide: {
    id: "fbguide",
    name: "How to Get Muse to Write Your Facebook Posts (full unlock)",
    description: "All 9 chapters, yours to keep, forever.",
    amountCents: 99,
    returnPath: "/reader/fbguide",
  },
  nodebook: {
    id: "nodebook",
    name: "AI TOOK THE JOB. CRYPTO PAYS THE RENT! (full unlock)",
    description: "All 16 chapters plus the conclusion, appendices, and worksheet, yours to keep, forever.",
    amountCents: 888,
    returnPath: "/reader/nodebook",
  },
  nodebook2: {
    id: "nodebook2",
    name: "COINS THAT PAY RENT MONEY! (full unlock)",
    description: "All 16 chapters plus the conclusion, appendices, and worksheet, yours to keep, forever.",
    amountCents: 888,
    returnPath: "/reader/nodebook2",
  },
  zuricoloring1: {
    id: "zuricoloring1",
    name: "Zuri Kids Coloring Book — Book 1: Animals, Letters & Numbers (printable PDF)",
    description: "Printable PDF download, 53 pages, yours to keep, forever. Includes a QR code to the Zuri Kids YouTube channel.",
    amountCents: 188,
    returnPath: "/book/zuri-kids-coloring-book-1",
  },
  zuricoloring2: {
    id: "zuricoloring2",
    name: "Zuri Kids Coloring Book — Book 2: Animals (printable PDF)",
    description: "Printable PDF download, 53 pages, yours to keep, forever. Includes a QR code to the Zuri Kids YouTube channel.",
    amountCents: 188,
    returnPath: "/book/zuri-kids-coloring-book-2",
  },
  kitchencabinet: {
    id: "kitchencabinet",
    name: "The Kitchen Cabinet: Home Remedies Your Grandmother Knew (printable PDF)",
    description: "Printable PDF download, 14 pages, 28 remedies in equation format, yours to keep, forever.",
    amountCents: 188,
    returnPath: "/book/the-kitchen-cabinet",
  },
  "service-strategy": {
    id: "service-strategy",
    name: "Strategy Session",
    description: "30-minute 1:1 video session with Abisola.",
    amountCents: 1818,
    returnPath: "/services",
  },
  "service-manuscript": {
    id: "service-manuscript",
    name: "Manuscript Review",
    description: "Full manuscript read with written editorial notes.",
    amountCents: 5555,
    returnPath: "/services",
  },
  "service-ghostwriting": {
    id: "service-ghostwriting",
    name: "Ghostwriting (Limited)",
    description: "Ghostwriting engagement with Abisola.",
    amountCents: 14444,
    returnPath: "/services",
  },
  "booking-1to1": {
    id: "booking-1to1",
    name: "Book a 1-to-1 with Abisola",
    description: "30-minute 1:1 session.",
    amountCents: 4888,
    returnPath: "/booking",
  },
};
