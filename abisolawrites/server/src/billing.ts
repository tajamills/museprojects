// Billing anchor for Abisola Writes (billing redo, Nov 5, 2026 — owner
// order: "Redo billing for ALL").
//
// Layla's apps share ONE Stripe account. The rule for this module, in her
// framing: this product's billing sees ONLY its own Stripe product.
// Nothing from another product may create, alter, or revoke anything here.
//
// What "its own" means for this app: Abisola checkout creates one-time
// payment sessions with inline price_data taken from the server catalog
// (server/src/catalog.ts) — there are no pre-created Stripe Price objects
// for these books, so the durable identity of an Abisola purchase on a
// Checkout Session is the combination verified below:
//
//   1. session.mode === "payment"            (never a subscription/setup)
//   2. session.status === "complete"
//   3. session.payment_status is "paid" or "no_payment_required"
//      (the latter is the 100%-off promotion-code case, $0 due — the
//      owner deliberately keeps that path grant-eligible)
//   4. session.metadata.itemId names a book in the server catalog
//   5. the session's line items, read back from Stripe, are EXACTLY one
//      item of quantity 1 whose price is the catalog amount in USD and
//      whose product name is the catalog item's name
//
// Checks 1–4 are free (fields on the session object); check 5 is one
// Stripe read made only for sessions that pass 1–4. A session failing ANY
// check grants nothing — a CryptoAlerts subscription completion, a Kovala
// checkout, or any other product's event arriving at this app's webhook
// endpoint is invisible to the entitlement logic.
//
// Every grant path (Stripe webhook, per-user reconcile, global sweep)
// funnels through grantVerifiedCheckoutSession below, so the anchor is
// enforced identically everywhere and entitlements are always rebuildable
// from Stripe's own records, never from webhook delivery alone.
//
// Refund rule (UNCHANGED, pre-existing product behavior): refunds and
// chargebacks do NOT revoke access — no charge.refunded / dispute handler
// exists and none is added here. Lifetime access is removed only by the
// owner through POST /api/admin/revoke. Manual comp grants via
// POST /api/admin/grant (source "manual") are likewise untouched.
import { BOOK_ITEM_IDS, CATALOG, DOODLE_SUBSCRIPTION, type CatalogItem } from "./catalog.js";
import { normalizeEmail } from "./auth.js";
import type { Store, User } from "./store.js";

/** Build marker surfaced on /healthz so a deploy is provable from outside. */
export const BUILD_TAG = "2026-12-31-v37-doodle-club";

/** The subset of a Stripe Checkout Session this module reads. */
export interface CheckoutSessionLike {
  id: string;
  mode?: string | null;
  status?: string | null;
  payment_status?: string | null;
  client_reference_id?: string | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  metadata?: Record<string, string> | null;
}

/** The subset of a Stripe checkout LineItem this module reads. */
export interface LineItemLike {
  quantity?: number | null;
  description?: string | null;
  price?: {
    unit_amount?: number | null;
    currency?: string | null;
    product?: string | { name?: string | null } | null;
  } | null;
}

/** Reads a session's line items back from Stripe (expanded price.product). */
export type LineItemsFetcher = (sessionId: string) => Promise<LineItemLike[]>;

const PAID_STATUSES: ReadonlySet<string> = new Set(["paid", "no_payment_required"]);

/** The catalog entry a session claims to be for, or null. */
export function claimedBookItem(session: CheckoutSessionLike): CatalogItem | null {
  const itemId = session.metadata?.itemId ?? "";
  if (!BOOK_ITEM_IDS.has(itemId)) return null;
  return CATALOG[itemId] ?? null;
}

/**
 * Verify, against Stripe's own records, that a completed Checkout Session
 * is a genuine Abisola Writes book purchase. Returns the verified catalog
 * item, or null when the session is anything else — foreign product,
 * subscription, unpaid, or not matching the catalog anchor. Never throws:
 * a Stripe read failure verifies nothing (the reconcile/sweep paths will
 * retry later), it must never crash the caller.
 */
