/** A small raised note number beside an amount was read as part of it: "S$150" with note 1 became S$1,501. Also raised cents,
 * figures printed a little lower than their labels, letters spaced out for looks, and pages drawn sideways or upside down.
 * Made-up PDF and Word pages; no database or model.   npm run -s documents:raised-marks-test */
import assert from "node:assert/strict";
import { degrees, PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { docxXmlToPageLines } from "@/lib/documents/formats";
import { benefitRowsFromText, renderPageLayout, type TextItem } from "@/lib/documents/layout";
import { extractPdfPages } from "@/lib/documents/pdf";
import { apartFromFigures, withRaised } from "@/lib/documents/raised-marks";

let failed = 0;
const T = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message.split("\n").slice(0, 6).join(" ")); } };
const W = 595, H = 842, ROWS = [["Accidental death", "S$100,000"], ["Hospital cash per day", "S$150"], ["Medical expenses", "S$5,000"]] as const;
const pdf = async (draw: (page: PDFPage, font: PDFFont) => void) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([W, H]);
  draw(page, font);
  return (await extractPdfPages(await doc.save()))[0]!.text.replace(/[ \u00a0]+/g, " ");
};
const values = (text: string) => benefitRowsFromText(text).map((r) => r.value);
const HEAD = ["PERSONAL ACCIDENT POLICY SCHEDULE", "Policy number: MR-552010", "Insured person: Oriel Tamsin"];

