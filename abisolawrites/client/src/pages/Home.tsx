import { CATALOG_BOOKS, isExternalBook, isPdfBook, type Book, type CatalogBook, type ExternalBook, type PdfBook } from "../data/books";
import { handleLinkClick } from "../nav";
import { useMe } from "../auth";
import { ReadFreeButton, UnlockButton } from "../components";
import {
  ArrowRightIcon,
  BookOpenIcon,
  CalendarIcon,
  CheckIcon,
  DoorIcon,
  DownloadIcon,
  MusicIcon,
  PaletteIcon,
  ScrollIcon,
  ShieldIcon,
  SparklesIcon,
} from "../icons";

function BookCard({ book }: { book: CatalogBook }) {
  if (isExternalBook(book)) return <ExternalBookCard book={book} />;
  if (isPdfBook(book)) return <PdfBookCard book={book} />;
  return <OnSiteBookCard book={book} />;
}

/**
 * Catalog card for a PDF download product (the Zuri Kids coloring
 * books): no free-chapter or reader links — the format chips say what
 * it is, owners get the download button, everyone else the buy button
 * and a link to the product page.
 */
function PdfBookCard({ book }: { book: PdfBook }) {
  const me = useMe();
  const meLoading = me === undefined;
  const owned = me?.entitlements.includes(book.id) ?? false;
  return (
    <article className="book-card">
      {book.coverSrc ? (
        <div className="book-cover book-cover-photo" aria-hidden="true">
          <img className="book-cover-img" src={book.coverSrc} alt="" />
        </div>
      ) : (
        <div className="book-cover" aria-hidden="true">
          <SparklesIcon className="book-cover-icon" />
        </div>
      )}
      <div className="book-card-body">
        <p className="eyebrow">{book.genre}</p>
        <h2 className="book-title">
          <a href={book.bookPath} onClick={(e) => handleLinkClick(e, book.bookPath)}>
            {book.title}
          </a>
        </h2>
        <p className="book-tagline">{book.tagline}</p>
        <p className="book-blurb">{book.blurb}</p>
        <ul className="chip-row" aria-label="Book details">
          <li className="chip">
            <BookOpenIcon className="chip-icon" />
            {book.pagesLabel}
          </li>
          <li className="chip">
            <DownloadIcon className="chip-icon" />
            {book.formatLabel}
          </li>
          <li className="chip chip-price">
            {book.priceLabel} <span className="chip-note">One-time</span>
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
              <ReadFreeButton href={book.bookPath} label="See the book" />
              {/* Renders only while book checkout is enabled server-side. */}
              <UnlockButton book={book} />
            </>
          )}
        </div>
      </div>
    </article>
  );
}

/**
 * Catalog card for an Amazon-only book: no price, no free-chapter or
 * unlock buttons, no reader link — one button out to its Amazon page.
 */
function ExternalBookCard({ book }: { book: ExternalBook }) {
  return (
    <article className="book-card">
      {book.coverSrc ? (
        <div className="book-cover book-cover-photo" aria-hidden="true">
          <img className="book-cover-img" src={book.coverSrc} alt="" />
        </div>
      ) : (
        <div className="book-cover" aria-hidden="true">
          <ShieldIcon className="book-cover-icon" />
        </div>
      )}
      <div className="book-card-body">
        <p className="eyebrow">{book.genre}</p>
        <h2 className="book-title">
          <a href={book.bookPath} onClick={(e) => handleLinkClick(e, book.bookPath)}>
            {book.title}
          </a>
        </h2>
        <p className="book-tagline">{book.tagline}</p>
        <p className="book-blurb">{book.blurb}</p>
        <ul className="chip-row" aria-label="Book details">
          <li className="chip">Available on Amazon</li>
        </ul>
        <div className="cta-row">
          <a className="primary-button" href={book.amazonUrl} target="_blank" rel="noreferrer">
            Buy on Amazon
            <ArrowRightIcon className="btn-icon" />
          </a>
        </div>
      </div>
    </article>
  );
}

