// Tiny API helpers for checkout, sign-in, and server-served chapters.
export interface SiteConfig {
  checkoutEnabled: boolean;
  signInEnabled: boolean;
  authEnabled: boolean;
  bookCheckoutEnabled: boolean;
  doodleCheckoutEnabled: boolean;
}

const FALLBACK_CONFIG: SiteConfig = {
  checkoutEnabled: false,
  signInEnabled: false,
  authEnabled: false,
  bookCheckoutEnabled: false,
  doodleCheckoutEnabled: false,
};

let configPromise: Promise<SiteConfig> | null = null;

export function getConfig(): Promise<SiteConfig> {
  if (!configPromise) {
    configPromise = fetch("/api/config")
      .then((r) => (r.ok ? (r.json() as Promise<SiteConfig>) : FALLBACK_CONFIG))
      .catch(() => FALLBACK_CONFIG);
  }
  return configPromise;
}

/**
 * Start checkout for a catalog item. On success the browser leaves for
 * Stripe. When checkout isn't connected yet (or Stripe refuses), returns
 * "unavailable" so the caller can route to the honest notice page — this
 * never pretends a purchase happened.
 */
export async function startCheckout(itemId: string, note?: string): Promise<"redirecting" | "unavailable"> {
  try {
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ itemId, note }),
    });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { url?: string };
    if (data.url) {
      window.location.assign(data.url);
      return "redirecting";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

// ------------------------------------------------------------- accounts
export interface MeInfo {
  user: { email: string } | null;
  /** Book ids this account owns (lifetime entitlements). */
  entitlements: string[];
}

export async function fetchMe(): Promise<MeInfo> {
  try {
    // Identity must never come from a cache: after sign-out/sign-in the
    // previous answer is actively wrong, not just stale.
    const res = await fetch("/api/me", { cache: "no-store" });
    if (!res.ok) return { user: null, entitlements: [] };
    return (await res.json()) as MeInfo;
  } catch {
    return { user: null, entitlements: [] };
  }
}

export interface CheckoutConfirmResult {
  /** The session's book is owned by this account after the confirm. */
  owned: boolean;
  bookId: string | null;
  /** Fresh identity snapshot (same payload as /api/me). */
  info: MeInfo;
}

/**
 * Instant open on the checkout return: hand the server the Stripe
 * session id from the success URL and let IT verify the session against
 * Stripe and grant the book. The id alone proves nothing client-side —
 * the server decides. Returns null when the call itself failed (caller
 * may retry); a refused session comes back as owned:false.
 */
export async function confirmCheckoutReturn(sessionId: string): Promise<CheckoutConfirmResult | null> {
  try {
    const res = await fetch("/api/checkout/confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ sessionId }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      owned?: boolean;
      bookId?: string | null;
      user?: { email: string } | null;
      entitlements?: string[];
    };
    return {
      owned: data.owned === true,
      bookId: data.bookId ?? null,
      info: { user: data.user ?? null, entitlements: data.entitlements ?? [] },
    };
  } catch {
    return null;
  }
}

async function authPost(path: string, email: string, password: string): Promise<MeInfo> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & Partial<MeInfo>;
  if (!res.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return { user: data.user ?? null, entitlements: data.entitlements ?? [] };
}

export function signIn(email: string, password: string): Promise<MeInfo> {
  return authPost("/api/auth/signin", email, password);
}

export function signUp(email: string, password: string): Promise<MeInfo> {
  return authPost("/api/auth/signup", email, password);
}

export async function signOut(): Promise<void> {
  try {
    await fetch("/api/auth/signout", { method: "POST" });
  } catch {
    /* cookie may already be gone — the reload below resets the UI anyway */
  }
}

// ------------------------------------------------------------- chapters
export interface ChapterResult {
  status: "ok" | "locked" | "unavailable" | "error";
  text: string | null;
}

/**
 * Chapter text comes from the server only — it is never in this bundle.
 * Free chapters return for everyone; paid chapters return only for a
 * signed-in owner ("locked" otherwise). "unavailable" = the chapter exists
 * in the catalog but its manuscript text isn't loaded yet.
 */
export async function fetchChapter(bookId: string, index: number): Promise<ChapterResult> {
  try {
    const res = await fetch(`/api/books/${bookId}/chapters/${index}`);
    if (res.status === 403) return { status: "locked", text: null };
    if (!res.ok) return { status: "error", text: null };
    const data = (await res.json()) as { available: boolean; text: string | null };
    if (!data.available) return { status: "unavailable", text: null };
    return { status: "ok", text: data.text };
  } catch {
    return { status: "error", text: null };
  }
}

// -------------------------------------------------- worksheet progress
/** A reader's in-book worksheet tracking: checked boxes + typed answers. */
export interface WorksheetState {
  checks: Record<string, true>;
  values: Record<string, string>;
}

export const EMPTY_WORKSHEET_STATE: WorksheetState = { checks: {}, values: {} };

function normalizeWorksheetState(raw: unknown): WorksheetState {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return { checks: {}, values: {} };
  const obj = raw as { checks?: unknown; values?: unknown };
  const checks: Record<string, true> = {};
  if (obj.checks != null && typeof obj.checks === "object" && !Array.isArray(obj.checks)) {
    for (const [k, v] of Object.entries(obj.checks as Record<string, unknown>)) {
      if (v) checks[k] = true;
    }
  }
  const values: Record<string, string> = {};
  if (obj.values != null && typeof obj.values === "object" && !Array.isArray(obj.values)) {
    for (const [k, v] of Object.entries(obj.values as Record<string, unknown>)) {
      if (typeof v === "string") values[k] = v;
    }
  }
  return { checks, values };
}

/** Owners only (the server 401/403s everyone else); null when the load failed. */
export async function fetchWorksheetState(bookId: string): Promise<WorksheetState | null> {
  try {
    const res = await fetch(`/api/books/${bookId}/worksheet-state`);
    if (!res.ok) return null;
    return normalizeWorksheetState(await res.json());
  } catch {
    return null;
  }
}

/** Returns true when the server stored the state. */
export async function saveWorksheetState(bookId: string, state: WorksheetState): Promise<boolean> {
  try {
    const res = await fetch(`/api/books/${bookId}/worksheet-state`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ------------------------------------------------- Zuri Kids Doodle Club
export interface DoodlePageInfo {
  name: string;
  title: string;
}

export interface DoodleAccess {
  /** True only when the server verified a live Doodle Club subscription. */
  subscribed: boolean;
  /** Whether the subscribe path is live (flag on + Stripe configured). */
  checkoutEnabled: boolean;
  priceCents: number;
  pages: DoodlePageInfo[];
}

/**
 * The doodle area's access state, straight from the server (which
 * re-verifies against Stripe before answering). Null when signed out
 * (401) or the call failed — the page treats both as "not a member"
 * but keeps the signed-out landing for the 401 case via useMe.
 */
export async function fetchDoodleAccess(): Promise<DoodleAccess | null> {
  try {
    const res = await fetch("/api/doodle/access", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<DoodleAccess>;
    return {
      subscribed: data.subscribed === true,
      checkoutEnabled: data.checkoutEnabled === true,
      priceCents: typeof data.priceCents === "number" ? data.priceCents : 388,
      pages: Array.isArray(data.pages) ? data.pages : [],
    };
  } catch {
    return null;
  }
}

/**
 * Start the $3.88/month Doodle Club subscription checkout. Mirrors
 * startCheckout: on success the browser leaves for Stripe; anything
 * else returns "unavailable" so the caller routes to the honest notice
 * page — never a fake success.
 */
export async function startDoodleCheckout(): Promise<"redirecting" | "unavailable"> {
  try {
    const res = await fetch("/api/doodle/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { url?: string };
    if (data.url) {
      window.location.assign(data.url);
      return "redirecting";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Instant access on the doodle checkout return: hand the server the
 * Stripe session id from the success URL; it verifies the session and
 * the subscription against Stripe itself. Returns the fresh access
 * state, or null when the call itself failed (caller may retry).
 */
export async function confirmDoodleCheckout(sessionId: string): Promise<DoodleAccess | null> {
  try {
    const res = await fetch("/api/doodle/confirm", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ sessionId }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { subscribed?: boolean };
    if (data.subscribed === true) {
      // Freshly verified by the confirm — refetch the full access
      // payload (page list, flags) for the pad.
      return fetchDoodleAccess();
    }
    return { subscribed: false, checkoutEnabled: false, priceCents: 388, pages: [] };
  } catch {
    return null;
  }
}