async function main() {
  for (const raise of [0, 1.5, 2, 3, 4, 5]) await T(`R1 a note number raised by ${raise} is no digit of the amount`, async () => {
    // The same rows at many heights: which rows went wrong depended on where a line fell on the page.
    const text = await pdf((page, font) => { for (let k = 0; k < 24; k++) {
      const y = 760 - k * 17.75, amount = ["S$150", "S$5,000", "S$100,000"][k % 3]!;
      page.drawText(`Cash benefit ${String.fromCharCode(65 + k)}`, { x: 60, y, size: 11, font }); page.drawText(amount, { x: 300, y, size: 11, font });
      page.drawText(String(1 + (k % 12)), { x: 300 + font.widthOfTextAtSize(amount, 11) + 0.4, y: y + raise, size: 6.5, font });
    } });
    const lines = text.split("\n");
    assert.equal(lines.length, 24, text.slice(0, 300));
    lines.forEach((l, k) => assert.equal(l, `Cash benefit ${String.fromCharCode(65 + k)}\t${["S$150", "S$5,000", "S$100,000"][k % 3]} (${1 + (k % 12)})`));
  });
  await T("R2 raised cents are cents", async () => {
    const text = await pdf((page, font) => ROWS.forEach(([a, b], i) => { const y = 700 - i * 18.3; page.drawText(a, { x: 60, y, size: 11, font }); page.drawText(b, { x: 300, y, size: 11, font }); page.drawText("00", { x: 300 + font.widthOfTextAtSize(b, 11) + 0.4, y: y + 4, size: 6, font }); }));
    assert.deepEqual(values(text), ["S$100,000.00", "S$150.00", "S$5,000.00"]);
  });
  await T("R3 a raised ordinal, a note on a word, an area and a star", async () => {
    const text = await pdf((page, font) => {
      const put = (line: [string, number][], y: number) => { let x = 60; for (const [t, rise] of line) { const size = rise ? 6.5 : 11; page.drawText(t, { x, y: y + rise, size, font }); x += font.widthOfTextAtSize(t, size) + (rise ? 3 : 0.2); } };
      put([["Cover starts on the 1", 0], ["st", 4], ["March 2026", 0]], 700); put([["Accidental death", 0], ["2", 4]], 670); put([["Floor area 100 m", 0], ["2", 4]], 640); put([["Excess S$500", 0], ["*", 3]], 610);
    });
    assert.deepEqual(text.split("\n"), ["Cover starts on the 1st March 2026", "Accidental death (2)", "Floor area 100 m2", "Excess S$500*"]);
  });
  await T("R4 figures of one size are never taken apart", async () => {
    const text = await pdf((page, font) => { page.drawText("Limit S$15", { x: 60, y: 700, size: 11, font }); page.drawText("0", { x: 60 + font.widthOfTextAtSize("Limit S$15", 11), y: 700, size: 11, font });
      page.drawText("Total", { x: 60, y: 670, size: 14, font }); page.drawText("12", { x: 120, y: 670, size: 9, font }); });
    assert.deepEqual(text.split("\n"), ["Limit S$150", "Total\t12"]);
  });
  for (const drop of [0.4, 1, 2.5, 3.5]) await T(`R5 a figure printed ${drop} lower than its label is on the same line`, async () => {
    const text = await pdf((page, font) => { for (let k = 0; k < 20; k++) { const y = 740 - k * 17.3; page.drawText(`Cash benefit ${String.fromCharCode(65 + k)}`, { x: 60, y, size: 11, font }); page.drawText(`S$${200 + k}`, { x: 300, y: y - drop, size: 11, font }); } });
    assert.deepEqual(text.split("\n"), Array.from({ length: 20 }, (_, k) => `Cash benefit ${String.fromCharCode(65 + k)}\tS$${200 + k}`));
  });
  await T("R6 lines printed close together stay two lines", () => {
    const at = (text: string, x: number, y: number, w: number): TextItem => ({ text, x, y, w, h: 8 });
    assert.deepEqual(renderPageLayout([at("Accidental", 60, 700, 50), at("death", 60, 691.5, 30), at("S$500", 60, 683, 30)], W).lines.map((l) => l.text), ["Accidental", "death", "S$500"]);
    assert.equal(renderPageLayout([at("Room and board", 60, 700, 80), at("S$500", 300, 692, 30)], W).lines.length, 2, "a whole line lower is another line");
  });
  for (const [turn, x0, y0] of [[90, W, 0], [180, W, H], [270, 0, H]] as const) await T(`R7 a page drawn turned by ${turn} reads as it stands`, async () => {
    const put = (page: PDFPage, font: PDFFont, t: string, x: number, y: number) => { const [px, py] = turn === 90 ? [x0 - y, x] : turn === 180 ? [x0 - x, y0 - y] : [y, y0 - x]; page.drawText(t, { x: px, y: py, size: 11, font, rotate: degrees(turn) }); };
    const text = await pdf((page, font) => { HEAD.forEach((l, i) => put(page, font, l, 60, 520 - i * 18)); ROWS.forEach(([a, b], i) => { put(page, font, a, 60, 440 - i * 18); put(page, font, b, 300, 440 - i * 18); }); });
    assert.deepEqual(text.split("\n"), [...HEAD, ...ROWS.map((r) => r.join("\t"))]);
  });
  await T("R8 a stamp down the side does not turn an upright page", async () => {
    const text = await pdf((page, font) => { ROWS.forEach(([a, b], i) => { page.drawText(a, { x: 60, y: 700 - i * 18, size: 11, font }); page.drawText(b, { x: 300, y: 700 - i * 18, size: 11, font }); }); page.drawText("HX-1 2026", { x: 20, y: 300, size: 7, font, rotate: degrees(90) }); });
    assert.deepEqual(values(text), ROWS.map((r) => r[1]));
  });
  await T("R9 letters spaced out are words again, plan names and form boxes are not", () => {
    let y = 800; const line = (...cells: [string, number][]) => { y -= 18; return cells.map(([text, x]): TextItem => ({ text, x, y, w: text.length * 5, h: 11 })); };
    const spaced = renderPageLayout([...line(["P o l i c y", 60], [" ", 115], ["n u m b e r :", 120], ["M R - 5 5 2 0", 188]), ...line(["D e a t h", 60], ["S $ 1 0 0 , 0 0 0", 300]), ...line(["H o s p i t a l", 60], ["S $ 1 5 0", 300])], W);
    assert.deepEqual(spaced.lines.map((l) => l.text), ["Policy number: MR-5520", "Death\tS$100,000", "Hospital\tS$150"]);
    const plain = renderPageLayout([...line(["S C H E D U L E", 60]), ...line(["Plans", 60], ["A B C D E", 300]), ...line(["Start date", 60], ["1 5 0 3 2 0 2 6", 300]), ...line(["Hospital cash", 60], ["S$150", 300]), ...line(["Accidental death", 60], ["S$5,000", 300])], W);
    assert.deepEqual(plain.lines.map((l) => l.text), ["SCHEDULE", "Plans\tA B C D E", "Start date\t1 5 0 3 2 0 2 6", "Hospital cash\tS$150", "Accidental death\tS$5,000"]);
  });
  await T("R10 the same in a Word file", () => {
    const run = (t: string, up = "") => `<w:r><w:rPr>${up ? `<w:vertAlign w:val="${up}"/>` : ""}</w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`, p = (...runs: string[]) => `<w:p>${runs.join("")}</w:p>`, tc = (x: string) => `<w:tc>${x}</w:tc>`;
    const xml = `<w:document><w:body>${p(run("Cover starts on the 1"), run("st", "superscript"), run(" March 2026"))}<w:tbl><w:tr>${tc(p(run("Hospital cash")))}${tc(p(run("S$150"), run("1", "superscript")))}</w:tr><w:tr>${tc(p(run("Fracture")))}${tc(p(run("S$5,000"), run("2,3", "superscript"), run(" a year")))}</w:tr></w:tbl>${p(run("Water is H"), run("2", "subscript"), run("O"))}</w:body></w:document>`;
    assert.deepEqual(docxXmlToPageLines(xml).flat().filter(Boolean), ["Cover starts on the 1st March 2026", "Hospital cash\tS$150 (1)", "Fracture\tS$5,000 (2,3) a year", "Water is H2O"]);
  });
  await T("R11 a superscript character after a figure stays apart", () => {
    assert.equal(apartFromFigures("S$150\u00b9 and S$5,000\u00b9\u00b2 a day, 100 m\u00b2"), "S$150 (1) and S$5,000 (12) a day, 100 m\u00b2");
    assert.equal(withRaised("S$150", "00"), "S$150.00"); assert.equal(withRaised("1,500", "00"), "1,500.00"); assert.equal(withRaised("", "1"), "1");
  });
  await T("R12 a page of thousands of small marks is read quickly", () => {
    const items = Array.from({ length: 3000 }, (_, i): TextItem => ({ text: i % 2 ? "1" : "S$150", x: 60 + (i % 2) * 30 + (i % 6) * 80, y: 800 - Math.floor(i / 6) * 1.6 + (i % 2) * 3, w: i % 2 ? 3 : 30, h: i % 2 ? 6 : 11 })), at = Date.now();
    renderPageLayout(items, W); assert.ok(Date.now() - at < 3000, String(Date.now() - at));
  });
  const at = (text: string, x: number, y: number, h = 10): TextItem => ({ text, x, y, w: text.length * h * 0.5, h });
  await T("R13 raised cents that are not 00 stay in the amount; a note number does not", () => {
    for (const [host, mark, read] of [["S$149", "95", "S$149.95"], ["S$1,249", "50", "S$1,249.50"], ["US$12", "05", "US$12.05"], ["S$150", "12", "S$150 (12)"], ["Room and board", "45", "Room and board (45)"]]) assert.equal(withRaised(host!, mark!), read);
    assert.equal(apartFromFigures("S$149\u2079\u2075 and S$150\u2070\u2070, 90 days\u00b9, S$500\u00b9"), "S$149.95 and S$150.00, 90 days\u00b9, S$500 (1)");
  });
  for (const rise of [1, 2, 3, 4]) await T(`R14 a mark raised by ${rise} before a figure is not its first digit`, () => {
    const text = renderPageLayout([at("Waiting periods are set out here", 60, 700), at("1", 60, 680 + rise, 6), at("90 days from the start date", 63.2, 680), at("S$", 60, 660), at("1", 70, 660 + rise, 6), at("150", 73.2, 660)], W).text;
    assert.ok(text.includes("(1) 90 days from the start date"), text); assert.ok(!/1150|190/.test(text), text);
  });
  for (const rise of [1, 4]) await T(`R15 note numbers raised by ${rise} on a heading, a name or bare figures lose no row`, () => {
    const mark = (t: string, x: number, y: number) => at("1", x + t.length * 5, y + rise, 6);
    const text = renderPageLayout([at("Benefit", 50, 700), at("Limit (S$)", 250, 700), mark("Limit (S$)", 250, 700), at("Daily cash", 50, 682), mark("Daily cash", 50, 682), at("150", 250, 682), mark("150", 250, 682), at("Surgery", 50, 664), at("5,000", 250, 664)], W).text;
    assert.deepEqual(benefitRowsFromText(text).map((r) => [r.label, r.value]), [["Daily cash (1)", "S$150 (1)"], ["Surgery", "S$5,000"]], text);
  });
  console.log(`raised marks: ${failed} failed`);
  if (failed) process.exit(1);
}
void main();
