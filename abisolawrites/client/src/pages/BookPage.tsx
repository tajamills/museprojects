import { useEffect } from "react";
import { isExternalBook, isPdfBook, NODE_BOOK_IDS, type Book, type CatalogBook, type ExternalBook, type PdfBook } from "../data/books";
import { handleLinkClick } from "../nav";
import { refreshMe, setMe, useMe } from "../auth";
import { confirmCheckoutReturn } from "../api";
import { CheckoutBanner, ReadFreeButton, UnlockButton } from "../components";
import { ArrowRightIcon, BookOpenIcon, CheckIcon, DownloadIcon, LockIcon, ScrollIcon } from "../icons";

export function BookPage({ book, search }: { book: CatalogBook; search: string }) {
  if (isExternalBook(book)) return <ExternalBookPage book={book} />;
  if (isPdfBook(book)) return <PdfBookPage book={book} search={search} />;
  return <OnSiteBookPage book={book} search={search} />;
}

/**
 * Page for a PDF download product (the Zuri Kids coloring books): no
 * chapters, no reader, no free opening — the page says plainly what the
 * product is (printable PDF download, 53 pages, QR code to the Zuri
 * Kids YouTube channel inside), and the one action is buy → download.
 * Owners get the download button; the server route re-checks the
 * entitlement for THIS book before streaming a single byte.
 */
