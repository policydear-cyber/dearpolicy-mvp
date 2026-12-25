/** Word files: words the page does not state are not read. A tracked deletion, text moved away, hidden text and text
 * struck through were read beside what is in force, so "Sum assured: S$50,000 S$80,000" carried a cancelled amount.
 * Made-up documents, any insurer and currency. [scripted] */
import assert from "node:assert/strict";
import { docxMarginLines, docxToPages, docxUnstatedStyles, docxXmlToPageLines } from "../../lib/documents/formats";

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

// The same settings given by a named style (word/styles.xml), as a template's "Deleted", "Superseded" or "Hidden note"
// style does: the run carries only the style's name.
const style = (id: string, type: "character" | "paragraph" | "table", settings: string, extra = "", attrs = "") =>
  `<w:style w:type="${type}" w:styleId="${id}"${attrs}><w:name w:val="${id}"/>${extra}${settings ? `<w:rPr>${settings}</w:rPr>` : ""}</w:style>`;
const STYLES_XML = `<w:styles ${W}>${[
  style("Normal", "paragraph", "", "", ' w:default="1"'),
  style("Superseded", "character", "<w:strike/>"),
  style("OldFigure", "character", "<w:color w:val=\"808080\"/>", '<w:basedOn w:val="Superseded"/>'),
  style("Reinstated", "character", '<w:strike w:val="0"/>', '<w:basedOn w:val="Superseded"/>'),
  style("DoubleOut", "character", "<w:dstrike w:val=\"1\"/>"),
  style("OfficeNote", "character", "<w:vanish/>"),
  style("Strong", "character", "<w:b/>"),
  style("WithdrawnClause", "paragraph", "<w:strike/>", '<w:basedOn w:val="Normal"/>'),
  style("HiddenPara", "paragraph", "<w:vanish/>"),
  style("PlanGrid", "table", "", '<w:tblStylePr w:type="firstRow"><w:rPr><w:strike/></w:rPr></w:tblStylePr>'),
  style("LoopA", "character", "", '<w:basedOn w:val="LoopB"/>'),
  style("LoopB", "character", "", '<w:basedOn w:val="LoopA"/>'),
].join("")}</w:styles>`;
const STYLES = docxUnstatedStyles(STYLES_XML);
const styled = (body: string) => docxXmlToPageLines(`<w:document ${W}><w:body>${body}</w:body></w:document>`, STYLES).flat().map((line) => line.replace(/ +/g, " ").replace(/ +$/, ""));
const rs = (text: string, id: string, more = "") => r(text, `<w:rStyle w:val="${id}"/>${more}`);
const ps = (id: string, ...runs: string[]) => `<w:p><w:pPr><w:pStyle w:val="${id}"/></w:pPr>${runs.join("")}</w:p>`;

test("T12 words in a struck or hidden character style are not read", () => {
  assert.deepEqual(styled(p(r("Sum assured: "), rs("S$50,000 ", "Superseded"), r("S$80,000"))), ["Sum assured: S$80,000"]);
  assert.deepEqual(styled(p(r("Annual limit: "), rs("US$10,000 ", "DoubleOut"), r("US$25,000"))), ["Annual limit: US$25,000"]);
  assert.deepEqual(styled(p(r("Insured: Aroha Ngata"), rs(" DRAFT NZ$999,999", "OfficeNote"))), ["Insured: Aroha Ngata"]);
});
test("T13 a style built on a struck style is struck too, unless it switches the strike off", () => {
  assert.deepEqual(styled(p(r("Excess: "), rs("€500 ", "OldFigure"), r("€250"))), ["Excess: €250"]);
  assert.deepEqual(styled(p(r("Excess: "), rs("€500", "Reinstated"))), ["Excess: €500"]);
});
test("T14 the run's own setting wins over its style, on or off", () => {
  assert.deepEqual(styled(p(r("Death benefit: "), rs("£100,000", "Superseded", '<w:strike w:val="0"/>'))), ["Death benefit: £100,000"]);
  assert.deepEqual(styled(p(r("Death benefit: "), rs("£90,000 ", "Strong", "<w:strike/>"), r("£100,000"))), ["Death benefit: £100,000"]);
});
test("T15 a struck or hidden paragraph style takes the whole paragraph, and only that paragraph", () => {
  const got = styled(ps("WithdrawnClause", r("Maternity benefit: RM5,000 per pregnancy")) + p(r("Dental benefit: RM800 per year")) + ps("HiddenPara", r("Internal: do not issue")) + ps("Normal", r("Optical benefit: RM300 per year")));
  assert.deepEqual(got, ["Dental benefit: RM800 per year", "Optical benefit: RM300 per year"]);
});
test("T16 in a struck paragraph style, a run that switches the strike off is read", () => {
  assert.deepEqual(styled(ps("WithdrawnClause", r("Old wording "), r("Hospital cash: A$200 per day", '<w:strike w:val="0"/>'))), ["Hospital cash: A$200 per day"]);
});
test("T17 struck by both the paragraph's style and the run's style prints unstruck in Word, and is read", () => {
  assert.deepEqual(styled(ps("WithdrawnClause", r("Withdrawn: "), rs("Critical illness: S$120,000", "Superseded"))), ["Critical illness: S$120,000"]);
});
test("T18 an ordinary style, an unknown style and a style loop hide nothing", () => {
  assert.deepEqual(styled(p(rs("Policy number: ", "Strong"), rs("KX-88120", "NotInTheFile"), rs(" (renewed)", "LoopA"))), ["Policy number: KX-88120 (renewed)"]);
  assert.deepEqual(styled(ps("NotInTheFile", r("Premium: HK$4,200 yearly"))), ["Premium: HK$4,200 yearly"]);
});
test("T19 a table style's header-row strike is about some cells only, and hides no row", () => {
  const got = styled(`<w:tbl><w:tblPr><w:tblStyle w:val="PlanGrid"/></w:tblPr>${row(r("Benefit"), r("Plan A"))}${row(r("Dental"), rs("S$500 ", "Superseded") + r("S$900"))}</w:tbl>`);
  assert.deepEqual(got, ["Benefit\tPlan A", "Dental\tS$900"]);
});
test("T20 a paragraph that WAS in a struck style before a tracked change, and is not now, is read", () => {
  const body = `<w:p><w:pPr><w:pStyle w:val="Normal"/><w:pPrChange w:id="9" w:author="A"><w:pPr><w:pStyle w:val="WithdrawnClause"/></w:pPr></w:pPrChange></w:pPr>${r("Accident benefit: ¥2,000,000")}</w:p>`;
  assert.deepEqual(styled(body), ["Accident benefit: ¥2,000,000"]);
});
test("T21 a header or footer in a struck style follows the same rule, and without a styles file nothing is hidden by name", () => {
  const header = `<w:hdr ${W}>${p(r("Policy No: "), rs("OLD-1 ", "Superseded"), r("NEW-2"))}</w:hdr>`;
  assert.deepEqual(docxMarginLines(header, STYLES), ["Policy No: NEW-2"]);
  assert.deepEqual(docxMarginLines(header), ["Policy No: OLD-1 NEW-2"]);
});

