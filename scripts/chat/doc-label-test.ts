/**
 * Chat answers name an upload by its title, as its Documents card does, never by its file name. Uploads sharing a title
 * are told apart by start date, letter or statement, photo or PDF, then upload day. And a figure quoted from an earlier
 * upload is cited as such, so the gate keeps it where the sentence says "earlier" ("Was my 2025 premium S$1,962?" was
 * answered "I've left out an amount"). Scripted (pure functions); the whole answers are pinned by r10:messy-docs-test.
 *   node --import tsx scripts/chat/doc-label-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { docLabel, letterHeading } from "@/lib/chat/document-questions";
import { citeAnswerLines, type Provenance } from "@/lib/chat/answer-verification";
import { distinctLabels } from "@/lib/chat/registry-answers";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; void name; };
type D = Parameters<typeof docLabel>[0];
const doc = (id: string, over: Partial<D>): D => ({ id, title: "Plan A", file: id + ".pdf", effective: null, created: "2026-03-02 10:00:00+00", role: "policy_schedule", ...over });
const noFile = (s: string) => assert.doesNotMatch(s, /\.(?:pdf|jpe?g|png)\b|scan_|IMG_/i, s);

t("a title no other upload has is the name", () => {
  const a = doc("a", { file: "scan_0042.pdf" });
  assert.equal(docLabel(a, [a, doc("b", { title: "Plan B" })]), "“Plan A”");
});
t("same title: the policy's start date, then photo or PDF, then the upload day", () => {
  const y25 = doc("y25", { effective: "2025-04-01", file: "IMG_1.jpg" }), y26 = doc("y26", { effective: "2026-04-01" }), photo26 = doc("p26", { effective: "2026-04-01", file: "IMG_2.jpg" });
  const all = [y25, y26, photo26];
  assert.equal(docLabel(y25, all), "“Plan A” starting 1 Apr 2025");
  assert.equal(docLabel(y26, all), "the PDF of “Plan A” starting 1 Apr 2026");
  assert.equal(docLabel(photo26, all), "the photo of “Plan A” starting 1 Apr 2026");
  const d1 = doc("d1", { created: "2026-03-01 09:00:00+00" }), d2 = doc("d2", { created: "2026-03-05 09:00:00+00" }), d3 = doc("d3", { created: "2026-03-05 11:00:00+00" });
  assert.equal(docLabel(d1, [d1, d2, d3]), "“Plan A” uploaded 1 Mar 2026");
  assert.equal(docLabel(d3, [d1, d2, d3]), "“Plan A” uploaded 5 Mar 2026 (upload 2 of 2 that day)");
  assert.equal(docLabel(d2, [d2, d3]), "“Plan A” (upload 1 of 2)");
  for (const d of [...all, d1, d2, d3]) noFile(docLabel(d, [...all, d1, d2, d3]));
});
t("two certificates of one plan, same day and format: their policy numbers' endings tell them apart", () => {
  const a = doc("a", { number: "SYN-CI-91301" }), b = doc("b", { number: "SYN-CI-91302" });
  assert.equal(docLabel(a, [a, b]), "“Plan A” (ending 1301)");
  assert.equal(docLabel(b, [a, b]), "“Plan A” (ending 1302)");
  const c = doc("c", { number: "SYN-CI-91301", file: "IMG_3.jpg" });
  assert.equal(docLabel(c, [a, b, c]), "the photo of “Plan A”");
  assert.equal(docLabel(a, [a, b, c]), "the PDF of “Plan A” (ending 1301)");
});
t("a letter, claim decision or statement titled with its plan's name says what it is", () => {
  const pol = doc("pol", {}), letter = doc("let", { role: "insurer_letter" }), stmt = doc("st", { role: "annual_statement" });
  const all = [pol, letter, stmt];
  assert.equal(docLabel(letter, all), "the letter about “Plan A”");
  assert.equal(docLabel(stmt, all), "the statement about “Plan A”");
  assert.equal(docLabel(pol, all), "“Plan A”");
});
t("a figure quoted from an earlier upload is cited as earlier; others are not", () => {
  const target: Provenance = {};
  citeAnswerLines(target, ["It prints S$1,962 on that earlier upload (page 1)."], [{ policyId: "old", pageStart: 1 }, { policyId: "new", pageStart: 2 }], null, new Set(["old"]));
  citeAnswerLines(target, ["The current one prints S$2,184."], [{ policyId: "new", pageStart: 2 }], null, new Set(["old"]));
  const hints = target.sourceHints ?? [];
  assert.ok(hints.some((h) => h.policyId === "old" && h.presentedAsSuperseded), JSON.stringify(hints));
  const plain: Provenance = {};
  citeAnswerLines(plain, ["That earlier upload prints S$1,962."], [{ policyId: "old", pageStart: 1 }], null, new Set(["old"]));
  assert.ok((plain.sourceHints ?? []).length && (plain.sourceHints ?? []).every((h) => h.presentedAsSuperseded), JSON.stringify(plain.sourceHints));
  assert.ok(hints.filter((h) => h.policyId === "new").every((h) => !h.presentedAsSuperseded), JSON.stringify(hints));
});
t("a letter says what it is by its own printed heading, never its insurer's name or a greeting", () => {
  const d = { insurer: "Orchid Life Insurance Berhad", product: "Orchid Whole Life Protector" };
  assert.equal(letterHeading("Orchid Life Insurance Berhad (Singapore Branch)\nPolicy Services\n\nCONFIRMATION OF REINSTATEMENT\nDate: 8 January 2026", d), "Confirmation of reinstatement");
  assert.equal(letterHeading("ORCHID LIFE INSURANCE BERHAD\nORCHID WHOLE LIFE\nNOTICE OF LAPSE\n", d), "Notice of lapse");
  assert.equal(letterHeading("Dear Sir,\nYour premium is due.\nS$1,140.00", d), null);
  assert.equal(letterHeading("PRIVATE AND CONFIDENTIAL\nDEAR MADAM\nPolicy 12345", d), null);
  // an addressee, an address or a company printed in capitals above the heading is never taken for it (TE2 #917 D1)
  assert.equal(letterHeading("PRIVATE AND CONFIDENTIAL\nMR TAN AH KOW\nBLK 123 ANG MO KIO AVE 3\nCONFIRMATION OF REINSTATEMENT", d), "Confirmation of reinstatement");
  assert.equal(letterHeading("MADAM ONG BEE LIAN\nTAMPINES STREET\nDear Madam\nPREMIUM DUE REMINDER", d), "Premium due reminder");
  assert.equal(letterHeading("MR AND MRS TAN\nWOODLANDS DRIVE\nANNUAL STATEMENT", d), "Annual statement");
  assert.equal(letterHeading("ORCHID LIFE\nCustomer Service\nNOTICE OF LAPSE", { insurer: null, product: null }), "Notice of lapse");
  assert.equal(letterHeading("RE: CLAIM DECISION FOR HOSPITALISATION\nDear Sir", d), "Claim decision for hospitalisation");
  assert.equal(letterHeading("MR LIM NOTICE\nJURONG WEST\nhello", d), null, "an honorific line never counts, whatever word it holds");
});
t("policy-set answers (newest document, page counts, documents on file) never print a file name", () => {
  const src = readFileSync("lib/chat/registry-answers.ts", "utf8");
  // .file is read once to load it and once as an internal grouping key, never into answer text.
  const uses = [...src.matchAll(/\b\w+(?:\(ds\))?\.file\b/g)].map((m) => src.slice(src.lastIndexOf("\n", m.index!) + 1, src.indexOf("\n", m.index!)).trim());
  assert.match(src, /const describe = \(d: Doc\) => \{\n  const role = /, "describe leaves out a kind the title already ends with");
  assert.ok(uses.every((l) => /^const policyKey = |r\.file \?\? "Document"/.test(l)), uses.join("\n"));
});
t("newest/oldest lists: same-titled documents of the same date stay two lines, told apart (TE2 #922 D1)", () => {
  const r = (id: string, number: string | null, created: string) => ({ id, number, created });
  const base = () => "RenewCI certificate";
  const byNumber = distinctLabels([r("a", "SYN-92101", "2026-01-02"), r("b", "SYN-92102", "2026-01-03")], base);
  assert.deepEqual([byNumber.get("a"), byNumber.get("b")], ["RenewCI certificate (ending 2101)", "RenewCI certificate (ending 2102)"]);
  // The same policy number (or none) on both: their upload order.
  const byOrder = distinctLabels([r("y", "SYN-92104", "2025-06-09"), r("x", "SYN-92104", "2025-06-02"), r("z", null, "2025-06-10")], base);
  assert.deepEqual([byOrder.get("x"), byOrder.get("y"), byOrder.get("z")], ["RenewCI certificate (upload 1 of 3)", "RenewCI certificate (upload 2 of 3)", "RenewCI certificate (upload 3 of 3)"]);
  // A label only one document has is left as it is.
  const alone = distinctLabels([r("a", "SYN-92101", "2026-01-02"), r("b", "SYN-92102", "2026-01-03")], (d) => d.id === "a" ? "Plan A" : "Plan B");
  assert.deepEqual([alone.get("a"), alone.get("b")], ["Plan A", "Plan B"]);
  const src = readFileSync("lib/chat/registry-answers.ts", "utf8");
  assert.match(src, /const labels = distinctLabels\(dated, /, "the newest/oldest document answer tells same labels apart");
  assert.match(src, /const titles = distinctLabels\(ps\.map\(\(x\) => x\.d\), /, "the newest/oldest policy answer tells same titles apart");
});
console.log(`doc labels: ${passed} passed, 0 failed`);
