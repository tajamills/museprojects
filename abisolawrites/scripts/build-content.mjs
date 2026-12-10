// Splits the author manuscripts into per-chapter plain text and writes
// server/src/content-data.ts — SERVER bundle only. Chapter text must never
// land in the client bundle (Layla's anti-sharing decision, 2026-10-15):
// the server serves free chapters publicly and paid chapters only to
// entitled (signed-in, purchased) accounts.
//
// Sources:
//   Doors          ~/workspace/abisolawrites-rescue/manuscripts/Doors-FINAL-oct27.md
//                  (FINAL edition, Oct 27, 2026: the tightened edition of
//                  the complete manuscript (Doors-complete-oct27.md, 63,021
//                  words: Prologue + Ch 1–17, extracted Oct 27, 2026 from
//                  the docx Layla uploaded, Doors_11_k4nf.docx) with the
//                  edit log's author flags fixed on Layla's ruling — see
//                  Doors-TIGHTENED-oct27-EDITLOG.md, "Flag fixes" section.
//                  Supersedes the raw complete text as the store text.
//                  Every catalog chapter has real text; nothing ships as
//                  "unavailable".)
//   Trust          ~/workspace/abisolawrites-rescue/manuscripts/Trust.md
//                  (extracted Oct 27, 2026 from the docx Layla uploaded,
//                  "The-Trust-I-Built-Before-I-Needed-It": all 10 chapters,
//                  ~7.1k words.)
//   Quietly Ready  ~/workspace/goals/30-day-household-preparedness-build/files/survival-guide-draft.md
//   FB Guide       ~/workspace/your_files/guides/how-to-get-muse-to-write-facebook-posts.md
//                  ("How to Get Muse to Write Your Facebook Posts", added
//                  Nov 15, 2026: Introduction + Step 1 free, Steps 2–7 and
//                  the closing chapter paid — the Doors two-free-units model.
//                  Step 7, "The Prompt", added later the same day at Layla's
//                  direction: the literal copy-paste prompt the guide teaches.)
//   Node Book      ~/workspace/abisola-books/node-book/manuscript.md
//                  ("AI TOOK THE JOB. CRYPTO PAYS THE RENT! — A Beginner's Guide to
//                  Crypto Nodes and Passive Income", a Crypto Yuntie book by
//                  ABISOLA, added Dec 10, 2026; second edition the same day:
//                  Introduction + 16 chapters + Conclusion + Appendices A–D
//                  + About pages, Introduction and Chapter One free, the
//                  rest paid — the Doors front-matter model.)
//
// Chapter order/labels/free flags mirror client/src/data/books.ts exactly.
// Run: node scripts/build-content.mjs  (re-run whenever a manuscript changes)
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const HOME = process.env.HOME ?? "/home/hatch";

