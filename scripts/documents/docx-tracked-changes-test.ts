/** Word files: words the page does not state are not read. A tracked deletion, text moved away, hidden text and text
 * struck through were read beside what is in force, so "Sum assured: S$50,000 S$80,000" carried a cancelled amount.
 * Made-up documents, any insurer and currency. [scripted] */
import assert from "node:assert/strict";
import { docxMarginLines, docxXmlToPageLines } from "../../lib/documents/formats";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
// Runs of spaces left where words were taken out are not the subject here: each line is compared with single spaces.
const lines = (body: string) => docxXmlToPageLines(`<w:document ${W}><w:body>${body}</w:body></w:document>`).flat().map((line) => line.replace(/ +/g, " ").replace(/ +$/, ""));
const r = (text: string, settings = "") => `<w:r>${settings ? `<w:rPr>${settings}</w:rPr>` : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (...runs: string[]) => `<w:p>${runs.join("")}</w:p>`;
const del = (text: string) => `<w:del w:id="1" w:author="A" w:date="2026-01-01T00:00:00Z"><w:r><w:delText xml:space="preserve">${text}</w:delText></w:r></w:del>`;
const ins = (text: string) => `<w:ins w:id="2" w:author="A" w:date="2026-01-01T00:00:00Z">${r(text)}</w:ins>`;
const row = (...cells: string[]) => `<w:tr>${cells.map((c) => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`;

test("T1 a tracked change: the deleted amount is not read, the inserted one is", () => {
  assert.deepEqual(lines(p(r("Sum assured: "), del("S$50,000"), ins("S$80,000"))), ["Sum assured: S$80,000"]);
});
test("T2 text moved by a tracked change is read at its new place only", () => {
  const got = lines(p(r("Excess: "), `<w:moveFromRangeStart w:id="5" w:name="move1"/><w:moveFrom w:id="3" w:author="A">${r("€500")}</w:moveFrom><w:moveFromRangeEnd w:id="5"/>`) + p(r("Excess per claim: "), `<w:moveTo w:id="4" w:author="A">${r("€500")}</w:moveTo>`));
  assert.deepEqual(got, ["Excess:", "Excess per claim: €500"]);
});
test("T3 hidden text is not read", () => {
  assert.deepEqual(lines(p(r("Insured: Mere Tane"), r(" DRAFT NZ$999,999", "<w:vanish/>"))), ["Insured: Mere Tane"]);
});
test("T4 struck-through text is not read, single or double line", () => {
  assert.deepEqual(lines(p(r("Annual premium: "), r("RM1,200", "<w:strike/>"), r(" RM1,450"))), ["Annual premium: RM1,450"]);
  assert.deepEqual(lines(p(r("Annual limit: "), r("US$10,000 ", '<w:b/><w:dstrike w:val="true"/>'), r("US$25,000"))), ["Annual limit: US$25,000"]);
});
test("T5 a strike or hidden setting switched off keeps the words", () => {
  for (const off of ['<w:strike w:val="0"/>', '<w:strike w:val="false"/>', '<w:vanish w:val="0"/>', '<w:dstrike w:val="off"/>'])
    assert.deepEqual(lines(p(r("Death benefit: "), r("£100,000", off))), ["Death benefit: £100,000"], off);
});
test("T6 text that WAS struck before a tracked formatting change, and is not now, is read", () => {
  assert.deepEqual(lines(p(r("Hospital cash: "), r("A$200 per day", '<w:rPrChange w:id="7" w:author="A"><w:rPr><w:strike/></w:rPr></w:rPrChange>'))), ["Hospital cash: A$200 per day"]);
});
test("T7 a hidden or struck paragraph mark hides none of the paragraph's words", () => {
  assert.deepEqual(lines(`<w:p><w:pPr><w:rPr><w:vanish/><w:strike/></w:rPr></w:pPr>${r("Policy number: KX-88120")}</w:p>`), ["Policy number: KX-88120"]);
});
test("T8 the next run is read again after a struck or hidden one", () => {
  assert.deepEqual(lines(p(r("Mr", "<w:strike/>"), r(" / Mrs / "), r("Ms", "<w:strike/>"), r(" Siti Rahman"))), ["/ Mrs / Siti Rahman"]);
});
test("T9 a struck amount in a table leaves its cell empty: the next plan's amount stays in its own column", () => {
  const got = lines(`<w:tbl>${row(r("Benefit"), r("Plan A"), r("Plan B"))}${row(r("Dental"), r("S$500", "<w:strike/>"), r("S$900"))}${row(r("Optical"), del("S$150") + ins("S$200"), r("S$300"))}</w:tbl>`);
  assert.deepEqual(got, ["Benefit\tPlan A\tPlan B", "Dental\t\tS$900", "Optical\tS$200\tS$300"]);
});
test("T10 a page header or footer follows the same rule", () => {
  assert.deepEqual(docxMarginLines(`<w:hdr ${W}>${p(r("Policy No: "), r("OLD-1", "<w:strike/>"), r("NEW-2"), r(" internal", "<w:vanish/>"))}</w:hdr>`), ["Policy No: NEW-2"]);
});
test("T11 a document with none of these reads as before", () => {
  assert.deepEqual(lines(p(r("Sum assured: "), r("HK$800,000", "<w:b/><w:u w:val=\"single\"/>")) + p(r("Premium: HK$4,200 yearly"))), ["Sum assured: HK$800,000", "Premium: HK$4,200 yearly"]);
});

console.log(`docx tracked changes: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
