import { useEffect, useRef, useState } from "react";
import {
  confirmDoodleCheckout,
  fetchDoodleAccess,
  startDoodleCheckout,
  type DoodleAccess,
  type DoodlePageInfo,
} from "../api";
import { useMe } from "../auth";
import { go, handleLinkClick } from "../nav";
import {
  CheckIcon,
  DownloadIcon,
  EraserIcon,
  LockIcon,
  PaletteIcon,
  PencilIcon,
  SparklesIcon,
  TrashIcon,
  UndoIcon,
} from "../icons";

/**
 * Zuri Kids Doodle Club (Dec 31, 2026): a finger-coloring pad for kids,
 * gated behind the $3.88/month subscription. The page renders three
 * states from the server's own word (GET /api/doodle/access re-verifies
 * the subscription against Stripe before answering):
 *   signed out            -> friendly landing + sign-in buttons, NO pad
 *   signed in, no sub     -> landing + subscribe button, NO pad
 *   active subscriber     -> the doodle pad itself
 * The pad is never rendered for anyone else — there is no client-side
 * flag that can open it; the outline page images are also served only
 * to subscribers by the server route.
 */

const PRICE_LABEL = "$3.88/month";

export function DoodlePage({ search }: { search: string }) {
  const me = useMe();
  const [access, setAccess] = useState<DoodleAccess | undefined>(undefined);
  const [verifying, setVerifying] = useState(false);
  const params = new URLSearchParams(search);
  const checkoutState = params.get("checkout");
  const sessionId = params.get("session_id");

  // Load the access state once the identity is known. On the checkout
  // return (?checkout=success&session_id=cs_…), confirm the session
  // server-side first (instant access), then fall back to polling the
  // access endpoint like the book pages do — the webhook/sync may land
  // a beat after the redirect.
  useEffect(() => {
    if (me === undefined) return;
    if (!me.user) {
      setAccess({ subscribed: false, checkoutEnabled: false, priceCents: 388, pages: [] });
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let tries = 0;
    const tick = async () => {
      if (!live) return;
      tries += 1;
      let result: DoodleAccess | null = null;
      if (tries === 1 && checkoutState === "success" && sessionId) {
        setVerifying(true);
        result = await confirmDoodleCheckout(sessionId);
      } else {
        result = await fetchDoodleAccess();
      }
      if (!live) return;
      if (result) {
        setAccess(result);
        if (result.subscribed) {
          setVerifying(false);
          return;
        }
      }
      if (checkoutState === "success" && tries < 8) {
        timer = setTimeout(() => void tick(), 1500);
      } else {
        setVerifying(false);
        if (!result) {
          setAccess({ subscribed: false, checkoutEnabled: false, priceCents: 388, pages: [] });
        }
      }
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me === undefined, me?.user?.email, search]);

  const signedIn = !!me?.user;
  const subscribed = access?.subscribed === true;

  return (
    <main className="page doodle-page">
      {checkoutState === "success" ? (
        <div className="notice-banner" role="status">
          {subscribed
            ? "You're in — welcome to the Doodle Club! Pick a color and start coloring."
            : "Payment confirmed by Stripe — thank you. Your doodle pad is opening… if it doesn't appear in a few seconds, refresh this page."}
        </div>
      ) : checkoutState === "cancelled" ? (
        <div className="notice-banner" role="status">
          Checkout was cancelled — nothing was charged.
        </div>
      ) : null}

      {subscribed && access ? (
        <DoodlePad pages={access.pages} />
      ) : (
        <DoodleLanding
          signedIn={signedIn}
          identityKnown={me !== undefined}
          accessKnown={access !== undefined}
          verifying={verifying}
        />
      )}
    </main>
  );
}

function DoodleLanding({
  signedIn,
  identityKnown,
  accessKnown,
  verifying,
}: {
  signedIn: boolean;
  identityKnown: boolean;
  accessKnown: boolean;
  verifying: boolean;
}) {
  const [busy, setBusy] = useState(false);

  const subscribe = async () => {
    setBusy(true);
    const result = await startDoodleCheckout();
    if (result === "unavailable") {
      setBusy(false);
      go("/checkout-unavailable");
    }
  };

  return (
    <>
      <section className="card doodle-hero">
        <div className="doodle-hero-art" aria-hidden="true">
          <PaletteIcon className="doodle-hero-icon" />
          <span className="doodle-swatch-row">
            {["#FF3B30", "#FF9500", "#FFCC00", "#34C759", "#32ADE6", "#AF52DE", "#FF2D92"].map((c) => (
              <span key={c} className="doodle-hero-dot" style={{ background: c }} />
            ))}
          </span>
        </div>
        <p className="eyebrow">Zuri Kids · For Little Artists</p>
        <h1 className="page-title">The Doodle Club</h1>
        <p className="lead">
          A finger-coloring pad made for kids: big bright colors, chunky
          brushes, and Zuri Kids coloring pages to color right on the
          screen — no crayons on the wall, no mess on the table. Works
          with a finger or a mouse, on phones and tablets.
        </p>
        <ul className="chip-row">
          <li className="chip">
            <PaletteIcon className="chip-icon" /> 14 bright colors &amp; 3 brush sizes
          </li>
          <li className="chip">
            <SparklesIcon className="chip-icon" /> Coloring pages + a blank doodle pad
          </li>
          <li className="chip chip-price">
            {PRICE_LABEL} <span className="chip-note">Cancel any time</span>
          </li>
        </ul>
        <div className="cta-row">
          {!identityKnown || (signedIn && !accessKnown) ? null : signedIn ? (
            <button type="button" className="primary-button" disabled={busy || verifying} onClick={() => void subscribe()}>
              {busy ? "Opening checkout…" : verifying ? "Opening your pad…" : `Join the Doodle Club — ${PRICE_LABEL}`}
            </button>
          ) : (
            <>
              <a
                href="/signin?mode=signup&next=%2Fdoodle"
                className="primary-button"
                onClick={(e) => handleLinkClick(e, "/signin?mode=signup&next=%2Fdoodle")}
              >
                Create account
              </a>
              <a
                href="/signin?next=%2Fdoodle"
                className="secondary-button"
                onClick={(e) => handleLinkClick(e, "/signin?next=%2Fdoodle")}
              >
                Sign in
              </a>
              <span className="chip">
                <LockIcon className="chip-icon" /> Grown-ups: the membership lives on your account
              </span>
            </>
          )}
        </div>
        <p className="fine-print">
          The Doodle Club is a membership for grown-ups to open for their
          kids: subscribe once, and the doodle pad opens on this account
          on any device you sign in on. $3.88 a month, renews monthly,
          cancel any time — the pad stays open until the end of the paid
          month.
        </p>
      </section>

      <section className="card" aria-label="What's inside the Doodle Club">
        <h2 className="section-title">What's inside</h2>
        <ul className="chip-row">
          <li className="chip">
            <CheckIcon className="chip-icon" /> A blank doodle pad for free drawing
          </li>
          <li className="chip">
            <CheckIcon className="chip-icon" /> Zuri Kids coloring pages — otters, an elephant, a sea turtle, Letter A, and Zuri herself
          </li>
          <li className="chip">
            <CheckIcon className="chip-icon" /> Eraser, undo, and start-over buttons big enough for little fingers
          </li>
          <li className="chip">
            <CheckIcon className="chip-icon" /> Save the finished picture as a photo to keep or share
          </li>
        </ul>
        <p>
          Want the printable paper version too? The{" "}
          <a href="/book/zuri-kids-coloring-book-1" onClick={(e) => handleLinkClick(e, "/book/zuri-kids-coloring-book-1")}>
            Zuri Kids Coloring Books
          </a>{" "}
          are one-time PDF downloads — print them as many times as your
          crayons can handle.
        </p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- the pad
const CANVAS_W = 1020;
const CANVAS_H = 1320;

const COLORS = [
  "#FF3B30", "#FF9500", "#FFCC00", "#34C759", "#00C7BE", "#32ADE6", "#007AFF",
  "#5856D6", "#AF52DE", "#FF2D92", "#FF6482", "#A2845E", "#8E8E93", "#1C1C1E",
];
const BRUSHES = [
  { label: "Small", size: 10 },
  { label: "Medium", size: 22 },
  { label: "Big", size: 40 },
];
const MAX_UNDO = 25;

function DoodlePad({ pages }: { pages: DoodlePageInfo[] }) {
  const drawRef = useRef<HTMLCanvasElement | null>(null);
  const outlineRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const undoRef = useRef<string[]>([]);
  const [color, setColor] = useState(COLORS[10]);
  const [brush, setBrush] = useState(1);
  const [tool, setTool] = useState<"brush" | "eraser">("brush");
  const [outline, setOutline] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [saved, setSaved] = useState(false);

  // Fresh white paper.
  useEffect(() => {
    const canvas = drawRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }, []);

  const snapshot = () => {
    const canvas = drawRef.current;
    if (!canvas) return;
    undoRef.current.push(canvas.toDataURL("image/png"));
    if (undoRef.current.length > MAX_UNDO) undoRef.current.shift();
    setCanUndo(true);
  };

  const posOf = (e: React.PointerEvent): { x: number; y: number } => {
    const canvas = drawRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_H,
    };
  };

  const strokeTo = (x: number, y: number) => {
    const canvas = drawRef.current;
    const ctx = canvas?.getContext("2d");
    const last = lastRef.current;
    if (!canvas || !ctx || !last) return;
    ctx.strokeStyle = tool === "eraser" ? "#FFFFFF" : color;
    ctx.lineWidth = BRUSHES[brush].size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(x, y);
    ctx.stroke();
    lastRef.current = { x, y };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    snapshot();
    setSaved(false);
    drawingRef.current = true;
    lastRef.current = posOf(e);
    // A tap should leave a dot, not nothing.
    strokeTo(lastRef.current.x + 0.01, lastRef.current.y + 0.01);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const p = posOf(e);
    strokeTo(p.x, p.y);
  };
  const endStroke = () => {
    drawingRef.current = false;
    lastRef.current = null;
  };

  const undo = () => {
    const canvas = drawRef.current;
    const ctx = canvas?.getContext("2d");
    const prev = undoRef.current.pop();
    if (!canvas || !ctx || !prev) return;
    setCanUndo(undoRef.current.length > 0);
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
    };
    img.src = prev;
  };

  const clearAll = () => {
    const canvas = drawRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    snapshot();
    setSaved(false);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  };

  const save = () => {
    const canvas = drawRef.current;
    if (!canvas) return;
    const out = document.createElement("canvas");
    out.width = CANVAS_W;
    out.height = CANVAS_H;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(canvas, 0, 0);
    const outlineImg = outlineRef.current;
    if (outline && outlineImg && outlineImg.complete && outlineImg.naturalWidth > 0) {
      // Multiply keeps the black line art crisp over the child's colors.
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(outlineImg, 0, 0, CANVAS_W, CANVAS_H);
      ctx.globalCompositeOperation = "source-over";
    }
    const a = document.createElement("a");
    a.href = out.toDataURL("image/png");
    a.download = "zuri-kids-doodle.png";
    a.click();
    setSaved(true);
  };

  return (
    <section className="doodle-pad-wrap" aria-label="Doodle pad">
      <div className="doodle-pad-head">
        <h1 className="doodle-pad-title">
          <PaletteIcon className="doodle-pad-title-icon" /> Doodle Club
        </h1>
        <span className="chip free-chip">
          <CheckIcon className="chip-icon" /> Member
        </span>
      </div>

      <div className="doodle-pages" role="group" aria-label="Pick a page">
        <button
          type="button"
          className={`doodle-page-pick${outline === null ? " active" : ""}`}
          onClick={() => setOutline(null)}
        >
          <span className="doodle-page-thumb doodle-page-blank" aria-hidden="true">
            <PencilIcon className="doodle-page-blank-icon" />
          </span>
          Blank page
        </button>
        {pages.map((p) => (
          <button
            key={p.name}
            type="button"
            className={`doodle-page-pick${outline === p.name ? " active" : ""}`}
            onClick={() => setOutline(p.name)}
          >
            <img className="doodle-page-thumb" src={`/api/doodle/pages/${p.name}`} alt="" loading="lazy" />
            {p.title}
          </button>
        ))}
      </div>

      <div className="doodle-canvas-frame">
        <canvas
          ref={drawRef}
          className="doodle-canvas"
          width={CANVAS_W}
          height={CANVAS_H}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          aria-label="Coloring canvas — draw with your finger or mouse"
        />
        {outline ? (
          <img
            ref={outlineRef}
            className="doodle-outline"
            src={`/api/doodle/pages/${outline}`}
            alt=""
            draggable={false}
          />
        ) : null}
      </div>

      <div className="doodle-palette" role="group" aria-label="Pick a color">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            className={`doodle-swatch${tool === "brush" && color === c ? " active" : ""}`}
            style={{ background: c }}
            aria-label={`Color ${c}`}
            aria-pressed={tool === "brush" && color === c}
            onClick={() => {
              setColor(c);
              setTool("brush");
            }}
          />
        ))}
      </div>

      <div className="doodle-tools" role="group" aria-label="Tools">
        {BRUSHES.map((b, i) => (
          <button
            key={b.label}
            type="button"
            className={`doodle-tool${brush === i ? " active" : ""}`}
            aria-pressed={brush === i}
            onClick={() => setBrush(i)}
          >
            <span
              className="doodle-brush-dot"
              style={{ width: 8 + i * 9, height: 8 + i * 9, background: tool === "eraser" ? "#fff" : color }}
              aria-hidden="true"
            />
            {b.label}
          </button>
        ))}
        <button
          type="button"
          className={`doodle-tool${tool === "eraser" ? " active" : ""}`}
          aria-pressed={tool === "eraser"}
          onClick={() => setTool(tool === "eraser" ? "brush" : "eraser")}
        >
          <EraserIcon className="doodle-tool-icon" /> Eraser
        </button>
        <button type="button" className="doodle-tool" onClick={undo} disabled={!canUndo}>
          <UndoIcon className="doodle-tool-icon" /> Undo
        </button>
        <button type="button" className="doodle-tool" onClick={clearAll}>
          <TrashIcon className="doodle-tool-icon" /> Start over
        </button>
        <button type="button" className="doodle-tool doodle-save" onClick={save}>
          <DownloadIcon className="doodle-tool-icon" /> {saved ? "Saved!" : "Save picture"}
        </button>
      </div>
      <p className="fine-print">
        Tip for grown-ups: the picture saves as a photo (PNG) — find it in
        your downloads. Coloring a page? Pick one above and color right
        inside the lines.
      </p>
    </section>
  );
}