function OnSiteBookCard({ book }: { book: Book }) {
  const me = useMe();
  // Same ownership rule as the book pages: unknown identity renders no
  // CTA at all; an owner gets "Continue reading" + the owned chip and
  // never a buy button; everyone else keeps the free/unlock pair.
  const meLoading = me === undefined;
  const owned = me?.entitlements.includes(book.id) ?? false;
  const CoverIcon = book.id === "doors1" ? DoorIcon : book.id === "fbguide" ? SparklesIcon : ShieldIcon;
  const freeLabel =
    book.id === "doors1"
      ? "Read the Prologue & Chapter One free"
      : book.id === "trust"
        ? "Read Chapter One free"
        : book.freeLabel;
  return (
    <article className="book-card">
      {book.coverSrc ? (
        <div className="book-cover book-cover-photo" aria-hidden="true">
          <img className="book-cover-img" src={book.coverSrc} alt="" />
        </div>
      ) : (
        <div className="book-cover" aria-hidden="true">
          <CoverIcon className="book-cover-icon" />
        </div>
      )}
      <div className="book-card-body">
        <p className="eyebrow">{book.genre}</p>
        <h2 className="book-title">
          <a href={book.bookPath} onClick={(e) => handleLinkClick(e, book.bookPath)}>
            {book.title}
          </a>
        </h2>
        <p className="book-tagline">{book.tagline}</p>
        <p className="book-blurb">{book.blurb}</p>
        <ul className="chip-row" aria-label="Book details">
          <li className="chip">
            <BookOpenIcon className="chip-icon" />
            {book.chaptersLabel}
          </li>
          <li className="chip">
            <ScrollIcon className="chip-icon" />
            {book.wordsLabel}
          </li>
          <li className="chip chip-price">
            {book.priceLabel} <span className="chip-note">One-time</span>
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
        </div>
      </div>
    </article>
  );
}

const MORE = [
  {
    href: "/services",
    icon: SparklesIcon,
    title: "Services",
    line: "Strategy, manuscript review, and ghostwriting — 1:1 with Abisola.",
    meta: "From $18.18",
  },
  {
    href: "/resume",
    icon: ScrollIcon,
    title: "AI Resume Writer",
    line: "Get hired with an AI-written resume.",
    meta: "Download",
  },
  {
    href: "/music",
    icon: MusicIcon,
    title: "Music",
    line: "Songs from the Abisola Writes channel.",
    meta: "8 tracks",
  },
  {
    href: "/booking",
    icon: CalendarIcon,
    title: "Book 1:1",
    line: "A 30-minute 1-to-1 with Abisola, weekdays 9 AM–2 PM EDT.",
    meta: "$48.88",
  },
];

export function HomePage() {
  return (
    <main className="page">
      <section className="hero">
        <p className="hero-badge">The Abisola Writes Library</p>
        <h1 className="hero-title">The doors remember you.</h1>
        <p className="hero-sub">Nine books. One threshold.</p>
        <p className="hero-copy">
          A spiritual mystery, a personal blueprint for lasting wealth, a calm,
          staged guide to household preparedness, a practical guide to
          putting Muse to work on your Facebook page, a beginner's guide to
          earning from crypto nodes and staking — and the story of the
          corporate fight over XRP — plus two printable Zuri Kids
          coloring books (PDF downloads, $1.88 each). Read the opening of
          the reader books for free — unlock the rest whenever you're
          ready. Yours to keep, forever.
          The XRP book is available on Amazon.
        </p>
      </section>

      <section className="book-grid" aria-label="Books">
        {CATALOG_BOOKS.map((b) => (
          <BookCard key={b.id} book={b} />
        ))}
      </section>

      <section className="book-grid" aria-label="For kids" style={{ marginTop: 22 }}>
        <article className="book-card">
          <div className="book-cover" aria-hidden="true">
            <PaletteIcon className="book-cover-icon" />
          </div>
          <div className="book-card-body">
            <p className="eyebrow">Zuri Kids · For Little Artists</p>
            <h2 className="book-title">
              <a href="/doodle" onClick={(e) => handleLinkClick(e, "/doodle")}>
                The Doodle Club — Finger Coloring for Kids
              </a>
            </h2>
            <p className="book-tagline">color with your fingers, right on the screen</p>
            <p className="book-blurb">
              A doodle pad made for kids: big bright colors, chunky
              brushes, and Zuri Kids coloring pages to color on a phone
              or tablet — plus a blank pad for free drawing. Save the
              finished picture as a photo.
            </p>
            <ul className="chip-row" aria-label="Doodle Club details">
              <li className="chip">
                <PaletteIcon className="chip-icon" />
                Finger coloring · phone &amp; tablet
              </li>
              <li className="chip chip-price">
                $3.88 <span className="chip-note">Per month · cancel any time</span>
              </li>
            </ul>
            <div className="cta-row">
              <a href="/doodle" className="primary-button" onClick={(e) => handleLinkClick(e, "/doodle")}>
                Visit the Doodle Club
                <ArrowRightIcon className="btn-icon" />
              </a>
            </div>
          </div>
        </article>
      </section>

      <blockquote className="pull-quote">
        <p>“Truth cannot be stolen. It can only be delayed.”</p>
        <cite>— from Doors, Book One</cite>
      </blockquote>

      <section aria-label="More from Abisola Writes">
        <h2 className="section-title">More from Abisola Writes</h2>
        <div className="more-grid">
          {MORE.map((m) => (
            <a
              key={m.href}
              href={m.href}
              className="more-card"
              onClick={(e) => handleLinkClick(e, m.href)}
            >
              <m.icon className="more-icon" />
              <span className="more-title">{m.title}</span>
              <span className="more-line">{m.line}</span>
              <span className="more-meta">{m.meta}</span>
            </a>
          ))}
        </div>
      </section>

    </main>
  );
}
