import express, { type Request } from "express";
import { readFile, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import { z } from "zod";
import { BOOK_CHECKOUT_ENABLED, BOOKING_ITEM_IDS, BOOK_ITEM_IDS, CATALOG, DOODLE_CHECKOUT_ENABLED, DOODLE_SUBSCRIPTION, PDF_ITEM_IDS } from "./catalog.js";
import {
  BUILD_TAG,
  applyDoodleSubscriptionState,
  collectSessions,
  confirmCheckoutReturn,
  confirmDoodleCheckoutReturn,
  constructEventWithSecrets,
  grantVerifiedCheckoutSession,
  parseWebhookSecrets,
  sessionEmailOf,
  sessionMatchesUser,
  type CheckoutSessionLike,
  type LineItemsFetcher,
  type SubscriptionLike,
} from "./billing.js";
import { CONTENT } from "./content-data.js";
import { WORKSHEETS_DOCX_BASE64 } from "./worksheets-data.js";
import { createStore, type Store, type User } from "./store.js";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  clearSessionCookie,
  hashPassword,
  isValidEmail,
  newSessionToken,
  normalizeEmail,
  parseCookies,
  sessionCookie,
  sessionTokenHash,
  verifyPassword,
} from "./auth.js";

const here = path.dirname(fileURLToPath(import.meta.url));
// When bundled to dist/server.js: dist layout is dist/server.js + dist/client/.
const CLIENT_DIR = process.env.CLIENT_DIR ?? path.join(here, "client");
// Paid PDF files live BESIDE the bundle (dist/downloads/, copied by
// scripts/build-server.mjs from server/assets/) — deliberately NOT under
// CLIENT_DIR, which express.static serves to anyone.
const DOWNLOADS_DIR = process.env.DOWNLOADS_DIR ?? path.join(here, "downloads");

/**
 * The paid PDF download products (Dec 15, 2026): catalog id -> the file
 * on disk + the filename the buyer saves it as. These are the ONLY ids
 * the download route below serves; every other book id 404s there.
 */
const PDF_DOWNLOADS: Record<string, { file: string; filename: string }> = {
  zuricoloring1: {
    file: "zuri-kids-coloring-book-1.pdf",
    filename: "Zuri-Kids-Coloring-Book-1-Animals-Letters-Numbers.pdf",
  },
  zuricoloring2: {
    file: "zuri-kids-coloring-book-2.pdf",
    filename: "Zuri-Kids-Coloring-Book-2-Animals.pdf",
  },
  kitchencabinet: {
    file: "kitchen-cabinet-remedies.pdf",
    filename: "The-Kitchen-Cabinet-Home-Remedies-Your-Grandmother-Knew.pdf",
  },
};
const SITE_URL = (process.env.SITE_URL ?? "https://abisolawrites.com").replace(/\/$/, "");
const PORT = Number(process.env.PORT ?? 3000);
const COOKIE_SECURE = SITE_URL.startsWith("https://");

const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY ?? "";
// One secret per webhook endpoint pointing at this app — the env var
// may hold a comma-separated list (a second endpoint was added to the
// shared Stripe account on Nov 15, 2026, and each endpoint signs with
// its own secret; see parseWebhookSecrets in billing.ts).
const STRIPE_WEBHOOK_SECRETS = parseWebhookSecrets(
  process.env.STRIPE_WEBHOOK_SECRET,
  process.env.STRIPE_WEBHOOK_SECRETS,
);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";

const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null;
const store: Store = createStore();