/** Split a markdown doc into [{heading, body}] on `## ` lines. */
function splitSections(md) {
  const sections = [];
  let current = null;
  for (const line of md.split("\n")) {
    const m = line.match(/^##\s+(.*\S)\s*$/);
    if (m) {
      current = { heading: m[1].trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

/** Markdown body -> reader plain text (blank line = new paragraph). */
function cleanText(lines) {
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) out.push(para.join(" "));
    para = [];
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t || t === "---" || t === "***") { flush(); continue; }
    if (/^!\[.*\]\(.*\)$/.test(t)) continue; // images: files are not hosted
    const sub = t.match(/^#{3,6}\s+(.*)$/); // ### subheading -> own paragraph
    if (sub) { flush(); out.push(stripMarks(sub[1])); continue; }
    const bullet = t.match(/^[-*]\s+(.*)$/);
    if (bullet) { flush(); out.push("• " + stripMarks(bullet[1])); continue; }
    const numbered = t.match(/^\d+[.)]\s+(.*)$/);
    if (numbered) { flush(); out.push(stripMarks(t)); continue; }
    para.push(stripMarks(t));
  }
  flush();
  return out.join("\n\n");
}

function stripMarks(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(?<!\w)\*([^*\n]+)\*(?!\w)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim();
}

function sectionMap(md) {
  const map = new Map();
  for (const s of splitSections(md)) map.set(s.heading.toLowerCase(), cleanText(s.lines));
  return map;
}

function findSection(map, predicate, what) {
  for (const [heading, text] of map) if (predicate(heading)) return text;
  throw new Error(`section not found: ${what}`);
}

const NUM = ["One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten",
  "Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen"];
const ROMAN = { one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8,
  nine:9, ten:10, eleven:11, twelve:12, thirteen:13, fourteen:14, fifteen:15,
  sixteen:16, seventeen:17 };

async function buildDoors() {
  const md = await readFile(path.join(HOME, "workspace/abisolawrites-rescue/manuscripts/Doors-FINAL-oct27.md"), "utf8");
  const map = sectionMap(md);
  // Access model (Layla, Oct 27, 2026): Prologue AND Chapter One free,
  // Chapters Two..Seventeen paid (mirrors client/src/data/books.ts). The
  // complete manuscript holds all 18 units — every chapter resolves to
  // real text via findSection, which throws if a section is missing, so
  // a partial file fails the build.
  const chapters = [{ label: "Prologue", free: true, text: findSection(map, (h) => h === "prologue", "Doors Prologue") }];
  NUM.forEach((name, i) => {
    const text = findSection(map, (h) => h === `chapter ${name.toLowerCase()}`, `Doors Chapter ${name}`);
    chapters.push({ label: `Chapter ${name}`, free: i === 0, text });
  });
  return chapters;
}

async function buildQuietlyReady() {
  const md = await readFile(path.join(HOME, "workspace/goals/30-day-household-preparedness-build/files/survival-guide-draft.md"), "utf8");
  const map = sectionMap(md);
  const chapters = [
    { label: "A Note Before We Start", free: true, text: findSection(map, (h) => h.startsWith("a note before we start"), "QR note") },
    { label: "Introduction", title: "Why I Prep", free: true, text: findSection(map, (h) => h.startsWith("introduction"), "QR intro") },
  ];
  const titles = {
    1: "The staging system — layers, not a haul", 2: "How to buy it — let the sales cycle do the saving",
    3: "Water — the honest math", 4: "Food — the dry core",
    5: "The canned layer, the fats, and the small things", 6: "Cooking without power",
    7: "The animals", 8: "Hygiene and the sickness layer",
    9: "The medical layer — staged, and handled with your doctor",
    10: "Power and communications — the works-without-it principle",
    11: "Documents and money readiness", 12: "Low profile — the quiet rule",
    13: "The go-bag, and staying put vs. leaving", 14: "Keeping it alive — rotation and the monthly rhythm",
  };
  for (let n = 1; n <= 14; n++) {
    const text = findSection(map, (h) => h.startsWith(`chapter ${n}:`) || h.startsWith(`chapter ${n} `), `QR Chapter ${n}`);
    chapters.push({ label: `Chapter ${NUM[n - 1]}`, title: titles[n], free: false, text });
  }
  chapters.push({ label: "Appendix", title: "Worksheets and Checklists", free: false, text: findSection(map, (h) => h.startsWith("appendix"), "QR appendix") });
  return chapters;
}

async function buildTrust() {
  const md = await readFile(path.join(HOME, "workspace/abisolawrites-rescue/manuscripts/Trust.md"), "utf8");
  const map = sectionMap(md);
  // Chapter titles mirror books.ts exactly; headings in the source are
  // "Chapter One — <title>". Split: Chapter One free, the rest paid.
  const titles = [
    "The Day I Started Planning for Success", "The Day I Realized Wealth Is an Operating System",
    "Revocable vs. Irrevocable: The First Decision That Changed Everything", "The Rule That Changed Everything",
    "Why the State You Choose May Matter More Than the Trust You Write", "The Day I Stopped Looking for the Perfect Trust",
    "Building My Trust on Paper Before Paying an Attorney", "The Blueprint Was Never About Me",
    "The States Everyone Watches", "The Trust I Built Before I Needed It",
  ];
  return titles.map((title, i) => ({
    label: `Chapter ${NUM[i]}`,
    title,
    free: i === 0,
    text: findSection(map, (h) => h.startsWith(`chapter ${NUM[i].toLowerCase()} —`), `Trust Chapter ${NUM[i]}`),
  }));
}

async function buildFbGuide() {
  const raw = await readFile(path.join(HOME, "workspace/your_files/guides/how-to-get-muse-to-write-facebook-posts.md"), "utf8");
  // The Step 3 schedule is a markdown table in the source; the reader is
  // plain text, so turn each data row into a bullet line BEFORE cleaning
  // (header and separator rows are dropped).
  const md = raw.split("\n").map((line) => {
    const t = line.trim();
    // Step 7's prompt sits in a fenced block in the source (so it reads as
    // one copyable block there); the reader is plain text, so drop the
    // fence markers and let the prompt's own paragraphs/bullets through.
    if (t.startsWith("```")) return "";
    if (!/^\|.*\|$/.test(t)) return line;
    if (/^\|[\s:|-]+\|$/.test(t)) return "";
    const cells = t.slice(1, -1).split("|").map((c) => c.trim());
    if (cells[0].toLowerCase() === "slot") return "";
    return `- ${cells.join(" — ")}`;
  }).join("\n");
  const map = sectionMap(md);
  // Introduction = everything before the first `## ` heading, minus the
  // `#`/`###` title lines and `---` rules.
  const preamble = md.split(/^## /m)[0].split("\n")
    .filter((l) => !l.trim().startsWith("#") && l.trim() !== "---");
  // Access model mirrors Doors: the first TWO units are free (here the
  // Introduction and Step One), the rest are paid. Labels/free flags
  // mirror client/src/data/books.ts exactly.
  const chapters = [
    { label: "Introduction", free: true, text: cleanText(preamble) },
    { label: "Step 1: Connect the account once", free: true, text: findSection(map, (h) => h.startsWith("step 1:"), "FB Guide Step 1") },
    { label: "Step 2: Give Muse your voice, not a script", free: false, text: findSection(map, (h) => h.startsWith("step 2:"), "FB Guide Step 2") },
    { label: "Step 3: Put it on a schedule", free: false, text: findSection(map, (h) => h.startsWith("step 3:"), "FB Guide Step 3") },
    { label: "Step 4: Pre-approve the system, not every post", free: false, text: findSection(map, (h) => h.startsWith("step 4:"), "FB Guide Step 4") },
    { label: "Step 5: Set your guardrails in writing", free: false, text: findSection(map, (h) => h.startsWith("step 5:"), "FB Guide Step 5") },
    { label: "Step 6: Keep one report a day", free: false, text: findSection(map, (h) => h.startsWith("step 6:"), "FB Guide Step 6") },
    { label: "Step 7: The Prompt", free: false, text: findSection(map, (h) => h.startsWith("step 7:"), "FB Guide Step 7") },
    { label: "What It Costs You", free: false, text: findSection(map, (h) => h.startsWith("what it costs you"), "FB Guide closing") },
  ];
  return chapters;
}

async function buildNodeBook() {
  const raw = await readFile(path.join(HOME, "workspace/abisola-books/node-book/manuscript.md"), "utf8");
  // The reader is plain text: turn the Chapter 7 comparison table's rows
  // into bullet lines BEFORE cleaning (header and separator rows are
  // dropped), and unwrap the Chapter 7 blockquote safety rule.
  const md = raw.split("\n").map((line) => {
    const t = line.trim();
    if (t.startsWith(">")) return t.replace(/^>\s?/, "");
    if (!/^\|.*\|$/.test(t)) return line;
    if (/^\|[\s:|-]+\|$/.test(t)) return "";
    const cells = t.slice(1, -1).split("|").map((c) => c.trim());
    if (!cells[0]) return ""; // header row: | | Home machine | VPS |
    return `- ${cells.join(" — ")}`;
  }).join("\n");
  const map = sectionMap(md);
  // v3.3 (Dec 10, 2026): third edition — Introduction
  // + 17 chapters + Conclusion + Appendices A–D + About pages. Unit labels
  // and titles mirror books.ts exactly; the source headings are
  // "Chapter N: <title>" / "Appendix X: <title>". Split (mirrors the Doors
  // front-matter model): the Introduction AND Chapter One are free, every
  // later unit is paid.
  const titles = [
    "What a Node Is — and Why Networks Pay Regular People to Run Them",
    "Where the Yield Actually Comes From",
    "How Much Crypto Does It Take to Pay Your Rent?",
    "The Master Comparison — Every Paying Route, Side by Side",
    "Algorand — The Beginner's Node",
    "Ethereum — The Validator and the Easier Doors In",
    "Avalanche — A Real Commitment",
    "Zcash and Bitcoin — Earning Through Mining",
    "Coins That Pay You for Holding Them — Staking, Plain and Simple",
    "Staking Stocks That Pay You in Crypto — and the Ones That Only Sound Like They Do",
    "Masternodes and Decentralized Infrastructure — Getting Paid to Be the Plumbing",
    "Home Machine or Rented Server?",
    "Wallets, Keys, and Protecting Your Money",
    "Turning Crypto Rewards Into Rent Money",
    "Risks, Scams, and Honest Math",
    "Taxes and Tracking Your Rewards",
    "Your First 30 Days — An Action Plan",
  ];
  const chapters = [
    { label: "Introduction", title: "Make Your Crypto Work for You", free: true, text: findSection(map, (h) => h.startsWith("introduction"), "Node Book Introduction") },
    ...titles.map((title, i) => ({
      label: `Chapter ${NUM[i]}`,
      title,
      free: i === 0,
      text: findSection(map, (h) => h.startsWith(`chapter ${i + 1}:`), `Node Book Chapter ${NUM[i]}`),
    })),
    { label: "Conclusion", title: "Run the Node. Earn the Reward. Keep Your Eyes Open.", free: false, text: findSection(map, (h) => h.startsWith("conclusion"), "Node Book Conclusion") },
    { label: "Appendix A", title: "The Rent-Money Worksheet", free: false, text: findSection(map, (h) => h.startsWith("appendix a:"), "Node Book Appendix A") },
    { label: "Appendix B", title: "Node Setup and Maintenance Checklist", free: false, text: findSection(map, (h) => h.startsWith("appendix b:"), "Node Book Appendix B") },
    { label: "Appendix C", title: "Official Websites and Useful Tools", free: false, text: findSection(map, (h) => h.startsWith("appendix c:"), "Node Book Appendix C") },
    { label: "Appendix D", title: "Glossary", free: false, text: findSection(map, (h) => h.startsWith("appendix d:"), "Node Book Appendix D") },
    { label: "About the Author", free: false, text: findSection(map, (h) => h === "about the author", "Node Book About the Author") },
    { label: "About Crypto Yuntie", free: false, text: findSection(map, (h) => h === "about crypto yuntie", "Node Book About Crypto Yuntie") },
  ];
  // The author's Disclaimer is front matter in the manuscript (its own
  // section before the Introduction). It rides at the very top of the free
  // Introduction's served text so EVERY reader — free, anonymous, or
  // owner — sees it before the book begins.
  const disclaimer = findSection(map, (h) => h === "disclaimer", "Node Book Disclaimer");
  if (chapters[0].text) {
    chapters[0] = { ...chapters[0], text: `${disclaimer}\n\n${chapters[0].text}` };
  }
  return chapters;
}

// The node book's units are built once and served under BOTH title ids
// (title experiment, Dec 10, 2026): "nodebook" ("AI TOOK THE JOB.
// CRYPTO PAYS THE RENT!") and "nodebook2" ("COINS THAT PAY RENT
// MONEY!") carry the identical 25 units; only the catalog entry and
// the Stripe item differ, so per-title sales stay distinguishable.
const nodeBookChapters = await buildNodeBook();

const content = {
  doors1: { chapters: await buildDoors() },
  trust: { chapters: await buildTrust() },
  quietlyready: { chapters: await buildQuietlyReady() },
  fbguide: { chapters: await buildFbGuide() },
  nodebook: { chapters: nodeBookChapters },
  nodebook2: { chapters: nodeBookChapters },
};

for (const [id, book] of Object.entries(content)) {
  const withText = book.chapters.filter((c) => c.text).length;
  const words = book.chapters.reduce((a, c) => a + (c.text ? c.text.split(/\s+/).length : 0), 0);
  console.log(`[content] ${id}: ${book.chapters.length} chapters, ${withText} with text, ~${words} words`);
}

const out = `// GENERATED by scripts/build-content.mjs — do not edit by hand.
// Server-bundle-only chapter text (never imported by the client).
export interface ChapterContent { label: string; title?: string; free: boolean; text: string | null }
export const CONTENT: Record<string, { chapters: ChapterContent[] }> = ${JSON.stringify(content, null, 1)};
`;
await writeFile(path.join(root, "server/src/content-data.ts"), out);
console.log("[content] wrote server/src/content-data.ts");