export async function verifyAbisolaBookSession(
  fetchLineItems: LineItemsFetcher | null,
  session: CheckoutSessionLike,
): Promise<CatalogItem | null> {
  const item = claimedBookItem(session);
  if (!item) return null;
  if (session.mode !== "payment") return null;
  if (session.status !== "complete") return null;
  if (!PAID_STATUSES.has(session.payment_status ?? "")) return null;
  if (!fetchLineItems) return null;
  let lineItems: LineItemLike[];
  try {
    lineItems = await fetchLineItems(session.id);
  } catch {
    return null;
  }
  if (lineItems.length !== 1) return null;
  const li = lineItems[0];
  if ((li.quantity ?? 0) !== 1) return null;
  const price = li.price;
  if (!price) return null;
  if (price.currency !== "usd") return null;
  if (price.unit_amount !== item.amountCents) return null;
  // The catalog name can surface in two places on a live line item: the
  // expanded price.product.name (authoritative — the Product Stripe
  // actually sold) and the line item's own description. Stripe's spec
  // default for the description is the product name, but this app's
  // checkout also sets a product description ("All 9 chapters, yours to
  // keep, forever."), and which string a live payload puts in
  // `description` was never provable from fixtures — the original code
  // read `description` FIRST, so if it ever carries the product
  // description instead of the name, every grant path fails at once
  // (Nov 15, 2026 incident review). Accept the catalog name from EITHER
  // source: a foreign product still matches neither at the catalog
  // amount carrying this app's metadata.itemId, so the anchor's
  // strength is unchanged.
  const nameCandidates: string[] = [];
  if (typeof price.product === "object" && price.product && price.product.name) {
    nameCandidates.push(price.product.name);
  }
  if (li.description) nameCandidates.push(li.description);
  if (!nameCandidates.includes(item.name)) return null;
  return item;
}

/**
 * Parse webhook signing secrets from env values. STRIPE_WEBHOOK_SECRET
 * may hold ONE secret or a comma-separated list: the shared Stripe
 * account can carry more than one endpoint pointing at this app (a
 * second endpoint was added Nov 15, 2026), and each endpoint signs its
 * deliveries with its OWN secret. Extra raw values (e.g. a dedicated
 * STRIPE_WEBHOOK_SECRETS) are merged in. Returns deduped, non-empty
 * secrets in order.
 */
export function parseWebhookSecrets(...raws: (string | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of raws) {
    for (const part of (raw ?? "").split(",")) {
      const s = part.trim();
      if (s && !out.includes(s)) out.push(s);
    }
  }
  return out;
}

/**
 * Try a Stripe webhook signature verification against each configured
 * secret until one accepts the payload. Stripe delivers each endpoint's
 * copy of an event independently, signed with that endpoint's secret,
 * so with two endpoints pointing here, half the deliveries carry the
 * "other" secret — a single-secret check 400s those copies (harmless:
 * the matching copy still arrives and grants are idempotent, so a 400
 * can never shadow a grant). Trying every configured secret makes both
 * copies verifiable. Throws the last verification error when none
 * accepts (or a clear error when no secret is configured).
 */