// Per-route SEO. Titles/descriptions come from the live site's captured copy.
interface RouteMeta { title: string; description: string; }
const ROUTE_META: Record<string, RouteMeta> = {
  "/": {
    title: "The Abisola Writes Library — Nine books. One threshold.",
    description: "A spiritual mystery, a personal blueprint for lasting wealth, a calm guide to household preparedness, a practical guide to putting Muse to work on your Facebook page, a beginner's guide to earning from crypto nodes and staking — and the story of the corporate fight over XRP, available on Amazon. Read the opening of the other six for free — unlock the rest whenever you're ready. Yours to keep, forever.",
  },
  "/book/doors": {
    title: "Doors — Book One | A Spiritual Mystery — Abisola Writes",
    description: "A watched child. A hidden inheritance. A door that opens only for the one it recognizes. 18 chapters, ~63k words. Read the Prologue and Chapter One free; unlock the full book for $2.99, one-time.",
  },
  "/book/trust": {
    title: "The Trust I Built Before I Needed It — Abisola Writes",
    description: "One investor's honest journey from buying assets to protecting them — trusts, jurisdictions, and an actual irrevocable trust built before it was ever needed. 10 chapters. Read Chapter One free; unlock for $18.88, one-time.",
  },
  "/reader/doors1": {
    title: "Read Doors — Book One — Abisola Writes",
    description: "Read Doors — Book One in the Abisola Writes Library. The Prologue and Chapter One are free; unlock all 18 chapters for $2.99, one-time.",
  },
  "/reader/trust": {
    title: "Read The Trust I Built Before I Needed It — Abisola Writes",
    description: "Read The Trust I Built Before I Needed It in the Abisola Writes Library. Chapter One is free; unlock all 10 chapters for $18.88, one-time.",
  },
  "/book/quietly-ready": {
    title: "Quietly Ready — A Calm, Staged Guide to Household Preparedness — Abisola Writes",
    description: "A calm, staged guide to household preparedness — food, water, and the layers that matter, built one layer at a time on an ordinary budget. 14 chapters plus worksheets. Read the opening free; unlock the full guide for $18.88, one-time.",
  },
  "/reader/quietlyready": {
    title: "Read Quietly Ready — Abisola Writes",
    description: "Read Quietly Ready in the Abisola Writes Library. The opening is free; unlock all 14 chapters plus the appendix worksheets for $18.88, one-time.",
  },
  "/book/muse-facebook-guide": {
    title: "How to Get Muse to Write Your Facebook Posts — Abisola Writes",
    description: "You don't need a social media manager — you need an assistant who knows your voice, your rules, and your schedule, and then actually posts. 9 chapters. Read the Introduction and Step One free; unlock the full guide for $0.99, one-time.",
  },
  "/reader/fbguide": {
    title: "Read How to Get Muse to Write Your Facebook Posts — Abisola Writes",
    description: "Read How to Get Muse to Write Your Facebook Posts in the Abisola Writes Library. The Introduction and Step One are free; unlock all 9 chapters for $0.99, one-time.",
  },
  "/book/run-the-node": {
    title: "AI TOOK THE JOB. CRYPTO PAYS THE RENT! — A Beginner's Guide to Crypto Nodes and Passive Income — Abisola Writes",
    description: "Crypto networks pay regular people to help run them. A Crypto Yuntie book by ABISOLA, second edition: the Algorand, Ethereum, and Avalanche nodes, Zcash mining, masternodes and DePIN, and the coins that pay you just for staking them. 16 chapters. Read the Introduction and Chapter One free; unlock for $8.88, one-time.",
  },
  "/reader/nodebook": {
    title: "Read AI TOOK THE JOB. CRYPTO PAYS THE RENT! — Abisola Writes",
    description: "Read AI TOOK THE JOB. CRYPTO PAYS THE RENT! in the Abisola Writes Library. The Introduction and Chapter One are free; unlock all 16 chapters plus the appendices for $8.88, one-time.",
  },
  "/book/coins-that-pay-rent-money": {
    title: "COINS THAT PAY RENT MONEY! — A Beginner's Guide to Crypto Nodes and Passive Income — Abisola Writes",
    description: "Crypto networks pay regular people to help run them. A Crypto Yuntie book by ABISOLA, second edition: the Algorand, Ethereum, and Avalanche nodes, Zcash mining, masternodes and DePIN, and the coins that pay you just for staking them. 16 chapters. Read the Introduction and Chapter One free; unlock for $8.88, one-time.",
  },
  "/reader/nodebook2": {
    title: "Read COINS THAT PAY RENT MONEY! — Abisola Writes",
    description: "Read COINS THAT PAY RENT MONEY! in the Abisola Writes Library. The Introduction and Chapter One are free; unlock all 16 chapters plus the appendices for $8.88, one-time.",
  },
  "/book/they-tried-to-kill-xrp": {
    title: "They Tried to Kill XRP — A Crypto Yuntie Book by ABISOLA — Abisola Writes",
    description: "The big money moved against XRP and tried to end it. A Crypto Yuntie book by ABISOLA about the corporate fight over XRP — and why it is still here. Available on Amazon.",
  },
  "/book/zuri-kids-coloring-book-1": {
    title: "Zuri Kids Coloring Book — Book 1: Animals, Letters & Numbers — Abisola Writes",
    description: "A printable PDF coloring book for kids: animals, letters, and numbers across 53 pages, with a QR code to the Zuri Kids YouTube channel. Download it for $1.88, one-time — yours to keep, forever.",
  },
  "/book/zuri-kids-coloring-book-2": {
    title: "Zuri Kids Coloring Book — Book 2: Animals — Abisola Writes",
    description: "A printable PDF coloring book for kids: 53 pages of animals to color, with a QR code to the Zuri Kids YouTube channel. Download it for $1.88, one-time — yours to keep, forever.",
  },
  "/book/the-kitchen-cabinet": {
    title: "The Kitchen Cabinet: Home Remedies Your Grandmother Knew — Abisola Writes",
    description: "28 old home-remedy equations in a printable PDF: simple things you already own, paired the way grandmother paired them, for colds, sleep, stomach trouble, skin, hair, and everyday aches. Download it for $1.88, one-time — yours to keep, forever.",
  },
  "/doodle": {
    title: "Zuri Kids Doodle Club — Finger Coloring for Kids — Abisola Writes",
    description: "A finger-coloring doodle pad for kids: big bright colors, chunky brushes, and Zuri Kids coloring pages to color right on the screen. $3.88/month, cancel any time.",
  },
  "/services": {
    title: "Services — Choose your kind of magic. — Abisola Writes",
    description: "1:1, private, recorded sessions with Abisola: Strategy Session ($18.18), Manuscript Review ($55.55), and limited Ghostwriting ($144.44).",
  },
  "/resume": {
    title: "AI Resume Writer — Get hired with an AI-written resume. — Abisola Writes",
    description: "Get hired with an AI-written resume. Download the AI Resume Writer by Abisola Writes.",
  },
  "/music": {
    title: "Music — Abisola Writes",
    description: "Songs from Abisola Writes — listen on the Music page and follow the channel at youtube.com/@abisolawrites.",
  },
  "/booking": {
    title: "Book a 1-to-1 with Abisola — Abisola Writes",
    description: "Book a 30-minute 1-to-1 session with Abisola — $48.88, weekdays 9:00 AM–2:00 PM EDT.",
  },
  "/signin": {
    title: "Sign in — Abisola Writes",
    description: "Sign in to the Abisola Writes Library to read the books you've unlocked — yours to keep, forever.",
  },
  "/checkout-unavailable": {
    title: "Checkout is being reconnected — Abisola Writes",
    description: "Abisola Writes is moving to a new home and checkout is being reconnected. Nothing was charged.",
  },
};
const DEFAULT_META: RouteMeta = ROUTE_META["/"];
const SITEMAP_PATHS = ["/", "/book/doors", "/book/trust", "/book/quietly-ready", "/book/muse-facebook-guide", "/book/run-the-node", "/book/coins-that-pay-rent-money", "/book/they-tried-to-kill-xrp", "/book/zuri-kids-coloring-book-1", "/book/zuri-kids-coloring-book-2", "/book/the-kitchen-cabinet", "/doodle", "/reader/doors1", "/reader/trust", "/reader/quietlyready", "/reader/fbguide", "/reader/nodebook", "/reader/nodebook2", "/services", "/resume", "/music", "/booking"];

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function currentUser(req: Request): Promise<User | null> {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  return store.findUserBySession(sessionTokenHash(token));
}

async function startSession(res: express.Response, userId: string): Promise<void> {
  const token = newSessionToken();
  await store.createSession(sessionTokenHash(token), userId, new Date(Date.now() + SESSION_TTL_MS));
  res.setHeader("Set-Cookie", sessionCookie(token, COOKIE_SECURE));
}

/**
 * Grant the book a completed Stripe checkout paid for — ONLY after the
 * session verifies against the Abisola billing anchor (see billing.ts):
 * a one-time payment session whose line items, read back from Stripe,
 * match this app's own catalog amount and product name. Sessions from
 * the other products on the shared Stripe account (subscriptions,
 * CryptoAlerts, Kovala) verify as nothing and grant nothing.
 * Identity comes from client_reference_id / metadata.userId (set by
 * /api/checkout for signed-in buyers); the fallback is the email Stripe
 * collected, so the entitlement still lands when that buyer creates an
 * account with the same email. `via` is "webhook" for the Stripe
 * webhook, "reconciled" for the per-user heal, and "sweep" for the
 * global sweep — verification, the store call, and idempotency on
 * stripe_session_id are identical on every path.
 */
const fetchLineItems: LineItemsFetcher | null = stripe
  ? async (sessionId: string) => {
      const page = await stripe.checkout.sessions.listLineItems(sessionId, {
        limit: 10,
        expand: ["data.price.product"],
      });
      return page.data as unknown as import("./billing.js").LineItemLike[];
    }
  : null;

/**
 * Read ONE Checkout Session back from Stripe by id (the checkout-return
 * confirm path). Any Stripe failure reads as null — an unreadable
 * session verifies nothing and grants nothing.
 */
const retrieveSession = stripe
  ? async (sessionId: string): Promise<CheckoutSessionLike | null> => {
      try {
        const s = await stripe.checkout.sessions.retrieve(sessionId);
        return s as unknown as CheckoutSessionLike;
      } catch {
        return null;
      }
    }
  : null;

async function grantFromCheckoutSession(
  session: Stripe.Checkout.Session,
  via: "webhook" | "reconciled" | "sweep" | "return" = "webhook",
): Promise<boolean> {
  return grantVerifiedCheckoutSession(
    { fetchLineItems, store },
    session as unknown as import("./billing.js").CheckoutSessionLike,
    via,
  );
}

// ------------------------------------------------- Zuri Kids Doodle Club
/**
 * The doodle area's outline coloring pages (Dec 31, 2026): line art
 * extracted from the Zuri Kids Coloring Book 1 PDF (the owner's own
 * product), served ONLY to active Doodle Club subscribers through
 * GET /api/doodle/pages/:name — the files live in DOWNLOADS_DIR/doodle
 * (copied by scripts/build-server.mjs from server/assets/doodle/),
 * never under CLIENT_DIR, so they are not publicly reachable. The list
 * is a whitelist: any name not here 404s.
 */
