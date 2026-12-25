/**
 * TE2 round 60 #2: a wording or brochure uploaded "for Ethan" is linked to nobody (reference wording is not proof of
 * cover), and Documents and Home then asked whose it is from nothing. The person chosen at upload is now offered as the
 * one-tap answer. Pure rule plus source pins for the two places that ask.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { offersOneTapApply, uploadedFor, uploadedForName, uploadedForSomeoneElse } from "@/lib/policies/uploaded-for";

let passed = 0;
function t(name: string, fn: () => void) { fn(); passed++; console.log("  ok  " + name); }
const family = [{ id: "k", display_name: "Kelvin Wong" }, { id: "e", display_name: "Ethan Wong" }];

t("the person chosen at upload is offered while the document is linked to nobody", () => {
  assert.equal(uploadedFor({ uploadChoice: "e", linkedIds: [] }, family)?.display_name, "Ethan Wong");
});
t("no offer once anyone is linked, for a 'Not sure' upload, or for someone no longer in the household", () => {
  assert.equal(uploadedFor({ uploadChoice: "e", linkedIds: ["k"] }, family), null);
  assert.equal(uploadedFor({ uploadChoice: "e", linkedIds: ["e"] }, family), null);
  assert.equal(uploadedFor({ uploadChoice: null, linkedIds: [] }, family), null);
  assert.equal(uploadedFor({ uploadChoice: "gone", linkedIds: [] }, family), null);
});
t("Documents: the nobody-yet line names the upload choice and has a one-tap apply for the owner only", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /const chosen = linked \|\| !offersOneTapApply\(policy\.document_role\) \? null : uploadedFor\(/);
  assert.match(page, /uploaded for \{chosen\.display_name\}/);
  assert.match(page, /\{!readOnly && chosen && <button[^>]*onClick=\{\(\) => toggle\(chosen\)\}>Apply to \{chosen\.display_name\}<\/button>\}/);
});
t("Documents: a card that could not be read says whom it was uploaded for, never while it is read or once linked (TE2 round 152 #1)", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /\{!processing && policy\.processing_status === "failed" && uploadedForName\(policy, family\) && <p[^>]*data-testid="document-uploaded-for"><b>Uploaded for<\/b> \{uploadedForName\(policy, family\)\}<\/p>\}/);
  assert.equal(uploadedForName({ upload_choice: "e", linked_people: [] }, family), "Ethan Wong");
  assert.equal(uploadedForName({ upload_choice: "e", linked_people: [{ id: "k" }] }, family), null);
  assert.equal(uploadedForName({ upload_choice: null, linked_people: [] }, family), null);
});
t("Home: the uploaded-for person is listed first, as the primary button", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /const people=chosen\?\[chosen,\.\.\.data\.family\.filter\(m=>m\.id!==chosen\.id\)\]:data\.family;/);
  assert.match(home, /className=\{`button \$\{m\.id===chosen\?\.id\?"primary":"secondary"\}`\}/);
  assert.match(home, /const detail=\[unclaimedRowDetail\(documentCardTitle\(doc\),shownInsurer\(doc\.insurer\),doc\.document_role\),chosen&&`Uploaded for \$\{chosen\.display_name\}`\]/);
  const route = readFileSync("app/api/dashboard/route.ts", "utf8");
  assert.match(route, /->>'member'`:"NULL"\} AS upload_choice,/);
});
t("Home: a nameless locked PDF on another person's Home says whom it was uploaded for (TE2 round 90 #4)", () => {
  const fam = [{ id: "m1", display_name: "Marcus" }, { id: "j1", display_name: "Joanne " }];
  assert.equal(uploadedForSomeoneElse({ upload_choice: "j1" }, fam, "m1"), "Joanne");
  assert.equal(uploadedForSomeoneElse({ upload_choice: "j1" }, fam, "j1"), null, "on her own Home it is hers: no name");
  assert.equal(uploadedForSomeoneElse({ upload_choice: "j1", linked_people: [{ id: "m1" }] }, fam, "m1"), null, "linked: the choice is not used");
  assert.equal(uploadedForSomeoneElse({ upload_choice: "gone" }, fam, "m1"), null, "a choice naming nobody in the household");
  assert.equal(uploadedForSomeoneElse({ upload_choice: null }, fam, "m1"), null);
  const att = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(att, /const lockedFor = locked\.length === 1 \? uploadedForName\(locked\[0\], family\) : null;/);
  // TE2 round 125 #1: on her own Home too, a nameless locked PDF says whom it was uploaded for.
  assert.equal(uploadedForName({ upload_choice: "j1" }, fam), "Joanne");
  assert.equal(uploadedForName({ upload_choice: "j1", linked_people: [{ id: "m1" }] }, fam), null, "linked: the choice is not used");
  assert.equal(uploadedForName({ upload_choice: "gone" }, fam), null);
  assert.match(att, /`One PDF\$\{lockedFor \? ` uploaded for \$\{lockedFor\}` : ""\} needs its password`/);
  // TE2 round 128 #4: a nameless document that couldn't be read says whom it was uploaded for too, not "your documents".
  assert.match(att, /const failedFor = failed\.length === 1 \? uploadedForName\(failed\[0\], family\) : null;/);
  assert.match(att, /failedFor \? `One document uploaded for \$\{failedFor\} couldn’t be read` : `One of \$\{canManage/);
});
t("a brochure or a benefit illustration gets no one-tap apply on Documents (TE2 round 140 #4); a wording still does", () => {
  assert.equal(offersOneTapApply("brochure"), false);
  assert.equal(offersOneTapApply("policy_illustration"), false);
  for (const role of ["policy_wording", "product_summary", "benefit_guide", null]) assert.equal(offersOneTapApply(role), true, String(role));
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /const chosen = linked \|\| !offersOneTapApply\(policy\.document_role\) \? null : uploadedFor\(/);
});
console.log(`uploaded for: ${passed} passed`);
