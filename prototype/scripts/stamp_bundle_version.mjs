// Post-build cache-buster for the verbatim game bundle.
//
// prototype/public/assets/index-mp2-actors.js is a FIXED-NAME bundle (the
// verbatim original game with additive mp hooks), and vercel.json serves
// /assets/* as "max-age=31536000, immutable". Immutable is exactly right for
// real content-hashed files — but this name never changes between deploys, so
// a browser that fetched the bundle BEFORE a hook was added keeps it for a
// YEAR: window.__2d5.makeWeb silently missing, ghost webs never drawn, no
// amount of redeploying helps. (This was the "still can't see the web" bug.)
//
// Fix: stamp the HTML's script URL with the bundle's content hash. index.html
// is max-age=0 must-revalidate, so every load re-reads it; the moment the
// bundle content changes, the URL changes and every browser fetches it fresh.
// Unchanged bundle -> same URL -> still served from the immutable cache.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const BUNDLE = "assets/index-mp2-actors.js";
const htmlPath = new URL("../dist/index.html", import.meta.url);
const bundlePath = new URL("../dist/" + BUNDLE, import.meta.url);

const html = await readFile(htmlPath, "utf8");
const bundle = await readFile(bundlePath);
const v = createHash("sha256").update(bundle).digest("hex").slice(0, 10);

const plain = new RegExp(`(["'])((?:\\./)?${BUNDLE.replace(/\./g, "\\.")})(?:\\?v=[0-9a-f]+)?(["'])`, "g");
let hits = 0;
const out = html.replace(plain, (m, pre, path, post) => {
  hits++;
  return `${pre}${path}?v=${v}${post}`;
});

if (!hits) {
  console.error(`[stamp] ${BUNDLE} not referenced in dist/index.html — nothing stamped`);
  process.exit(1);
}
await writeFile(htmlPath, out, "utf8");
console.log(`[stamp] ${BUNDLE} -> ?v=${v} (${hits} reference${hits === 1 ? "" : "s"} stamped)`);