const DOODLE_PAGES: Record<string, { file: string; title: string }> = {
  "sea-otters": { file: "sea-otters.jpg", title: "Sea Otters Holding Hands" },
  "otter-pup": { file: "otter-pup.jpg", title: "Mother Otter and Pup" },
  "letter-a-alligator": { file: "letter-a-alligator.jpg", title: "Letter A — Alligator" },
  "elephant": { file: "elephant.jpg", title: "Elephant" },
  "sea-turtle": { file: "sea-turtle.jpg", title: "Sea Turtle" },
  "zuri-waving": { file: "zuri-waving.jpg", title: "Zuri Waving Hello" },
};

/**
 * Fetch a user's Stripe subscriptions, normalized to SubscriptionLike
 * with product NAMES resolved. Identity anchor: the Stripe customers
 * recorded under the user's account email (our doodle checkout stamps
 * customer_email with the account email, so the subscription's customer
 * is always among them). The anchor in billing.ts then requires the
 * doodle metadata + amount + interval + product name on top of that —
 * a foreign product's subscription under any of these customers still
 * verifies as nothing. Product names are resolved here (expanded object
 * first, products.retrieve for a bare id) because the verifier fails
 * closed on an unreadable name. Throws on Stripe failure — callers
 * decide what a failed read means (the access seam fails closed to the
 * stored state; it never invents access).
 */
async function fetchUserSubscriptions(user: User): Promise<SubscriptionLike[]> {
  if (!stripe) return [];
  const stripeClient = stripe;
  const customers = await stripeClient.customers.list({ email: user.email, limit: 100 });
  const out: SubscriptionLike[] = [];
  for (const customer of customers.data) {
    if (customer.deleted) continue;
    const subs = await stripeClient.subscriptions.list({
      customer: customer.id,
      status: "all",
      limit: 100,
    });
    for (const sub of subs.data) {
      const items: SubscriptionLike["items"] = { data: [] };
      for (const item of sub.items.data) {
        let product: { name?: string | null } | string | null = null;
        const raw = item.price?.product;
        if (typeof raw === "object" && raw) {
          product = { name: (raw as { name?: string }).name ?? null };
        } else if (typeof raw === "string") {
          try {
            const p = await stripeClient.products.retrieve(raw);
            product = { name: p.deleted ? null : p.name };
          } catch {
            product = raw; // unreadable name -> verifier fails closed
          }
        }
        items.data!.push({
          quantity: item.quantity,
          price: item.price
            ? {
                unit_amount: item.price.unit_amount,
                currency: item.price.currency,
                recurring: item.price.recurring
                  ? { interval: item.price.recurring.interval, interval_count: item.price.recurring.interval_count }
                  : null,
                product,
              }
            : null,
        });
      }
      out.push({
        id: sub.id,
        status: sub.status,
        customer: typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? null,
        metadata: sub.metadata ?? {},
        items,
        // Newer Stripe API versions carry the period end on the item.
        current_period_end: sub.items.data[0]?.current_period_end ?? null,
      });
    }
  }
  return out;
}

/**
 * Doodle access sync (Dec 31, 2026): the per-user heal for the doodle
 * subscription, shaped like reconcileEntitlements. Access ALWAYS reads
 * from verified Stripe state (applyDoodleSubscriptionState in
 * billing.ts) — the store's entitlement is a cache of the last verified
 * read, and every access check re-verifies (throttled) before
 * answering, so a cancellation or lapse lands within one throttle
 * window and a webhook/sweep sync lands it sooner. A Stripe read
 * failure changes NOTHING (returns the stored state): a transient error
 * must neither grant nor revoke. `force` bypasses the throttle (the
 * checkout return path). Returns the access state after syncing.
 */
const DOODLE_SYNC_MIN_INTERVAL_MS = 60 * 1000;
const doodleSyncNextAllowedAtByUser = new Map<string, number>();

async function syncDoodleAccess(
  user: User,
  via: "access" | "webhook" | "sweep" | "return",
  force = false,
): Promise<boolean> {
  const stored = await store.hasEntitlement(user, DOODLE_SUBSCRIPTION.id);
  if (!stripe) return stored;
  const now = Date.now();
  if (!force && now < (doodleSyncNextAllowedAtByUser.get(user.id) ?? 0)) return stored;
  doodleSyncNextAllowedAtByUser.set(user.id, now + DOODLE_SYNC_MIN_INTERVAL_MS);
  try {
    const subs = await fetchUserSubscriptions(user);
    const active = await applyDoodleSubscriptionState({ store }, user, subs);
    if (active !== stored) {
      console.log(
        `[abisolawrites] doodle access ${active ? "GRANTED" : "REVOKED"} via ${via}: ${user.email}`,
      );
    }
    return active;
  } catch (err) {
    // Failed read: clear the throttle so the next check retries, keep
    // the stored state — never invent or destroy access on an error.
    doodleSyncNextAllowedAtByUser.delete(user.id);
    console.error(`[abisolawrites] doodle access sync (${via}) failed for ${user.email}`, err);
    return stored;
  }
}

/**
 * Resolve the account a Stripe subscription event belongs to: the
 * stamped metadata.userId first, then the subscription's customer
 * email. Null when neither resolves to an account — the event then
 * changes nothing here (the buyer's own next access check still syncs).
 */
async function userForSubscriptionEvent(sub: Stripe.Subscription): Promise<User | null> {
  const stamped = sub.metadata?.userId;
  if (stamped) {
    const byId = await store.findUserById(stamped);
    if (byId) return byId;
  }
  if (!stripe) return null;
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  if (!customerId) return null;
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if (!customer.deleted && customer.email) {
      return store.findUserByEmail(normalizeEmail(customer.email));
    }
  } catch {
    /* fall through: unresolvable event */
  }
  return null;
}

/**
 * Self-healing reconciliation (Oct 27, 2026): a completed purchase must not
 * depend solely on the webhook arriving. When a signed-in user is missing
 * a book, look up their completed Stripe Checkout sessions — FIRST those
 * carrying their user id as client_reference_id, SECOND those Stripe
 * recorded under their account email — and grant any book they paid for
 * but don't own yet, through the same grant path as the webhook.
 *
 * Cost control: an in-memory per-user throttle plus an early exit when
 * the user already owns every book, so this is never a Stripe call on
 * every page load. The buyer's post-checkout return (?checkout=success)
 * hits /api/me, which reconciles before answering, so the unlock heals
 * on that first load. Failures are logged and swallowed —
 * reconciliation must never break the request that triggered it.
 *
 * Throttle shape (revised Nov 15, 2026): the Oct 27 diagnosis found the
 * pre-set throttle timestamp suppressing the post-purchase refresh for
 * 5 minutes after a pre-purchase /api/me — and the fix then only
 * cleared the timestamp when the scan THREW. A successful scan that
 * simply found nothing (buyer browsed signed-in, then bought a minute
 * later) still burned the full window, and the returning buyer's first
 * loads all skipped the heal. Now: a scan that grants nothing while
 * the user still misses books earns only a short retry cooldown
 * (RECONCILE_EMPTY_RETRY_MS); the full interval applies after a scan
 * that granted something, and a thrown scan clears the throttle
 * entirely. The interval sweep (below) is the backstop that does not
 * depend on the buyer returning at all.
 */
const RECONCILE_MIN_INTERVAL_MS = 5 * 60 * 1000;
const RECONCILE_EMPTY_RETRY_MS = 60 * 1000;
const reconcileNextAllowedAtByUser = new Map<string, number>();

