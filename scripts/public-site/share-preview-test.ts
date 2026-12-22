/** A shared link to DearPolicy shows a large preview: the logo and one line on the page colour (app/opengraph-image.png,
 * app/twitter-image.png, 1200 x 630, with alt text), the landing page's title and description, and robots.txt lets
 * link-preview crawlers fetch the image. Pure: reads files only.
 *   npm run public-site:share-preview-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import robots from "@/app/robots";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log("  ok  " + name); };
const size = (f: string) => { const b = readFileSync(f); return { png: b.subarray(1, 4).toString() === "PNG", w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

t("the preview image is a 1200 x 630 PNG for both Open Graph and X, with alt text", () => {
  for (const f of ["app/opengraph-image.png", "app/twitter-image.png"]) assert.deepEqual(size(f), { png: true, w: 1200, h: 630 }, f);
  for (const f of ["app/opengraph-image.alt.txt", "app/twitter-image.alt.txt"]) assert.match(readFileSync(f, "utf8"), /^DearPolicy: know what your insurance actually covers$/);
});
t("the landing page shares its own title and description as a large card; every page gets the large card", () => {
  // Read as source: the pages import stylesheets, which a script cannot load.
  const landing = readFileSync("app/welcome/page.tsx", "utf8"), root = readFileSync("app/layout.tsx", "utf8");
  assert.match(landing, /twitter: \{ card: "summary_large_image", title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION \}/);
  assert.match(landing, /openGraph: \{ title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION/);
  assert.match(root, /twitter: \{ card: "summary_large_image" \}/);
});
t("link-preview crawlers may fetch the image; household pages stay out", () => {
  const rules = [robots().rules].flat();
  const allow = rules.flatMap((r) => [r.allow ?? []].flat());
  for (const p of ["/opengraph-image.png", "/twitter-image.png"]) assert.ok(allow.includes(p), p);
  assert.deepEqual(rules.flatMap((r) => [r.disallow ?? []].flat()), ["/"]);
});
console.log(`share preview: ${passed} passed`);