function PdfBookPage({ book, search }: { book: PdfBook; search: string }) {
  const me = useMe();
  const meLoading = me === undefined;
  const owned = me?.entitlements.includes(book.id) ?? false;
  const params = new URLSearchParams(search);
  const checkoutState = params.get("checkout");

  // Instant open on the checkout return (same pattern as the reader,
  // Nov 15, 2026): Stripe sends the buyer back to this page with
  // ?checkout=success&session_id=cs_… — hand the id to the server,
  // which verifies the session against Stripe itself and grants, then
  // publish the fresh identity so the download button appears on the
  // FIRST view. Without a session id, fall back to the /api/me
  // re-check poll (which reconciles server-side).
  useEffect(() => {
    if (checkoutState !== "success" || owned) return;
    const sessionId = params.get("session_id");
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const tick = async () => {
      if (!live) return;
      tries += 1;
      if (sessionId) {
        const result = await confirmCheckoutReturn(sessionId);
        if (!live) return;
        if (result) {
          setMe(result.info);
          if (result.owned) return;
        }
      } else {
        refreshMe();
      }
      if (live && tries < 8) timer = setTimeout(() => void tick(), 1500);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, owned, book.id]);

  return (
    <main className="page">
      {checkoutState === "success" ? (
        <div className="notice-banner" role="status">
          Payment confirmed by Stripe — thank you. Your download button is
          on this page: the PDF is yours to keep, forever. (If you checked
          out in a different browser, sign in with the email you used at
          checkout and the button will be here.)
        </div>
      ) : checkoutState === "cancelled" ? (
        <div className="notice-banner" role="status">
          Checkout was cancelled — nothing was charged.
        </div>
      ) : null}
      <section className="book-hero card">
        {book.coverSrc ? (
          <img className="book-hero-cover" src={book.coverSrc} alt={`Cover of ${book.title}`} />
        ) : null}
        <p className="eyebrow">{book.genre}</p>
        <h1 className="page-title">{book.title}</h1>
        <p className="book-tagline large">{book.tagline}</p>
        <p className="lead">{book.blurb}</p>
        <ul className="chip-row">
          <li className="chip">
            <BookOpenIcon className="chip-icon" />
            {book.pagesLabel}
          </li>
          <li className="chip">
            <DownloadIcon className="chip-icon" />
            {book.formatLabel}
          </li>
          <li className="chip chip-price">
            {book.priceLabel} <span className="chip-note">One-time · yours to keep</span>
          </li>
        </ul>
        <div className="cta-row">
          {meLoading ? null : owned ? (
            <>
              <a href={book.downloadPath} className="primary-button">
                Download the PDF
                <DownloadIcon className="btn-icon" />
              </a>
              <span className="chip free-chip">
                <CheckIcon className="chip-icon" /> You own this book
              </span>
            </>
          ) : (
            <>
              {/* Renders only while book checkout is enabled server-side. */}
              <UnlockButton book={book} />
              {me?.user ? null : (
                <span className="chip">
                  <LockIcon className="chip-icon" /> Sign in to buy — the download is tied to your account
                </span>
              )}
            </>
          )}
        </div>
        <p className="fine-print">
          This is a downloadable PDF, not an online reader: after buying,
          the download button appears right here, and you can come back
          and download it again any time you sign in.
        </p>
      </section>

      <section className="card" aria-label="What's inside">
        <h2 className="section-title">What's inside</h2>
        <ul className="chip-row">
          <li className="chip">
            <CheckIcon className="chip-icon" /> Printable PDF download — print at home, as many copies as you need
          </li>
          <li className="chip">
            <CheckIcon className="chip-icon" /> 53 pages
          </li>
          <li className="chip">
            <CheckIcon className="chip-icon" /> Includes a QR code to the Zuri Kids YouTube channel — scan it to watch and color along
          </li>
        </ul>
        <p>
          Every page is a full coloring page, ready to print. Inside the
          PDF you'll also find the QR code page: point a phone or tablet
          camera at it to open the Zuri Kids YouTube channel, where the
          color-along videos live.
        </p>
      </section>
    </main>
  );
}

/**
 * Page for an Amazon-only book: no price, no chapters, no free-opening
 * or unlock buttons, no reader link — one button out to Amazon.
 */
function ExternalBookPage({ book }: { book: ExternalBook }) {
  return (
    <main className="page">
      <section className="book-hero card">
        {book.coverSrc ? (
          <img className="book-hero-cover" src={book.coverSrc} alt={`Cover of ${book.title}`} />
        ) : null}
        <p className="eyebrow">{book.genre}</p>
        <h1 className="page-title">{book.title}</h1>
        <p className="book-tagline large">
          by {book.author} · A {book.brand} book
        </p>
        <p className="book-tagline large">{book.tagline}</p>
        <p className="lead">{book.blurb}</p>
        <ul className="chip-row">
          <li className="chip">Available on Amazon</li>
        </ul>
        <div className="cta-row">
          <a className="primary-button" href={book.amazonUrl} target="_blank" rel="noreferrer">
            Buy on Amazon
            <ArrowRightIcon className="btn-icon" />
          </a>
        </div>
        <p className="fine-print">
          This book is sold on Amazon — the button takes you to its Amazon page.
        </p>
      </section>
    </main>
  );
}

function OnSiteBookPage({ book, search }: { book: Book; search: string }) {
  const freeLabel = book.freeLabel;
  const me = useMe();
  // While /api/me is still in flight the identity is UNKNOWN, not
  // "signed out": render a neutral page (no buy button, no Locked
  // chips) rather than painting the non-owner state and repainting.
  const meLoading = me === undefined;
  // Same entitlement truth the reader uses: a signed-in owner sees the
  // owned state here too — no buy button, chapters marked "Yours".
  const owned = me?.entitlements.includes(book.id) ?? false;
  // Owners of Quietly Ready also get the interactive worksheets (Word) —
  // the button renders only for them; the route itself re-checks the
  // entitlement server-side.
  const ownsWorksheets = book.id === "quietlyready" && owned;
  return (
    <main className="page">
      <CheckoutBanner search={search} />
      <section className="book-hero card">
        {book.coverSrc ? (
          <img className="book-hero-cover" src={book.coverSrc} alt={`Cover of ${book.title}`} />
        ) : null}
        <p className="eyebrow">{book.genre}</p>
        <h1 className="page-title">{book.title}</h1>
        <p className="book-tagline large">{book.tagline}</p>
        <p className="lead">{book.blurb}</p>
        <ul className="chip-row">
          <li className="chip">
            <BookOpenIcon className="chip-icon" />
            {book.chaptersLabel}
          </li>
          <li className="chip">
            <ScrollIcon className="chip-icon" />
            {book.wordsLabel}
          </li>
          <li className="chip chip-price">
            {book.priceLabel} <span className="chip-note">One-time · yours to keep</span>
          </li>
        </ul>
        <div className="cta-row">
          {meLoading ? null : owned ? (
            <>
              <a
                href={book.readerPath}
                className="primary-button"
                onClick={(e) => handleLinkClick(e, book.readerPath)}
              >
                Continue reading
                <ArrowRightIcon className="btn-icon" />
              </a>
              <span className="chip free-chip">
                <CheckIcon className="chip-icon" /> You own this book
              </span>
            </>
          ) : (
            <>
              <ReadFreeButton href={book.readerPath} label={freeLabel} />
              {/* Renders only while book checkout is enabled server-side. */}
              <UnlockButton book={book} />
            </>
          )}
          {ownsWorksheets ? (
            <a className="secondary-button" href="/api/books/quietlyready/worksheets">
              Download the worksheets (Word)
            </a>
          ) : null}
        </div>
      </section>

      {NODE_BOOK_IDS.has(book.id) ? (
        <NodebookCalculatorCard owned={owned} meLoading={meLoading} readerPath={book.readerPath} />
      ) : null}

      {NODE_BOOK_IDS.has(book.id) ? (
        <section className="card" aria-label="Disclaimer">
          <h2 className="section-title">Disclaimer</h2>
          <p>
            Disclaimer: I am not a financial advisor, and this book is not
            financial advice. What I am doing here is identifying current
            cryptos that pay you — through nodes, staking, and mining — so
            you can do your own research and make your own decisions.
            Crypto is risky and prices move. Only use money you can afford
            to lose.
          </p>
        </section>
      ) : null}

      <section className="card" aria-label="Chapters">
        <h2 className="section-title">What's inside</h2>
        <ol className="chapter-index">
          {book.chapters.map((chapter, i) => (
            <li key={chapter.label}>
              <a
                href={`${book.readerPath}?ch=${i}`}
                className="chapter-index-row"
                onClick={(e) => handleLinkClick(e, `${book.readerPath}?ch=${i}`)}
              >
                <span className="chapter-index-label">
                  {chapter.label}
                  {chapter.title ? <span className="chapter-index-title"> — {chapter.title}</span> : null}
                </span>
                {chapter.free ? (
                  <span className="free-chip">
                    <CheckIcon className="chip-icon" /> Free
                  </span>
                ) : meLoading ? null : owned ? (
                  <span className="free-chip">
                    <CheckIcon className="chip-icon" /> Yours
                  </span>
                ) : (
                  <span className="locked-chip">
                    <LockIcon className="chip-icon" /> Locked
                  </span>
                )}
              </a>
            </li>
          ))}
        </ol>
        {meLoading ? null : owned ? (
          <p className="fine-print">
            You own this book — every chapter above is open to you in the
            reader, yours to keep.
          </p>
        ) : (
          <p className="fine-print">
            The opening chapters above are free to read — no sign-in needed.
            The rest of the book is listed chapter by chapter so you can see
            exactly what's inside.
          </p>
        )}
      </section>
    </main>
  );
}

/**
 * The node book's calculator card on the public book page (Dec 10,
 * 2026): the working payout calculator is a purchase bonus — it lives
 * in the reader, gated on the same entitlement that unlocks the paid
 * chapters — so this page carries the bonus teaser for non-owners and,
 * for owners, a pointer to where their calculator waits. While /api/me
 * is in flight it renders nothing, like the rest of this page.
 */
function NodebookCalculatorCard({
  owned,
  meLoading,
  readerPath,
}: {
  owned: boolean;
  meLoading: boolean;
  readerPath: string;
}) {
  if (meLoading) return null;
  if (owned) {
    return (
      <section className="card" aria-label="Free calculator bonus">
        <h2 className="section-title">Your free calculator is unlocked</h2>
        <p>
          You own this book, so the payout calculator is yours — it's
          waiting for you at the top of the reader.
        </p>
        <div className="cta-row">
          <a
            href={readerPath}
            className="secondary-button"
            onClick={(e) => handleLinkClick(e, readerPath)}
          >
            Open the reader
            <ArrowRightIcon className="btn-icon" />
          </a>
        </div>
      </section>
    );
  }
  return (
    <section className="card" aria-label="Free calculator bonus">
      <h2 className="section-title">
        Get the free calculator when you purchase from abisolawrites.com
      </h2>
      <p>
        Buy the book here and the payout calculator unlocks with it — no
        extra charge.
      </p>
    </section>
  );
}
