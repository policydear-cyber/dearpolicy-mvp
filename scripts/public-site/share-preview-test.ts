/** A shared link to DearPolicy shows a large preview: the logo and one line on the page colour (app/opengraph-image.png,
 * app/twitter-image.png, 1200 x 630, with alt text), the landing page's title and description, and robots.txt lets
 * link-preview crawlers fetch the image. Pure: reads files only.
 *   npm run public-site:share-preview-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import robots from "@/app/robots";
import { execSync } from "node:child_process";
import { SHARE_IMAGE } from "@/lib/public-site/site";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log("  ok  " + name); };
const size = (f: string) => { const b = readFileSync(f); return { png: b.subarray(1, 4).toString() === "PNG", w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

t("the preview image is a 1200 x 630 PNG for both Open Graph and X, with alt text", () => {
  for (const f of ["app/opengraph-image.png", "app/twitter-image.png"]) assert.deepEqual(size(f), { png: true, w: 1200, h: 630 }, f);
  for (const f of ["app/opengraph-image.alt.txt", "app/twitter-image.alt.txt"]) assert.equal(readFileSync(f, "utf8"), SHARE_IMAGE.alt, f);
  assert.match(SHARE_IMAGE.alt, /^DearPolicy: know what your insurance actually covers\. .*show the page they came from\.$/);
});
t("the landing page shares its own title and description as a large card; every page gets the large card", () => {
  // Read as source: the pages import stylesheets, which a script cannot load.
  const landing = readFileSync("app/welcome/page.tsx", "utf8"), root = readFileSync("app/layout.tsx", "utf8");
  assert.match(landing, /twitter: \{ card: "summary_large_image", title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION, images: \[SHARE_IMAGE\] \}/, "landing twitter");
  assert.match(landing, /openGraph: \{ title: "DearPolicy · Know what your insurance actually covers", description: SITE_DESCRIPTION/, "landing openGraph");
  assert.match(root, /twitter: \{ card: "summary_large_image" \}/);
});
t("every page that sets its own openGraph or twitter object names the picture (Next replaces the root one, image included)", () => {
  const files = execSync("git ls-files 'app/**/page.tsx' 'app/**/layout.tsx' app/layout.tsx", { encoding: "utf8" }).split("\n").filter(Boolean);
  let seen = 0;
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\b(openGraph|twitter): \{.*$/gm)) {
      if (f === "app/layout.tsx") continue; // the root: the file images apply there
      seen++;
      assert.match(m[0], /images: \[SHARE_IMAGE\]/, `${f}: ${m[1]}`);
    }
  }
  assert.ok(seen >= 4, `pages with their own share fields: ${seen}`);
  assert.equal(SHARE_IMAGE.url, "/opengraph-image.png");
});
t("link-preview crawlers may fetch the image; household pages stay out", () => {
  const rules = [robots().rules].flat();
  const allow = rules.flatMap((r) => [r.allow ?? []].flat());
  for (const p of ["/opengraph-image.png", "/twitter-image.png"]) assert.ok(allow.includes(p), p);
  assert.deepEqual(rules.flatMap((r) => [r.disallow ?? []].flat()), ["/"]);
});
console.log(`share preview: ${passed} passed`);
