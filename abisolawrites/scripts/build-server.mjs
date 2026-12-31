// Bundles the Express server to a single dist/server.js with esbuild (node).
import { build } from "esbuild";
import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))); // repo root
const dist = path.join(root, "dist");

await build({
  entryPoints: [path.join(root, "server/src/index.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "esm", // package.json has "type": "module", so dist/server.js runs as ESM
  outfile: path.join(dist, "server.js"),
  sourcemap: true,
  logLevel: "info",
  // Bundled CJS deps (e.g. express's `depd`) call require("path") etc. at
  // module load; in ESM output there is no global require, so provide one.
  banner: {
    js: `import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);`,
  },
});

// Paid PDF downloads (Dec 15, 2026): the Zuri Kids coloring-book PDFs
// live in server/assets/ and are copied NEXT TO the bundled server
// (dist/downloads/) — never into dist/client/, which express.static
// serves publicly. The download route streams them only to signed-in
// owners. The Dockerfile copies all of dist/, so they ship with the
// deploy exactly like the bundle itself.
const downloadsDir = path.join(dist, "downloads");
await mkdir(downloadsDir, { recursive: true });
for (const name of ["zuri-kids-coloring-book-1.pdf", "zuri-kids-coloring-book-2.pdf", "kitchen-cabinet-remedies.pdf"]) {
  await cp(path.join(root, "server", "assets", name), path.join(downloadsDir, name));
}

// Doodle Club outline coloring pages (Dec 31, 2026): line art extracted
// from the Zuri Kids coloring-book PDF into server/assets/doodle/,
// copied beside the PDFs (dist/downloads/doodle/) for the same reason —
// GET /api/doodle/pages/:name streams them to verified subscribers
// only; they must never land in dist/client/.
const doodleDir = path.join(downloadsDir, "doodle");
await mkdir(doodleDir, { recursive: true });
for (const name of ["sea-otters.jpg", "otter-pup.jpg", "letter-a-alligator.jpg", "elephant.jpg", "sea-turtle.jpg", "zuri-waving.jpg"]) {
  await cp(path.join(root, "server", "assets", "doodle", name), path.join(doodleDir, name));
}

console.log("[build:server] dist/server.js ready");