async function reconcileEntitlements(user: User): Promise<void> {
  if (!stripe) return;
  const stripeClient = stripe;
  const now = Date.now();
  if (now < (reconcileNextAllowedAtByUser.get(user.id) ?? 0)) return;
  // Set before awaiting: no stampede. Tentatively the full interval;
  // an empty-handed scan shortens it below.
  reconcileNextAllowedAtByUser.set(user.id, now + RECONCILE_MIN_INTERVAL_MS);
  try {
    const owned = new Set((await store.listEntitlements(user)).map((e) => e.bookId));
    const missing = [...BOOK_ITEM_IDS].filter((id) => !owned.has(id));
    if (missing.length === 0) return;

    // ONE list call, matched client-side. Diagnosis (Oct 27, 2026, after a
    // real buyer's heal failed twice): the original code made a SECOND
    // list call filtered by customer_details.email BEFORE granting
    // anything, so any error from that call aborted the whole reconcile —
    // including client_reference_id matches already in hand. Server-side
    // email filtering is also not relied on anymore: matching is done
    // here (sessionMatchesUser: client_reference_id, then
    // metadata.userId, then normalized email against the session's own
    // recorded emails). The scan window is the newest page of completes;
    // anything deeper is the sweep's job (it paginates to 500 and runs
    // every few minutes, buyer or no buyer).
    const recent = await collectSessions<Stripe.Checkout.Session>(
      async (startingAfter) => {
        const page = await stripeClient.checkout.sessions.list({
          status: "complete",
          limit: 100,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        });
        return { data: page.data, has_more: page.has_more };
      },
      100,
    );
    const matches = recent.filter((s) =>
      sessionMatchesUser(s as unknown as CheckoutSessionLike, user.id, user.email),
    );
    // Strongest identity first (client_reference_id / metadata.userId),
    // then email-only matches.
    const strong = (s: Stripe.Checkout.Session): number =>
      s.client_reference_id === user.id || s.metadata?.userId === user.id ? 1 : 0;
    matches.sort((a, b) => strong(b) - strong(a));
    let granted = 0;
    for (const s of matches) {
      const itemId = s.metadata?.itemId ?? "";
      if (!BOOK_ITEM_IDS.has(itemId) || owned.has(itemId)) continue;
      try {
        if (await grantFromCheckoutSession(s, "reconciled")) {
          owned.add(itemId);
          granted++;
        }
      } catch (err) {
        console.error(`[abisolawrites] reconcile grant failed for session ${s.id}`, err);
      }
    }
    if (granted === 0) {
      // Empty scan: do NOT burn the full window (the Oct 27 failure
      // mode). The buyer may have completed checkout seconds after a
      // pre-purchase page load; let the next load retry within a
      // minute instead of five.
      reconcileNextAllowedAtByUser.set(user.id, Date.now() + RECONCILE_EMPTY_RETRY_MS);
    }
  } catch (err) {
    // A failed scan must not burn the throttle window: clear the entry
    // so the buyer's very next request retries instead of waiting.
    reconcileNextAllowedAtByUser.delete(user.id);
    console.error("[abisolawrites] entitlement reconciliation failed", err);
  }
}

/**
 * GLOBAL entitlement sweep (Oct 27, 2026): the per-user reconcile above
 * still depends on the buyer showing up signed in as the exact account
 * the purchase was keyed to, inside a throttle window, with her session
 * in the newest 100 completes on a Stripe account shared by four stores.
 * A real buyer (Layla herself) completed TWO Trust purchases — one paid,
 * one $0 via promo code — and stayed locked through all of it. The sweep
 * removes the trigger and the framing entirely: it scans completed
 * Checkout sessions newest-first (paginated, up to SWEEP_MAX_SESSIONS)
 * and grants every book session through the SAME grant path as the
 * webhook, keyed by the identifiers stored on the session itself
 * (client_reference_id / customer email). The store dedupes on
 * stripe_session_id and on book+user/email, so re-running is harmless
 * and open/unpaid sessions are never touched (status filter is
 * "complete" only). Runs shortly after boot, EVERY
 * SWEEP_INTERVAL_MS thereafter, and on demand via the
 * ADMIN_TOKEN-guarded endpoint. Never throws to its caller.
 *
 * Why the interval matters (Nov 15, 2026 incident): the sweep used to
 * run ONLY at boot and on admin demand. A purchase completed after the
 * day's last deploy therefore had no sweep behind it — if the webhook
 * didn't land it and the buyer's own page loads didn't reconcile it
 * (throttle window, newest-100 window), it sat ungranted indefinitely
 * while every individual piece looked "built". The sweep is the one
 * path that needs nothing from the buyer and nothing from webhook
 * delivery, so it now runs on a timer: any completed purchase of any
 * book registers within one interval, whoever the buyer is and
 * whichever account they later view with (the grant keys off the
 * session's own stored identifiers).
 */
const SWEEP_MAX_SESSIONS = 500;
const SWEEP_PAGE_SIZE = 100;
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

interface SweepSummary {
  scanned: number;
  bookSessions: number;
  grants: string[];
  doodleSyncs: number;
}

let sweepInFlight = false;

async function sweepCompletedSessions(trigger: string): Promise<SweepSummary> {
  const summary: SweepSummary = { scanned: 0, bookSessions: 0, grants: [], doodleSyncs: 0 };
  if (!stripe) {
    console.log(`[abisolawrites] entitlement sweep (${trigger}): skipped — Stripe not configured`);
    return summary;
  }
  if (sweepInFlight) {
    console.log(`[abisolawrites] entitlement sweep (${trigger}): skipped — a sweep is already running`);
    return summary;
  }
  sweepInFlight = true;
  try {
    const stripeClient = stripe;
    const sessions = await collectSessions<Stripe.Checkout.Session>(
      async (startingAfter) => {
        const page = await stripeClient.checkout.sessions.list({
          status: "complete",
          limit: SWEEP_PAGE_SIZE,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        });
        return { data: page.data, has_more: page.has_more };
      },
      SWEEP_MAX_SESSIONS,
    );
    summary.scanned = sessions.length;
    for (const s of sessions) {
      const itemId = s.metadata?.itemId ?? "";
      if (!BOOK_ITEM_IDS.has(itemId)) continue;
      summary.bookSessions++;
      try {
        if (await grantFromCheckoutSession(s, "sweep")) {
          const target = s.client_reference_id || s.metadata?.userId || normalizeEmail(
            s.customer_details?.email ?? s.customer_email ?? s.metadata?.email ?? "",
          ) || "?";
          summary.grants.push(`${itemId} -> ${target}`);
        }
      } catch (err) {
        console.error(`[abisolawrites] sweep grant failed for session ${s.id}`, err);
      }
    }
    // Doodle Club pass over the same scan: completed SUBSCRIPTION
    // checkouts carrying the doodle itemId re-sync their buyer's access
    // from Stripe's subscription records — the backstop that revokes a
    // lapsed membership (and restores a renewed one) even if the
    // subscriber never visits and no subscription webhook landed.
    const doodleSyncedUsers = new Set<string>();
    for (const s of sessions) {
      if (s.mode !== "subscription" || s.metadata?.itemId !== DOODLE_SUBSCRIPTION.id) continue;
      const userId = s.client_reference_id || s.metadata?.userId || "";
      const buyer = userId
        ? await store.findUserById(userId)
        : await store.findUserByEmail(sessionEmailOf(s as unknown as CheckoutSessionLike));
      if (!buyer || doodleSyncedUsers.has(buyer.id)) continue;
      doodleSyncedUsers.add(buyer.id);
      await syncDoodleAccess(buyer, "sweep", true);
      summary.doodleSyncs++;
    }
    console.log(
      `[abisolawrites] entitlement sweep (${trigger}): scanned ${summary.scanned} complete sessions, ` +
      `${summary.bookSessions} book sessions, ${summary.grants.length} new grants, ` +
      `${summary.doodleSyncs} doodle syncs` +
      (summary.grants.length ? `: ${summary.grants.join("; ")}` : ""),
    );
  } catch (err) {
    console.error(`[abisolawrites] entitlement sweep (${trigger}) failed`, err);
  } finally {
    sweepInFlight = false;
  }
  return summary;
}

