import { useState } from "react";
import { isExternalBook, type Book, type CatalogBook, type ExternalBook } from "../data/books";
import { handleLinkClick } from "../nav";
import { useMe } from "../auth";
import { CheckoutBanner, ReadFreeButton, UnlockButton } from "../components";
import { ArrowRightIcon, BookOpenIcon, CheckIcon, LockIcon, ScrollIcon } from "../icons";

export function BookPage({ book, search }: { book: CatalogBook; search: string }) {
  if (isExternalBook(book)) return <ExternalBookPage book={book} />;
  return <OnSiteBookPage book={book} search={search} />;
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

      {book.id === "nodebook" ? <PayoutCalculator /> : null}

      {book.id === "nodebook" ? (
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
 * The node book's payout calculator: the reader puts in their coins, a
 * price (today's, or a target they're watching for), and a yearly reward
 * rate, and sees the monthly/yearly payout math from the book — live, as
 * they type. Prefilled with the book's own Algorand example (10,000 ALGO
 * at about $0.096, 5%) so the output is alive on first paint.
 */
function PayoutCalculator() {
  const [coins, setCoins] = useState("10000");
  const [price, setPrice] = useState("0.096");
  const [rate, setRate] = useState("5");
  const coinsNum = parseFloat(coins) || 0;
  const priceNum = parseFloat(price) || 0;
  const rateNum = parseFloat(rate) || 0;
  const coinsPerYear = (coinsNum * rateNum) / 100;
  const coinsPerMonth = coinsPerYear / 12;
  const monthlyUsd = coinsPerMonth * priceNum;
  const yearlyUsd = coinsPerYear * priceNum;
  const fmtCoins = (n: number) =>
    n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const fmtUsd = (n: number) =>
    n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  return (
    <section className="card" aria-label="Payout calculator">
      <h2 className="section-title">Payout calculator</h2>
      <p>
        Run the book's math yourself. Put in how many coins you hold, a
        price — today's, or the one you're watching for — and a yearly
        reward rate, and see what the payout looks like.
      </p>
      <label className="field">
        <span>Coins you hold</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={coins}
          onChange={(e) => setCoins(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Coin price ($) — today's price, or a target price</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Yearly reward rate (%)</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
      </label>
      <p className="fine-print">
        Examples only: Algorand staking has paid around 4–6%, Avalanche
        around 7–8% — rates change, so check the current rate.
      </p>
      <dl className="calc-results">
        <div className="calc-result">
          <dt>Coins earned per month</dt>
          <dd>{fmtCoins(coinsPerMonth)}</dd>
        </div>
        <div className="calc-result">
          <dt>Monthly payout at that price</dt>
          <dd>{fmtUsd(monthlyUsd)}</dd>
        </div>
        <div className="calc-result">
          <dt>Yearly payout at that price</dt>
          <dd>{fmtUsd(yearlyUsd)}</dd>
        </div>
      </dl>
      <p className="fine-print">
        Estimate only. Reward rates change and coin prices move. Not
        financial advice.
      </p>
    </section>
  );
}
