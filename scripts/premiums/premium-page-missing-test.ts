/** A schedule whose page on file points to its premium on a page that is not on file says which page to bring (TE2 round 73
 * #2: "Premium and payment details: see page 3" and "Page 1 of 3", only page 1 uploaded, was told only that no premium was
 * found). Pure; no database or model.
 *   npm run -s premiums:premium-page-missing-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { missingPageParts, partialCopy, partialCopyParts, premiumOnMissingPage } from "../../lib/policies/premium-page-missing";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = (n: number, text: string) => ({ page_number: n, text });
const P1 = "HOME PLUS SCHEDULE\nPolicy no. HP-20019\nBuilding sum insured: AED 1,200,000\nPremium and payment details: see page 3\nPage 1 of 3";

test("PM1 a premium pointed to a page not on file names that page", () => {
  assert.equal(premiumOnMissingPage([page(1, P1)]), 3);
  assert.equal(premiumOnMissingPage([page(1, P1), page(2, "Page 2 of 3\nExclusions")]), 3);
  assert.equal(premiumOnMissingPage([page(1, "Your premium details are on page 2.\nPage 1 of 2")]), 2);
  assert.equal(premiumOnMissingPage([page(1, "Annual premium (page 4)\nPage 1 of 4")]), 4);
});
test("PM2 never when that page is on file, with no page count, past the count, or two pages pointed to", () => {
  assert.equal(premiumOnMissingPage([page(1, P1), page(3, "Page 3 of 3\nAnnual premium AED 2,140.00")]), null);
  assert.equal(premiumOnMissingPage([page(1, "Premium and payment details: see page 3")]), null, "no Page x of N");
  assert.equal(premiumOnMissingPage([page(1, "Premium: see page 5\nPage 1 of 3")]), null, "past the count");
  assert.equal(premiumOnMissingPage([page(1, "Premium: see page 2\nPremium tax: see page 3\nPage 1 of 3")]), null, "two pages");
  assert.equal(premiumOnMissingPage([page(1, "Claims: see page 3\nPage 1 of 3")]), null, "not about the premium");
  // The stored number is the upload's position: pages 2 and 3 uploaded as a 2-page file (Critic on #1166).
  assert.equal(premiumOnMissingPage([page(1, "Page 2 of 3\nPremium details: see page 3"), page(2, "Page 3 of 3\nAnnual premium AED 2,140.00")]), null, "page 3 printed on file");
  assert.equal(premiumOnMissingPage([page(1, "Page 2 of 3\nPremium details: see page 3")]), 3, "only page 2 on file");
  // A pointer into another document.
  assert.equal(premiumOnMissingPage([page(1, "Premium waiver: see page 3 of the Policy Wording\nPage 1 of 3")]), null, "of the wording");
  assert.equal(premiumOnMissingPage([page(1, "Premium terms: see page 3 of your policy booklet\nPage 1 of 3")]), null, "of your booklet");
  assert.equal(premiumOnMissingPage([page(1, "Premium terms: see page 3 in the Product Summary\nPage 1 of 3")]), null, "in the summary");
  assert.equal(premiumOnMissingPage([page(1, "Premium: see page 3 of this schedule\nPage 1 of 3")]), 3, "of this schedule");
});
test("PM4 a copy that stops short of its own page count says which pages are on file (TE2 round 74 #5)", () => {
  assert.deepEqual(partialCopy([page(1, "HOME GUARD\nPage 1 of 2")]), { have: [1], total: 2 });
  assert.deepEqual(partialCopy([page(1, "Page 1 of 4"), page(2, "Page 3 of 4")]), { have: [1, 3], total: 4 });
  assert.deepEqual(partialCopy([page(1, "Page 2 of 3")]), { have: [2], total: 3 }, "the printed number, not the upload position");
  assert.deepEqual(partialCopyParts([{ name: "Home Guard", have: [1], total: 2 }]), ["Home Guard: no premium could be confirmed, and only page 1 of 2 is on file"]);
  assert.deepEqual(partialCopyParts([{ name: "Home Guard", have: [1, 3], total: 4 }]), ["Home Guard: no premium could be confirmed, and only pages 1 and 3 of 4 are on file"]);
});
test("PM6 the page count in other languages is a page count too (TE2 round 77 #3)", () => {
  assert.deepEqual(partialCopy([page(1, "ESCOLAR SEGURO\nPágina 1 de 3")]), { have: [1], total: 3 });
  assert.deepEqual(partialCopy([page(1, "Seite 1 von 2")]), { have: [1], total: 2 });
  assert.deepEqual(partialCopy([page(1, "Halaman 1 dari 2")]), { have: [1], total: 2 });
  assert.deepEqual(partialCopy([page(1, "Page 1 sur 2")]), { have: [1], total: 2 });
  assert.equal(partialCopy([page(1, "Página 1 de 2"), page(2, "Página 2 de 2")]), null, "every page on file");
  assert.equal(partialCopy([page(1, "Plan de 3 años, edad 1 de 3 hijos")]), null, "no page word");
  // TE2 round 78 #4.
  assert.deepEqual(partialCopy([page(1, "OKUL GÜVENCE\nSayfa 1 / 3")]), { have: [1], total: 3 });
  assert.deepEqual(partialCopy([page(1, "Strona 1 z 2")]), { have: [1], total: 2 });
  assert.deepEqual(partialCopy([page(1, "Page 1/2")]), { have: [1], total: 2 });
  assert.equal(partialCopy([page(1, "Poliçe tarihi 1/3/2026, 1 / 3 pay")]), null, "a slash with no page word");
  assert.equal(partialCopy([page(1, "Page 1/3/2026")]), null, "a date after a page word (Critic on #1190)");
  assert.equal(partialCopy([page(1, "Sayfa 1/3.2026")]), null);
  assert.deepEqual(partialCopy([page(1, "Page 1/3.")]), { have: [1], total: 3 }, "a full stop after the count still counts");
  // TE2 round 79 #4 (and the carried Finnish LOW).
  assert.deepEqual(partialCopy([page(1, "BẢO HIỂM SỨC KHỎE\nTrang 1/3")]), { have: [1], total: 3 });
  assert.deepEqual(partialCopy([page(1, "Sivu 1 / 2")]), { have: [1], total: 2 });
  assert.equal(partialCopy([page(1, "Trang bị 1/3 xe")]), null, "a word that only starts like the page word");
});
test("PM5 never when every page is on file, with no count, two different counts, or a one-page document", () => {
  assert.equal(partialCopy([page(1, "Page 1 of 2"), page(2, "Page 2 of 2")]), null);
  assert.equal(partialCopy([page(1, "Page 1 of 2\nPage 2 of 2")]), null, "both printed on one stored page");
  assert.equal(partialCopy([page(1, "HOME GUARD SCHEDULE")]), null, "no count");
  assert.equal(partialCopy([page(1, "Page 1 of 2\nAppendix page 1 of 5")]), null, "two counts");
  assert.equal(partialCopy([page(1, "Page 1 of 1")]), null);
  assert.equal(partialCopy([]), null);
});
test("PM3 the note says it plainly, and the summary uses it", () => {
  assert.deepEqual(missingPageParts([{ name: "Home Plus", page: 3 }]), ["Home Plus: its premium is printed on page 3, which is not on file"]);
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8");
  assert.match(summary, /memo\.pointedPages \?\?= premiumPointerPages\(accountId\)/);
  assert.match(summary, /const unconfirmed = missing\.filter\(\(name\) => !missingPage\.has\(name\) && !missingPart\.has\(name\)\)/);
  assert.match(summary, /memo\.pageCounts \?\?= printedPageCounts\(accountId\)/);
});

for (const f of failures) console.error("FAIL", f);
console.log(`premium page missing: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
