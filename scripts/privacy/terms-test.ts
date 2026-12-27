/**
 * The beta terms of use (app/terms/page.tsx): public, static, published only with the privacy notice, saying the
 * not-advice line, that the insurer decides claims, that uploads stay the household's, how to delete the account and that
 * there is no warranty, with unresolved legal passages left To confirm. Links (footer, sign-up, sign-in), robots and the
 * sitemap show them only once published, and Contact only once its address is set. Pure: reads source files only.
 *   npm run privacy:terms-test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/notice-status";
import { CONTACT_EMAIL } from "@/lib/public-site/contact";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

let passed = 0; const failed: string[] = [];
const t = (name: string, fn: () => void) => { try { fn(); passed++; console.log("  ok  " + name); } catch (e) { failed.push(name); console.error("  FAIL " + name + ": " + (e instanceof Error ? e.message.split("\n")[0] : String(e))); } };
const page = readFileSync("app/terms/page.tsx", "utf8");
const shell = readFileSync("components/public/PublicShell.tsx", "utf8");

t("readable before signing in, static, on the privacy notice's switch", () => {
  assert.match(readFileSync("middleware.ts", "utf8"), /OPEN_PATHS = new Set\(\[[^\]]*"\/terms"/);
  assert.doesNotMatch(page, /from "@\/lib\/(?:db|supabase|household|auth)|fetch\(|process\.env/);
  assert.match(page, /if \(!privacyNoticeVisible\(\)\) notFound\(\);/);
});
t("promises only controls the app has: the owner decides who joins (no per-member view setting), deleting is the household", () => {
  assert.doesNotMatch(page, /what they can see/);
  assert.match(page, /<h2>Deleting your household<\/h2>/);
});
t("says what a household needs: not advice, the insurer decides, uploads stay theirs, deleting, no warranty", () => {
  for (const w of [/It is not financial advice\./, /It does not decide claims\.<\/strong> Your insurer decides what is paid/, /What you upload stays yours/, /household owner can delete the whole household from the app/, /<ToConfirm>how to ask us to close it/, /without any promise that it is complete, error-free or always available/]) assert.match(page, w, String(w));
});
t("confirmed operator and contact are exact; unresolved legal terms stay To confirm and unpublished", () => {
  assert.match(page, /DearPolicy is run by DearPolicy Pte Ltd, based in Singapore\./);
  assert.match(page, /href="mailto:Hello@dearpolicy\.com">Hello@dearpolicy\.com<\/a>/);
  assert.equal((page.match(/<ToConfirm>/g) ?? []).length, 5);
  for (const w of [/<ToConfirm>the date these terms are published/, /<ToConfirm>how to ask us to close it/, /<ToConfirm>the limit on our liability/, /<ToConfirm>which law governs these terms/, /<ToConfirm>how we tell you about a change to these terms/]) assert.match(page, w, String(w));
  assert.equal(PRIVACY_NOTICE_FINAL, false);
});
t("linked from the footer, sign-up and sign-in only once published; Contact only with its address", () => {
  assert.match(shell, /\{PRIVACY_NOTICE_FINAL && <>[\s\S]{0,300}href="\/privacy"[\s\S]{0,200}href="\/terms"[\s\S]{0,120}\{CONTACT_EMAIL && <>[\s\S]{0,200}mailto:\$\{CONTACT_EMAIL\}/);
  assert.match(readFileSync("app/signup/signup-view.tsx", "utf8"), /\{PRIVACY_NOTICE_FINAL \? \([\s\S]{0,200}href="\/terms"/);
  assert.match(readFileSync("app/login/page.tsx", "utf8"), /\{PRIVACY_NOTICE_FINAL \? \([\s\S]{0,200}href="\/terms"/);
  if (!PRIVACY_NOTICE_FINAL) assert.equal(CONTACT_EMAIL === null || typeof CONTACT_EMAIL === "string", true);
});
t("search engines see them only once published", () => {
  const allow = robots().rules;
  const allowed = (Array.isArray(allow) ? allow : [allow]).flatMap((r) => [r.allow ?? []].flat());
  const mapped = sitemap().map((e) => e.url);
  for (const path of ["/privacy", "/terms"]) {
    assert.equal(allowed.includes(path), PRIVACY_NOTICE_FINAL, `robots ${path}`);
    assert.equal(mapped.some((u) => new URL(u).pathname === path), PRIVACY_NOTICE_FINAL, `sitemap ${path}`);
  }
});

t("signed out, terms opens like privacy: no app navigation, no household line, its own tab title", () => {
  const appShell = readFileSync("components/AppShell.tsx", "utf8");
  assert.match(appShell, /NO_NAV_PATHS = new Set\(\[[^\]]*"\/terms"/);
  assert.match(appShell, /SIGNED_OUT_PATHS = new Set\(\[[^\]]*"\/terms"/);
  assert.match(appShell, /"\/terms": "Terms of use"/);
  assert.doesNotMatch(page, /available\.\n\s*<ToConfirm>/);
});

console.log(`terms: ${passed} passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) process.exit(1);