async function main() {
  await store.init();
  if (store.kind === "file") {
    console.warn(
      "[abisolawrites] WARNING: DATABASE_URL is not set — accounts/entitlements use the local file store. " +
      "On Railway this is ephemeral; add Postgres (DATABASE_URL) for durable lifetime entitlements.",
    );
  }
  const template = await readFile(path.join(CLIENT_DIR, "index.html"), "utf8");

  const app = express();
  app.disable("x-powered-by");

  app.get("/healthz", (_req, res) => res.json({ ok: true, store: store.kind, build: BUILD_TAG }));

  // Stripe webhook: signature covers the raw request bytes, so this route
  // MUST use express.raw() and be registered before express.json(). Without
  // a webhook secret configured there is nothing trustworthy to verify
  // against, so the endpoint refuses rather than pretending.
  app.post("/webhooks/stripe", express.raw({ type: "application/json" }), async (req, res) => {
    if (!stripe || STRIPE_WEBHOOK_SECRETS.length === 0) {
      res.status(503).json({ error: "Stripe webhook is not configured yet." });
      return;
    }
    const signature = req.headers["stripe-signature"] as string | undefined;
    if (!signature) {
      res.status(400).json({ error: "Missing stripe-signature header." });
      return;
    }
    try {
      // More than one endpoint can point at this URL (a second was
      // added Nov 15, 2026), each signing with its own secret — accept
      // the payload if ANY configured secret verifies it. A copy
      // signed with an unconfigured secret 400s below, which is safe:
      // Stripe delivers each endpoint's copy independently and grants
      // are idempotent, so a rejected duplicate can never shadow the
      // copy that verifies.
      const stripeClient = stripe;
      const event = constructEventWithSecrets(
        (secret) => stripeClient.webhooks.constructEvent(req.body as Buffer, signature, secret),
        STRIPE_WEBHOOK_SECRETS,
      );
      if (event.type === "checkout.session.completed") {
        const session = event.data.object as Stripe.Checkout.Session;
        // Book grants: subscription-mode sessions verify as nothing
        // under the book anchor and grant nothing (unchanged).
        await grantFromCheckoutSession(session, "webhook");
        // Doodle Club: a completed SUBSCRIPTION checkout syncs that
        // buyer's doodle access from Stripe's own subscription records.
        if (session.mode === "subscription" && session.metadata?.itemId === DOODLE_SUBSCRIPTION.id) {
          const userId = session.client_reference_id || session.metadata?.userId || "";
          const buyer = userId
            ? await store.findUserById(userId)
            : await store.findUserByEmail(sessionEmailOf(session as unknown as CheckoutSessionLike));
          if (buyer) await syncDoodleAccess(buyer, "webhook", true);
        }
      } else if (
        event.type === "customer.subscription.created" ||
        event.type === "customer.subscription.updated" ||
        event.type === "customer.subscription.deleted"
      ) {
        // Doodle Club lifecycle: a subscribe, renewal, cancel, or lapse
        // re-syncs the owner's access through the same verified seam.
        // Foreign products' subscription events resolve to an account
        // too, but their subscriptions fail the doodle anchor inside
        // the sync, so they can only ever REMOVE doodle access the
        // anchor no longer supports — never grant it.
        const buyer = await userForSubscriptionEvent(event.data.object as Stripe.Subscription);
        if (buyer) await syncDoodleAccess(buyer, "webhook", true);
      }
      res.json({ received: true });
    } catch (err) {
      if (err instanceof Error && err.message.includes("signature")) {
        res.status(400).json({ error: "Webhook signature verification failed." });
      } else {
        console.error("[abisolawrites] webhook handling failed", err);
        res.status(500).json({ error: "Webhook handling failed." });
      }
    }
  });

  app.use(express.json({ limit: "256kb" }));

  // Public capability flags — the client uses these to choose between real
  // checkout/buttons and the honest paused states.
  app.get("/api/config", (_req, res) => {
    res.json({
      checkoutEnabled: stripe !== null,
      // Email sign-in is live (accounts + entitlements, Oct 27, 2026).
      // Google sign-in stays a seam until an OAuth client exists.
      signInEnabled: true,
      authEnabled: true,
      bookCheckoutEnabled: BOOK_CHECKOUT_ENABLED,
      // Doodle Club subscribe path: live only when the owner's flag is
      // on AND Stripe is configured — otherwise the subscribe button
      // lands on the honest "checkout is being reconnected" notice.
      doodleCheckoutEnabled: DOODLE_CHECKOUT_ENABLED && stripe !== null,
    });
  });

  // ------------------------------------------------------------- accounts
  const credentials = z.object({
    email: z.string().min(3).max(254),
    password: z.string().min(8).max(128),
  });

  app.post("/api/auth/signup", async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success || !isValidEmail(normalizeEmail(parsed.success ? parsed.data.email : ""))) {
      res.status(400).json({ error: "Enter a valid email and a password of at least 8 characters." });
      return;
    }
    const email = normalizeEmail(parsed.data.email);
    if (await store.findUserByEmail(email)) {
      res.status(409).json({ error: "An account with that email already exists — sign in instead." });
      return;
    }
    const user = await store.createUser(email, await hashPassword(parsed.data.password));
    await startSession(res, user.id);
    res.json({ user: { email: user.email }, entitlements: [] });
  });

  app.post("/api/auth/signin", async (req, res) => {
    const parsed = credentials
      .extend({ password: z.string().min(1).max(128) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Enter your email and password." });
      return;
    }
    const email = normalizeEmail(parsed.data.email);
    const user = await store.findUserByEmail(email);
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      res.status(401).json({ error: "Email or password is incorrect." });
      return;
    }
    await startSession(res, user.id);
    const entitlements = await store.listEntitlements(user);
    res.json({ user: { email: user.email }, entitlements: entitlements.map((e) => e.bookId) });
  });

  app.post("/api/auth/signout", async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) await store.deleteSession(sessionTokenHash(token));
    res.setHeader("Set-Cookie", clearSessionCookie());
    res.json({ ok: true });
  });

  app.get("/api/me", async (req, res) => {
    // Never cacheable: this answer IS the caller's identity and flips
    // at sign-in/sign-out.
    res.setHeader("Cache-Control", "no-store");
    const user = await currentUser(req);
    if (!user) {
      res.json({ user: null, entitlements: [] });
      return;
    }
    // Heal first (throttled): if Stripe says this user completed a book
    // checkout the webhook never delivered, grant it before answering.
    await reconcileEntitlements(user);
    const entitlements = await store.listEntitlements(user);
    res.json({ user: { email: user.email }, entitlements: entitlements.map((e) => e.bookId) });
  });

  // Instant open on the checkout return (Nov 15, 2026): Stripe sends the
  // buyer back to the reader with ?checkout=success&session_id=cs_… and
  // the reader posts that id here. The server reads the session back
  // from Stripe itself and grants through the same anchor + identity
  // matcher as the webhook/reconcile/sweep (see confirmCheckoutReturn in
  // billing.ts) — the buyer sees the book as owned on the FIRST view, no
  // manual refresh. The client-supplied id alone decides nothing: an
  // unpaid, forged, foreign, or someone-else's session grants nothing.
  // The response carries the same payload as /api/me so the client can
  // publish the fresh identity snapshot in one step.
  app.post("/api/checkout/confirm", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "sign_in_required" });
      return;
    }
    const sessionId = (req.body as { sessionId?: unknown } | undefined)?.sessionId;
    if (typeof sessionId !== "string" || sessionId.length === 0) {
      res.status(400).json({ error: "session_id_required" });
      return;
    }
    const outcome = await confirmCheckoutReturn(
      { fetchLineItems, store, retrieveSession },
      sessionId,
      user,
    );
    const entitlements = await store.listEntitlements(user);
    res.json({
      owned: outcome.status === "owned",
      bookId: outcome.bookId,
      user: { email: user.email },
      entitlements: entitlements.map((e) => e.bookId),
    });
  });

  // ------------------------------------------------ Zuri Kids Doodle Club
  // The doodle area's API (Dec 31, 2026). Access is membership in the
  // Doodle Club subscription, verified against Stripe's own records by
  // the anchor in billing.ts — every route below re-syncs (throttled)
  // before answering, so what Stripe says NOW is what the caller gets.
  const doodleCheckoutEnabledNow = (): boolean => DOODLE_CHECKOUT_ENABLED && stripe !== null;

  app.get("/api/doodle/access", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "sign_in_required", subscribed: false });
      return;
    }
    const subscribed = await syncDoodleAccess(user, "access");
    res.json({
      subscribed,
      checkoutEnabled: doodleCheckoutEnabledNow(),
      priceCents: DOODLE_SUBSCRIPTION.amountCents,
      // The outline pages a subscriber can color — names + titles only;
      // the images themselves come from the gated route below.
      pages: Object.entries(DOODLE_PAGES).map(([name, p]) => ({ name, title: p.title })),
    });
  });

  // Start the $3.88/month subscription checkout. Signed-in only: the
  // session is stamped with the account (client_reference_id +
  // metadata on BOTH the session and the subscription it creates), so
  // the webhook/access sync can tie the subscription back to this
  // account. Inline price_data like the books — no pre-created Stripe
  // Price — so the durable identity is the anchor in billing.ts
  // (metadata itemId + 388¢ + monthly + product name). A balance is due
  // at subscribe time, so Stripe collects a card; no trial was asked
  // for, so none is set.
  app.post("/api/doodle/checkout", async (req, res) => {
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "sign_in_required" });
      return;
    }
    if (!DOODLE_CHECKOUT_ENABLED) {
      res.status(403).json({ error: "doodle_checkout_disabled" });
      return;
    }
    if (!stripe) {
      // Honest seam: no keys yet -> no fake checkout, no fake success.
      res.status(503).json({ error: "checkout_unavailable" });
      return;
    }
    // Already a member? Don't sell a second subscription — send them
    // back to the (already open) doodle pad instead.
    if (await syncDoodleAccess(user, "access")) {
      res.json({ alreadySubscribed: true, url: `${SITE_URL}${DOODLE_SUBSCRIPTION.returnPath}` });
      return;
    }
    try {
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: DOODLE_SUBSCRIPTION.amountCents,
              recurring: { interval: DOODLE_SUBSCRIPTION.interval },
              product_data: { name: DOODLE_SUBSCRIPTION.name, description: DOODLE_SUBSCRIPTION.description },
            },
          },
        ],
        client_reference_id: user.id,
        customer_email: user.email,
        metadata: { itemId: DOODLE_SUBSCRIPTION.id, userId: user.id, email: user.email },
        subscription_data: {
          metadata: { itemId: DOODLE_SUBSCRIPTION.id, userId: user.id, email: user.email },
        },
        success_url: `${SITE_URL}${DOODLE_SUBSCRIPTION.returnPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${SITE_URL}${DOODLE_SUBSCRIPTION.returnPath}?checkout=cancelled`,
      });
      res.json({ url: session.url });
    } catch {
      res.status(502).json({ error: "Stripe could not start checkout. Please try again shortly." });
    }
  });

  // Instant access on the doodle checkout return: the subscriber lands
  // back on /doodle with ?checkout=success&session_id=cs_… and the page
  // posts the id here. confirmDoodleCheckoutReturn (billing.ts) reads
  // the session back from Stripe, requires subscription mode + doodle
  // metadata + identity match, then syncs access from the subscription
  // records themselves — the pad opens on the FIRST view.
  app.post("/api/doodle/confirm", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "sign_in_required" });
      return;
    }
    const sessionId = (req.body as { sessionId?: unknown } | undefined)?.sessionId;
    if (typeof sessionId !== "string" || sessionId.length === 0) {
      res.status(400).json({ error: "session_id_required" });
      return;
    }
    const outcome = await confirmDoodleCheckoutReturn(
      {
        store,
        retrieveSession,
        fetchSubscriptions: stripe ? (u) => fetchUserSubscriptions(u) : null,
      },
      sessionId,
      user,
    );
    const subscribed =
      outcome.status === "subscribed" ? true : await syncDoodleAccess(user, "return");
    res.json({ subscribed, user: { email: user.email } });
  });

  // Outline coloring pages — subscribers only. Same protection shape as
  // the PDF download route: signed-in + verified membership (one sync
  // attempt before refusing), bytes streamed from DOWNLOADS_DIR/doodle,
  // which is never statically served.
  app.get("/api/doodle/pages/:name", async (req, res) => {
    const entry = DOODLE_PAGES[req.params.name];
    if (!entry) {
      res.status(404).json({ error: "Unknown coloring page." });
      return;
    }
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sign in to open the Doodle Club." });
      return;
    }
    if (!(await syncDoodleAccess(user, "access"))) {
      res.status(403).json({ error: "Coloring pages come with a Doodle Club membership." });
      return;
    }
    const filePath = path.join(DOWNLOADS_DIR, "doodle", entry.file);
    let size: number;
    try {
      size = (await stat(filePath)).size;
    } catch {
      console.error(`[abisolawrites] doodle page file missing: ${filePath}`);
      res.status(500).json({ error: "That coloring page is not available right now." });
      return;
    }
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Content-Length", String(size));
    res.setHeader("Cache-Control", "private, max-age=3600");
    createReadStream(filePath).pipe(res);
  });

  // ------------------------------------------------------- chapter delivery
  // Free chapters: served publicly (real text, server-side only).
  // Paid chapters: served ONLY to a signed-in account with a lifetime
  // entitlement for that book. Chapter text is never in the client bundle.
  app.get("/api/books/:bookId/chapters/:index", async (req, res) => {
    const book = CONTENT[req.params.bookId];
    const index = Number(req.params.index);
    if (!book || !Number.isInteger(index) || index < 0 || index >= book.chapters.length) {
      res.status(404).json({ error: "Unknown chapter." });
      return;
    }
    const chapter = book.chapters[index];
    const meta = { label: chapter.label, title: chapter.title ?? null, free: chapter.free };
    if (!chapter.free) {
      const user = await currentUser(req);
      if (!user) {
        res.status(403).json({ error: "locked", ...meta });
        return;
      }
      if (!(await store.hasEntitlement(user, req.params.bookId))) {
        // One heal attempt (throttled) before refusing: the buyer may have
        // completed checkout while the webhook didn't land.
        await reconcileEntitlements(user);
        if (!(await store.hasEntitlement(user, req.params.bookId))) {
          res.status(403).json({ error: "locked", ...meta });
          return;
        }
      }
    }
    if (chapter.text == null) {
      // Structure exists but the manuscript text is not loaded yet
      // (see scripts/build-content.mjs).
      res.json({ ...meta, available: false, text: null });
      return;
    }
    res.json({ ...meta, available: true, text: chapter.text });
  });

  // -------------------------------------------- worksheets download (owners)
  // The interactive Quietly Ready worksheets (Word) are a buyer extra:
  // same entitlement rule as the paid chapters — signed-in + owns the
  // book, with the same one-shot reconcile heal before refusing. The
  // .docx bytes are embedded in the bundle (worksheets-data.ts).
  app.get("/api/books/quietlyready/worksheets", async (req, res) => {
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sign in to download the worksheets." });
      return;
    }
    if (!(await store.hasEntitlement(user, "quietlyready"))) {
      await reconcileEntitlements(user);
      if (!(await store.hasEntitlement(user, "quietlyready"))) {
        res.status(403).json({ error: "The worksheets come with the full-book unlock of Quietly Ready." });
        return;
      }
    }
    const buf = Buffer.from(WORKSHEETS_DOCX_BASE64, "base64");
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    res.setHeader("Content-Disposition", 'attachment; filename="Quietly-Ready-Worksheets.docx"');
    res.setHeader("Content-Length", String(buf.length));
    res.send(buf);
  });

  // --------------------------------------- PDF download (owners only)
  // The Zuri Kids coloring books are paid PDF downloads (Dec 15, 2026).
  // Same entitlement rule as the worksheets route above — signed-in +
  // owns THAT book, with the same one-shot reconcile heal before
  // refusing. Entitlement for the other coloring book (or any reader
  // book) grants nothing here: hasEntitlement is checked against the
  // exact :bookId in the URL, and the PDF_ITEM_IDS in catalog.ts carry
  // no alias pairing. The PDF bytes are streamed from DOWNLOADS_DIR,
  // which is never statically served.
  app.get("/api/books/:bookId/download", async (req, res) => {
    const entry = PDF_ITEM_IDS.has(req.params.bookId) ? PDF_DOWNLOADS[req.params.bookId] : undefined;
    if (!entry) {
      res.status(404).json({ error: "Unknown download." });
      return;
    }
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sign in to download your book." });
      return;
    }
    if (!(await store.hasEntitlement(user, req.params.bookId))) {
      await reconcileEntitlements(user);
      if (!(await store.hasEntitlement(user, req.params.bookId))) {
        res.status(403).json({ error: "This download comes with buying this book." });
        return;
      }
    }
    const filePath = path.join(DOWNLOADS_DIR, entry.file);
    let size: number;
    try {
      size = (await stat(filePath)).size;
    } catch {
      console.error(`[abisolawrites] PDF download file missing: ${filePath}`);
      res.status(500).json({ error: "The download file is not available right now." });
      return;
    }
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${entry.filename}"`);
    res.setHeader("Content-Length", String(size));
    res.setHeader("Cache-Control", "no-store");
    createReadStream(filePath).pipe(res);
  });

  // ------------------------------------- worksheet progress (owners only)
  // The in-reader worksheets track per reader: which boxes are checked and
  // what they typed. Same entitlement rule as the paid chapters — signed-in
  // + owns the book, with the same one-shot reconcile heal before refusing.
  // The state body is client-shaped and stored opaquely:
  // { checks: { [itemKey]: true }, values: { [fieldKey]: string } }.
  const WORKSHEET_STATE_MAX_BYTES = 64 * 1024;
  const isPlainObject = (v: unknown): v is Record<string, unknown> =>
    v != null && typeof v === "object" && !Array.isArray(v);

  async function requireBookOwner(req: Request, res: express.Response): Promise<User | null> {
    const user = await currentUser(req);
    if (!user) {
      res.status(401).json({ error: "Sign in to track your worksheets." });
      return null;
    }
    if (!(await store.hasEntitlement(user, req.params.bookId))) {
      await reconcileEntitlements(user);
      if (!(await store.hasEntitlement(user, req.params.bookId))) {
        res.status(403).json({ error: "Worksheet tracking comes with the full-book unlock." });
        return null;
      }
    }
    return user;
  }

  app.get("/api/books/:bookId/worksheet-state", async (req, res) => {
    const user = await requireBookOwner(req, res);
    if (!user) return;
    const data = await store.getWorksheetState(user.id, req.params.bookId);
    res.json(data ?? {});
  });

  app.put("/api/books/:bookId/worksheet-state", async (req, res) => {
    const user = await requireBookOwner(req, res);
    if (!user) return;
    const body: unknown = req.body;
    const state = isPlainObject(body) ? body.state : undefined;
    if (!isPlainObject(state)) {
      res.status(400).json({ error: "Expected a JSON body of the form { state: { ... } }." });
      return;
    }
    if (
      (state.checks !== undefined && !isPlainObject(state.checks)) ||
      (state.values !== undefined && !isPlainObject(state.values))
    ) {
      res.status(400).json({ error: "state.checks and state.values must be objects when present." });
      return;
    }
    if (JSON.stringify(state).length > WORKSHEET_STATE_MAX_BYTES) {
      res.status(413).json({ error: "Worksheet state is too large." });
      return;
    }
    await store.putWorksheetState(user.id, req.params.bookId, state);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------ admin seam
  // Manual grants/revokes (e.g. honoring a past buyer) — Bearer ADMIN_TOKEN.
  // Disabled entirely when ADMIN_TOKEN is not set.
  const adminBody = z.object({ email: z.string().min(3).max(254), bookId: z.string().min(1).max(64) });
  const adminGuard = (req: Request): boolean =>
    ADMIN_TOKEN !== "" && req.headers.authorization === `Bearer ${ADMIN_TOKEN}`;

  app.post("/api/admin/grant", async (req, res) => {
    if (!adminGuard(req)) {
      res.status(404).json({ error: "Not found." });
      return;
    }
    const parsed = adminBody.safeParse(req.body);
    if (!parsed.success || !BOOK_ITEM_IDS.has(parsed.data.bookId)) {
      res.status(400).json({ error: "Enter a buyer email and a book id (doors1, trust, quietlyready, fbguide, nodebook, nodebook2, zuricoloring1, zuricoloring2, kitchencabinet)." });
      return;
    }
    const email = normalizeEmail(parsed.data.email);
    const user = await store.findUserByEmail(email);
    await store.grantEntitlement({
      userId: user?.id ?? null,
      email,
      bookId: parsed.data.bookId,
      source: "manual",
    });
    res.json({ ok: true, bookId: parsed.data.bookId, email, accountExisted: user !== null });
  });

  // Global entitlement sweep on demand — same ADMIN_TOKEN guard as the
  // other admin routes (404 when the token is unset or wrong). Also
  // reachable as POST /admin/sweep (alias registered below).
  const sweepHandler = async (_req: Request, res: express.Response) => {
    if (!adminGuard(_req)) {
      res.status(404).json({ error: "Not found." });
      return;
    }
    const summary = await sweepCompletedSessions("admin");
    res.json({ ok: true, ...summary, grantCount: summary.grants.length });
  };
  app.post("/api/admin/sweep", sweepHandler);
  app.post("/admin/sweep", sweepHandler);

  app.post("/api/admin/revoke", async (req, res) => {
    if (!adminGuard(req)) {
      res.status(404).json({ error: "Not found." });
      return;
    }
    const parsed = adminBody.safeParse(req.body);
    if (!parsed.success || !BOOK_ITEM_IDS.has(parsed.data.bookId)) {
      res.status(400).json({ error: "Enter a buyer email and a book id (doors1, trust, quietlyready, fbguide, nodebook, nodebook2, zuricoloring1, zuricoloring2, kitchencabinet)." });
      return;
    }
    const email = normalizeEmail(parsed.data.email);
    const user = await store.findUserByEmail(email);
    if (!user) {
      res.status(404).json({ error: "No account with that email." });
      return;
    }
    await store.revokeEntitlement(user, parsed.data.bookId);
    res.json({ ok: true, bookId: parsed.data.bookId, email });
  });

  // -------------------------------------------------------------- checkout
  const checkoutBody = z.object({
    itemId: z.string().min(1).max(64),
    // Booking details are carried into Stripe metadata only; they never
    // influence the amount (which comes from the server catalog).
    note: z.string().max(500).optional(),
  });

  app.post("/api/checkout", async (req, res) => {
    const parsed = checkoutBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid checkout request." });
      return;
    }
    const item = CATALOG[parsed.data.itemId];
    if (!item) {
      res.status(404).json({ error: "Unknown item." });
      return;
    }
    if (BOOKING_ITEM_IDS.has(item.id)) {
      // Audit fix (Oct 27, 2026): booking payment delivered nothing — no
      // record, no confirmation, no session link. Refused server-side
      // until the booking-delivery build exists.
      res.status(403).json({ error: "booking_checkout_disabled" });
      return;
    }
    const isBook = BOOK_ITEM_IDS.has(item.id);
    if (isBook && !BOOK_CHECKOUT_ENABLED) {
      // Defense in depth (Oct 27, 2026): the buy buttons are hidden in the
      // client (driven by /api/config), and the endpoint independently
      // refuses book sessions until the test purchase passes and
      // BOOK_CHECKOUT_ENABLED is flipped in catalog.ts.
      res.status(403).json({ error: "book_checkout_disabled" });
      return;
    }
    if (!stripe) {
      // Honest seam: no keys yet -> no fake checkout, no fake success.
      res.status(503).json({ error: "checkout_unavailable" });
      return;
    }
    // Book purchases must be tied to an account BEFORE payment so the
    // webhook grant lands on the buyer: the session carries the user id as
    // client_reference_id plus metadata the webhook reads back.
    let buyer: User | null = null;
    if (isBook) {
      buyer = await currentUser(req);
      if (!buyer) {
        res.status(401).json({ error: "sign_in_required" });
        return;
      }
    }
    try {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        // Let buyers enter a Stripe promotion code at checkout (Oct 27, 2026:
        // enables a 100%-off code so the purchase chain can be test-run
        // without a card). A $0 session completes as
        // payment_status "no_payment_required" — the webhook grant does not
        // gate on payment_status, so the entitlement still lands.
        allow_promotion_codes: true,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: item.amountCents,
              product_data: { name: item.name, description: item.description },
            },
          },
        ],
        ...(buyer
          ? {
              client_reference_id: buyer.id,
              customer_email: buyer.email,
              metadata: { itemId: item.id, userId: buyer.id, email: buyer.email },
            }
          : {
              metadata: parsed.data.note ? { note: parsed.data.note.slice(0, 500) } : undefined,
            }),
        success_url: `${SITE_URL}${item.returnPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${SITE_URL}${item.returnPath}?checkout=cancelled`,
      });
      res.json({ url: session.url });
    } catch {
      res.status(502).json({ error: "Stripe could not start checkout. Please try again shortly." });
    }
  });

  // --- Sign-in -------------------------------------------------------------
  // Email sign-in lives at /signin (client page, /api/auth/* above).
  // /auth/google is kept as a route because older pages link to it: Google
  // sign-in itself is NOT connected (no Google Cloud OAuth client exists —
  // GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in Railway is the owner step),
  // so the route lands visitors on the working email sign-in instead of a
  // dead placeholder. It never fakes a Google login.
  app.get("/auth/google", (_req, res) => {
    res.redirect(302, "/signin");
  });

  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send(`# Meta AI training crawler — blocked by owner's decision (Oct 24, 2026).\n# Link previews (facebookexternalhit) intentionally left allowed.\nUser-agent: meta-externalagent\nDisallow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`);
  });

  app.get("/sitemap.xml", (_req, res) => {
    const urls = SITEMAP_PATHS.map((p) => `  <url><loc>${SITE_URL}${p}</loc></url>`).join("\n");
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });

  // Static bundle assets (bundle.js, theme.css, favicon.svg). index.html is
  // served by the shell handler below so each route gets its own meta.
  app.use(express.static(CLIENT_DIR, { index: false }));

  // SPA shell with per-route SEO meta.
  app.get("*", (req, res) => {
    const cleanPath = req.path.replace(/\/+$/, "") || "/";
    const meta = ROUTE_META[cleanPath] ?? DEFAULT_META;
    const html = template
      .replaceAll("__PAGE_TITLE__", escapeHtml(meta.title))
      .replaceAll("__PAGE_DESCRIPTION__", escapeHtml(meta.description))
      .replaceAll("__PAGE_URL__", escapeHtml(`${SITE_URL}${cleanPath === "/" ? "/" : cleanPath}`));
    res.type("html").send(html);
  });

  app.listen(PORT, () => {
    console.log(
      `[abisolawrites] listening on :${PORT} (store ${store.kind}, checkout ${stripe ? "enabled" : "in reconnect mode"}, ` +
      `book checkout ${BOOK_CHECKOUT_ENABLED ? "ENABLED" : "disabled"}, ` +
      `doodle checkout ${DOODLE_CHECKOUT_ENABLED && stripe ? "ENABLED" : "disabled"}, email sign-in enabled, google sign-in not connected)`,
    );
    // Boot sweep: heal every completed book purchase ~15s after boot,
    // whether or not its buyer ever triggers the per-user reconcile.
    // Fire-and-forget with full error capture — a sweep failure must
    // never affect serving (sweepCompletedSessions already swallows its
    // own errors; the .catch here is belt-and-braces).
    const timer = setTimeout(() => {
      sweepCompletedSessions("boot").catch((err) =>
        console.error("[abisolawrites] boot entitlement sweep failed", err),
      );
    }, 15_000);
    timer.unref?.();
    // Interval sweep: the boot sweep alone leaves every purchase made
    // between deploys riding on the webhook and the buyer's own page
    // loads (Nov 15, 2026: a completed purchase sat ungranted because
    // no sweep had run since that morning's deploy). Re-scan every
    // SWEEP_INTERVAL_MS so a completed purchase registers on its own,
    // promptly, with no buyer action and no webhook dependence.
    const sweepTimer = setInterval(() => {
      sweepCompletedSessions("interval").catch((err) =>
        console.error("[abisolawrites] interval entitlement sweep failed", err),
      );
    }, SWEEP_INTERVAL_MS);
    sweepTimer.unref?.();
  });
}

main().catch((err) => {
  console.error("[abisolawrites] failed to start", err);
  process.exit(1);
});
