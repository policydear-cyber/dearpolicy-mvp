// "Not in my family" can be taken back after its notice has gone: the document card lists the names with Undo, and
// Coverage sends a name that is already in the family to that card instead of asking to add them again (TE2
// new-household round 24). Run: npm run family:undo-not-family-test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { sameNameInFamily } from "../../lib/family/same-name";
import { BenefitTableCoverage, type BenefitTableData } from "../../components/benefit-table-coverage";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };

ok("same name: spacing and case aside, never a part of a name", () => {
  assert.equal(sameNameInFamily("Ong  Bee Lian ", ["Tan Ah Kow", "ong bee lian"]), true);
  assert.equal(sameNameInFamily("Bee Lian", ["Ong Bee Lian"]), false);
  assert.equal(sameNameInFamily("", ["Ong Bee Lian"]), false);
  assert.equal(sameNameInFamily("Someone Else", []), false);
});
ok("API: each document lists the dismissed names it still prints, and only when the table exists", () => {
  const route = readFileSync("app/api/policies/route.ts", "utf8");
  assert.match(route, /FROM policy_name_dismissals nd WHERE nd\.policy_id=p\.id AND nd\.account_id=p\.account_id/);
  assert.match(route, /EXISTS\(SELECT 1 FROM policy_detected_people pd WHERE pd\.policy_id=p\.id AND pd\.account_id=p\.account_id AND \$\{nameKeySql\("pd\.detected_name"\)\}=nd\.name_key\)/);
  assert.match(route, /: "'\[\]'::json"\} AS dismissed_names/);
});
ok("Documents: the line with Undo for the owner only; Undo takes the answer back through the same route", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  const line = page.slice(page.indexOf('data-testid="not-family-names"') - 80, page.indexOf("</p>}", page.indexOf('data-testid="not-family-names"')));
  assert.match(line, /canManage && <>/);
  assert.match(line, /putBackName\(policy\.id, name\)/);
  const put = page.slice(page.indexOf("async function putBackName"), page.indexOf("async function undoMarkNotFamily"));
  assert.match(put, /postNotFamily\(policyId, detectedName, false\)/);
  assert.match(put, /await refreshAfterChange\(\)/);
});
ok("Coverage: a family name marked not in the family is sent to its document, not asked to be added again", () => {
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(card, /sameNameInFamily\(c\.person,data\.people\.map\(p=>p\.name\)\)/);
  assert.match(card, /const docHref=\(source:Source\|null\|undefined\)=>source\?\.documentId\?`\/policies#doc-\$\{encodeURIComponent\(source\.documentId\)\}`:"\/policies";/);
  assert.match(card, /change who it covers on <Link className="text-link" href=\{docHref\(c\.source\)\}>Documents<\/Link>/);
  assert.match(card, /On this document, but not counted for anyone in your family\. \{canUpload\?/);
  assert.match(card, /The household owner can change who it covers on Documents\./);
});
ok("Coverage: a name no one has chosen for is an open question, not \"Not in your family\" (TE2 round 44 #2)", () => {
  const src = (documentId: string) => ({ documentId, document: "Certificate", page: 1, excerpt: "" });
  const data = { enabled: true, people: [], documents: [], illustrationCovers: [], unlinkedSections: [],
    unmatchedCovers: [{ person: "Priya Das", product: "Group Hospital", cover: "Group Hospital", plan: null, source: src("d1") },
      { person: "Chris Stranger", product: "Group Hospital", cover: "Group Hospital", plan: null, source: src("d2"), notFamily: true }] } as unknown as BenefitTableData;
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data })).replace(/<!-- -->/g, "");
  const li = (name: string) => html.slice(html.indexOf(`<strong>${name}</strong>`), html.indexOf("</li>", html.indexOf(`<strong>${name}</strong>`)));
  assert.match(li("Priya Das"), /Not linked to anyone in your family yet\. <a class="text-link" href="\/policies#doc-d1">Choose who this is on Documents<\/a>\./);
  assert.doesNotMatch(li("Priya Das"), /Not in your family|Account settings/);
  assert.match(li("Chris Stranger"), /Not in your family\. <a class="text-link" href="\/policies#doc-d2">Undo on Documents<\/a>\./);
  assert.doesNotMatch(html, /Account settings/);
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(card, /<>Not linked to anyone in your family yet\. The household owner can choose who this is\.<\/>/);
  assert.match(readFileSync("lib/benefit-table/assemble.ts", "utf8"), /if \(record === "nobody"\) \{ unmatched\.push\(\{ \.\.\.c, notFamily: true \}\); continue; \}/);
});