export function constructEventWithSecrets<T>(
  construct: (secret: string) => T,
  secrets: readonly string[],
): T {
  if (secrets.length === 0) {
    throw new Error("No webhook secret configured.");
  }
  let lastErr: unknown = new Error("Webhook signature verification failed.");
  for (const secret of secrets) {
    try {
      return construct(secret);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

/** The buyer's email as recorded on a session (normalized), or "". */
export function sessionEmailOf(session: CheckoutSessionLike): string {
  return normalizeEmail(
    session.customer_details?.email ?? session.customer_email ?? session.metadata?.email ?? "",
  );
}

/**
 * Does a completed session belong to this user? Identity anchors, in
 * the order /api/checkout stamps them: client_reference_id, then
 * metadata.userId, then the email Stripe recorded (normalized on both
 * sides — a buyer who typed "Tmara@Gmail.com" at signup still matches
 * the session's copy). Used by the per-user reconcile; the sweep and
 * webhook instead key the grant by the session's own identifiers.
 */
export function sessionMatchesUser(
  session: CheckoutSessionLike,
  userId: string,
  email: string,
): boolean {
  if (session.client_reference_id && session.client_reference_id === userId) return true;
  if (session.metadata?.userId && session.metadata.userId === userId) return true;
  const e = sessionEmailOf(session);
  return e !== "" && e === normalizeEmail(email);
}

export interface SessionListPage<T> {
  data: T[];
  has_more: boolean;
}

/**
 * Walk a paginated Stripe list newest-first until `max` items are
 * collected or the list is exhausted. Shared by the reconcile (small
 * max: the newest page only) and the sweep (deep max: on an account
 * shared by four stores, a buyer's session can sit far below the
 * newest 100 completes, and only a paginated scan still finds it).
 */
export async function collectSessions<T extends { id: string }>(
  listPage: (startingAfter?: string) => Promise<SessionListPage<T>>,
  max: number,
): Promise<T[]> {
  const out: T[] = [];
  let startingAfter: string | undefined;
  while (out.length < max) {
    const page = await listPage(startingAfter);
    if (page.data.length === 0) break;
    for (const item of page.data) {
      if (out.length >= max) break;
      out.push(item);
    }
    if (!page.has_more) break;
    startingAfter = page.data[page.data.length - 1].id;
  }
  return out;
}

export interface GrantDeps {
  /** Null when Stripe is not configured — then nothing can be verified. */
  fetchLineItems: LineItemsFetcher | null;
  store: Store;
}

/**
 * THE grant seam: verify a completed session against the Abisola anchor,
 * then record the lifetime entitlement. Identity comes from
 * client_reference_id / metadata.userId (set by /api/checkout for signed-in
 * buyers) with the Stripe-collected email as fallback. Idempotency lives
 * in the store (dedupe on stripe_session_id and on book+user/email), so
 * webhook + reconcile + sweep can all call this for the same session.
 * Returns true only when a NEW entitlement was inserted.
 */
export async function grantVerifiedCheckoutSession(
  deps: GrantDeps,
  session: CheckoutSessionLike,
  via: "webhook" | "reconciled" | "sweep" | "return",
): Promise<boolean> {
  const item = await verifyAbisolaBookSession(deps.fetchLineItems, session);
  if (!item) return false;
  const userId = session.client_reference_id || session.metadata?.userId || null;
  const email = normalizeEmail(
    session.customer_details?.email ?? session.customer_email ?? session.metadata?.email ?? "",
  );
  const inserted = await deps.store.grantEntitlement({
    userId,
    email: email || null,
    bookId: item.id,
    source: "stripe",
    stripeSessionId: session.id,
  });
  if (inserted) {
    console.log(
      `[abisolawrites] entitlement granted via ${via}: ${item.id} -> ${userId ?? email ?? "?"} (session ${session.id})`,
    );
  }
  return inserted;
}

export interface CheckoutReturnDeps extends GrantDeps {
  /** Reads ONE session back from Stripe by id. Null when Stripe is off. */
  retrieveSession: ((sessionId: string) => Promise<CheckoutSessionLike | null>) | null;
}

export type CheckoutReturnOutcome =
  | { status: "owned"; bookId: string; granted: boolean }
  | { status: "rejected"; bookId: null; granted: false };

/** Stripe Checkout Session ids are `cs_…` tokens; anything else is not one. */
const SESSION_ID_SHAPE = /^cs_[A-Za-z0-9_-]{6,200}$/;

/**
 * INSTANT OPEN on the checkout return (Nov 15, 2026): the grant paths
 * above all land eventually (webhook, 5-minute sweep, per-user
 * reconcile), but the page the buyer lands on after Stripe still showed
 * the book as locked until a manual refresh — the reconcile that first
 * load triggered could scan before the session read as complete, and
 * nothing re-asked. This is the targeted fix: the success_url carries
 * the session id, the returning (signed-in) buyer presents it, and the
 * server reads THAT session back from Stripe directly — no list scan,
 * no throttle — and grants through the exact same anchor + identity
 * matcher as every other path.
 *
 * Security shape: the client supplies ONLY a session id. The grant is
 * decided entirely by Stripe's own record of that session: it must
 * belong to the signed-in user (sessionMatchesUser — client_reference_id
 * → metadata.userId → normalized email) AND verify as a genuine Abisola
 * book purchase (verifyAbisolaBookSession, inside the grant seam:
 * payment mode, complete, paid, catalog amount + product name read back
 * from Stripe). A forged id retrieves nothing; an unpaid or foreign
 * session verifies as nothing; another buyer's session matches nobody
 * here. All three grant nothing.
 */
export async function confirmCheckoutReturn(
  deps: CheckoutReturnDeps,
  sessionId: string,
  user: User,
): Promise<CheckoutReturnOutcome> {
  const rejected: CheckoutReturnOutcome = { status: "rejected", bookId: null, granted: false };
  if (!deps.retrieveSession) return rejected;
  if (!SESSION_ID_SHAPE.test(sessionId)) return rejected;
  let session: CheckoutSessionLike | null;
  try {
    session = await deps.retrieveSession(sessionId);
  } catch {
    return rejected;
  }
  if (!session || session.id !== sessionId) return rejected;
  if (!sessionMatchesUser(session, user.id, user.email)) return rejected;
  const item = claimedBookItem(session);
  if (!item) return rejected;
  const granted = await grantVerifiedCheckoutSession(deps, session, "return");
  if (!granted && !(await deps.store.hasEntitlement(user, item.id))) return rejected;
  return { status: "owned", bookId: item.id, granted };
}

// ---------------------------------------------------------------------------
// Zuri Kids Doodle Club subscription anchor (added Dec 31, 2026).
//
// The doodle area is the site's only SUBSCRIPTION product, so it gets its
// own anchor, kept as separate from the book anchor above as the products
// are separate in Stripe. The shared-account rule is identical: this
// module sees ONLY this product. A subscription counts as Doodle Club
// membership ONLY when ALL of these hold, read from Stripe's own records:
//
//   1. subscription.status is "active" or "trialing"
//   2. subscription.metadata.itemId === "doodleclub" (stamped by
//      /api/doodle/checkout via subscription_data.metadata)
//   3. the subscription has EXACTLY ONE item, quantity 1
//   4. that item's price is 388 (USD cents) with a recurring interval of
//      exactly 1 month
//   5. the price's product — EXPANDED, so its name is readable — is named
//      "Zuri Kids Doodle Club" (catalog.ts). An unexpanded product id
//      verifies NOTHING here: the caller (server/src/index.ts) resolves
//      product names from Stripe before handing subscriptions over.
//
// A CryptoBagTracker subscription ($8.88/mo), a Kovala subscription, or
// any other product's subscription on the shared account fails at least
// the metadata, amount, and name checks at once — it is invisible to the
// doodle area. Access is a LIVE read of this anchor, never a stored
// flag: applyDoodleSubscriptionState below reconciles the store's
// "doodleclub" entitlement with whatever Stripe currently says, so a
// cancelled/lapsed subscription loses access on the next sync, and a
// resubscription restores it. Webhook, per-user access check, checkout
// return, and the interval sweep all funnel through it.

/** The subset of a Stripe Subscription Item this module reads. */
export interface SubscriptionItemLike {
  quantity?: number | null;
  price?: {
    unit_amount?: number | null;
    currency?: string | null;
    recurring?: { interval?: string | null; interval_count?: number | null } | null;
    /** Must be the EXPANDED product object — a bare id string verifies nothing. */
    product?: string | { name?: string | null } | null;
  } | null;
}

/** The subset of a Stripe Subscription this module reads. */
export interface SubscriptionLike {
  id: string;
  status?: string | null;
  customer?: string | null;
  metadata?: Record<string, string> | null;
  items?: { data?: SubscriptionItemLike[] | null } | null;
  current_period_end?: number | null;
}

const DOODLE_LIVE_STATUSES: ReadonlySet<string> = new Set(["active", "trialing"]);

/**
 * Verify, against Stripe's own records, that a subscription IS a Zuri
 * Kids Doodle Club membership (see the anchor above). Pure and total:
 * any deviation — foreign product, wrong amount, wrong interval, dead
 * status, missing metadata, unexpanded product — returns false.
 */
export function verifyDoodleSubscription(sub: SubscriptionLike): boolean {
  if (!DOODLE_LIVE_STATUSES.has(sub.status ?? "")) return false;
  if (sub.metadata?.itemId !== DOODLE_SUBSCRIPTION.id) return false;
  const items = sub.items?.data ?? [];
  if (items.length !== 1) return false;
  const item = items[0];
  if ((item.quantity ?? 0) !== 1) return false;
  const price = item.price;
  if (!price) return false;
  if (price.currency !== "usd") return false;
  if (price.unit_amount !== DOODLE_SUBSCRIPTION.amountCents) return false;
  if (!price.recurring) return false;
  if (price.recurring.interval !== DOODLE_SUBSCRIPTION.interval) return false;
  if ((price.recurring.interval_count ?? 1) !== 1) return false;
  if (typeof price.product !== "object" || !price.product) return false;
  if (price.product.name !== DOODLE_SUBSCRIPTION.name) return false;
  return true;
}

/**
 * Identity guard for a subscription claimed for a user: when the
 * subscription carries a stamped userId (our checkout always stamps
 * one), it must be THIS user. Subscriptions fetched through the user's
 * own Stripe customer records (by account email) carry the identity in
 * the fetch itself; this guard covers the case where a subscription
 * stamped for someone else surfaces anyway — it must never count.
 */
export function doodleSubscriptionMatchesUser(sub: SubscriptionLike, userId: string): boolean {
  const stamped = sub.metadata?.userId;
  return !stamped || stamped === userId;
}

export interface DoodleStateDeps {
  store: Store;
}

/**
 * THE doodle access seam: reconcile the store's doodle entitlement with
 * Stripe's current truth for this user. `subs` are the user's Stripe
 * subscriptions (already fetched + product-name-normalized by the
 * caller). If ANY verifies against the doodle anchor and matches the
 * user, the entitlement is granted (idempotently); if NONE does, the
 * entitlement is revoked — a cancelled or lapsed subscription loses
 * access here, on the next sync, with no other code path able to keep
 * it alive. Returns the resulting access state.
 */
export async function applyDoodleSubscriptionState(
  deps: DoodleStateDeps,
  user: User,
  subs: readonly SubscriptionLike[],
): Promise<boolean> {
  const active = subs.some(
    (s) => verifyDoodleSubscription(s) && doodleSubscriptionMatchesUser(s, user.id),
  );
  if (active) {
    await deps.store.grantEntitlement({
      userId: user.id,
      email: user.email,
      bookId: DOODLE_SUBSCRIPTION.id,
      source: "stripe-subscription",
    });
  } else if (await deps.store.hasEntitlement(user, DOODLE_SUBSCRIPTION.id)) {
    await deps.store.revokeEntitlement(user, DOODLE_SUBSCRIPTION.id);
  }
  return active;
}

export interface DoodleReturnDeps extends DoodleStateDeps {
  /** Reads ONE Checkout Session back from Stripe by id. Null when Stripe is off. */
  retrieveSession: ((sessionId: string) => Promise<CheckoutSessionLike | null>) | null;
  /** Fetches the user's Stripe subscriptions (names normalized). */
  fetchSubscriptions: ((user: User) => Promise<SubscriptionLike[]>) | null;
}

export type DoodleReturnOutcome =
  | { status: "subscribed"; granted: boolean }
  | { status: "rejected"; granted: false };

/**
 * INSTANT ACCESS on the doodle checkout return — the subscription twin
 * of confirmCheckoutReturn above. The subscriber returns to /doodle with
 * ?checkout=success&session_id=cs_…; the server reads THAT session back
 * from Stripe and requires: subscription mode, status complete, the
 * doodle itemId in metadata, and identity match with the signed-in user
 * (sessionMatchesUser). Only then does it sync the user's subscription
 * state from Stripe (applyDoodleSubscriptionState — the same seam the
 * webhook, access check, and sweep use) and answer "subscribed". A
 * forged id, an unpaid session, a BOOK session, or another buyer's
 * session changes nothing.
 */
export async function confirmDoodleCheckoutReturn(
  deps: DoodleReturnDeps,
  sessionId: string,
  user: User,
): Promise<DoodleReturnOutcome> {
  const rejected: DoodleReturnOutcome = { status: "rejected", granted: false };
  if (!deps.retrieveSession || !deps.fetchSubscriptions) return rejected;
  if (!SESSION_ID_SHAPE.test(sessionId)) return rejected;
  let session: CheckoutSessionLike | null;
  try {
    session = await deps.retrieveSession(sessionId);
  } catch {
    return rejected;
  }
  if (!session || session.id !== sessionId) return rejected;
  if (session.mode !== "subscription") return rejected;
  if (session.status !== "complete") return rejected;
  if (session.metadata?.itemId !== DOODLE_SUBSCRIPTION.id) return rejected;
  if (!sessionMatchesUser(session, user.id, user.email)) return rejected;
  let subs: SubscriptionLike[];
  try {
    subs = await deps.fetchSubscriptions(user);
  } catch {
    return rejected;
  }
  const wasEntitled = await deps.store.hasEntitlement(user, DOODLE_SUBSCRIPTION.id);
  const active = await applyDoodleSubscriptionState(deps, user, subs);
  if (!active) return rejected;
  return { status: "subscribed", granted: !wasEntitled };
}