// A text box sits inside a run of a paragraph, with paragraphs and runs of its own.
const box = (...paragraphs: string[]) => `<w:r><w:drawing><wps:txbx><w:txbxContent>${paragraphs.join("")}</w:txbxContent></wps:txbx></w:drawing></w:r>`;
test("T23 a struck paragraph inside a text box hides its own words only: the words after the box are read", () => {
  assert.deepEqual(styled(p(r("Insured: Kofi Mensah "), box(ps("WithdrawnClause", r("Old plan: Silver"))), r("Sum assured: GH₵9,000"))), ["Insured: Kofi Mensah", "Sum assured: GH₵9,000"]);
  assert.deepEqual(styled(p(r("Insured: Kofi Mensah "), box(p(r("Plan: Gold"))), r("Sum assured: GH₵9,000"))), ["Insured: Kofi Mensah", "Plan: Gold", "Sum assured: GH₵9,000"]);
});
test("T24 in a struck paragraph, a plain text box is read and the words after the box stay struck", () => {
  assert.deepEqual(styled(ps("WithdrawnClause", r("Withdrawn: "), box(p(r("Notice: cover continues"))), r("Maternity: R25,000"))), ["Notice: cover continues"]);
});
test("T25 a run keeps its own settings after a text box inside it, and a struck paragraph mark in the box is no run's", () => {
  const boxInRun = (settings: string, inner: string) => `<w:r><w:rPr>${settings}</w:rPr><w:drawing><wps:txbx><w:txbxContent>${inner}</w:txbxContent></wps:txbx></w:drawing><w:t xml:space="preserve">Excess: CHF 500</w:t></w:r>`;
  assert.deepEqual(styled(p(boxInRun("<w:strike/>", p(r("Excess: CHF 300"))))), ["Excess: CHF 300"]);
  assert.deepEqual(styled(p(boxInRun('<w:rStyle w:val="Superseded"/>', p(r("Excess: CHF 300"))))), ["Excess: CHF 300"]);
  assert.deepEqual(styled(p(boxInRun("", `<w:p><w:pPr><w:rPr><w:strike/><w:rStyle w:val="OfficeNote"/></w:rPr></w:pPr>${r("Excess applies per claim")}</w:p>`))), ["Excess applies per claim", "Excess: CHF 500"]);
});

async function wholeFile(body: string, styles: string | null) {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>');
  zip.file("word/document.xml", `<w:document ${W}><w:body>${body}</w:body></w:document>`);
  if (styles) zip.file("word/styles.xml", styles);
  const pages = await docxToPages(new Uint8Array(await zip.generateAsync({ type: "uint8array" })));
  return pages.flatMap((page) => page.text.split("\n"));
}
const SCHEDULE = p(r("Policy Schedule")) + p(r("Sum assured: "), rs("S$50,000 ", "Superseded"), r("S$80,000")) + ps("WithdrawnClause", r("Maternity benefit: S$5,000")) + p(r("Annual premium: S$1,450"));
async function main() {
  try {
    assert.deepEqual(await wholeFile(SCHEDULE, STYLES_XML), ["Policy Schedule", "Sum assured: S$80,000", "Annual premium: S$1,450"]);
    assert.deepEqual(await wholeFile(SCHEDULE, null), ["Policy Schedule", "Sum assured: S$50,000 S$80,000", "Maternity benefit: S$5,000", "Annual premium: S$1,450"]);
    passed++; console.log("  ok  T22 a whole Word file: its styles file is read, and a file without one reads as before");
  } catch (error) { failed++; console.log(`  FAIL T22 a whole Word file\n${(error as Error).message}`); }
  console.log(`docx tracked changes: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}
void main();
