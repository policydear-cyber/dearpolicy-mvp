/** Word (.docx) uploads, four general rules (made-up documents, several insurers and currencies; pure logic, no database,
 * network or model):
 *  1. A table cell printed empty keeps its place, so a value stays under its own plan or person column. Dropped, every
 *     value after it moved one column left: a benefit Plan B does not print was read as Plan B's amount.
 *  2. A cell merged across columns takes the slots it covers; one merged down from the row above is an empty slot.
 *  3. What Word prints at the top and bottom of each page (the policy number, the insured person) is read once.
 *  4. A text box is read once (Word saves it twice), and the words its paragraph printed before it are kept.
 *   npm run -s documents:docx-table-cells-test */
import assert from "node:assert/strict";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

const p = (x: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${x}</w:t></w:r></w:p>`;
const tc = (x: string, props = "") => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${props}</w:tcPr>${x ? p(x) : "<w:p/>"}</w:tc>`;
const tr = (...cells: string[]) => `<w:tr><w:trPr/>${cells.map((c) => (c.startsWith("<w:tc>") ? c : tc(c))).join("")}</w:tr>`;
const tbl = (...rows: string[]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.join("")}</w:tbl>`;
const doc = (body: string) => `<w:document><w:body>${body}<w:sectPr/></w:body></w:document>`;

async function docxFile(parts: Record<string, string>): Promise<Uint8Array> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`);
  for (const [name, xml] of Object.entries(parts)) zip.file(name, xml);
  return new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
}

async function main() {
  const { docxXmlToPageLines, docxToPages, docxMarginLines } = await import("@/lib/documents/formats");
  const { benefitRowsFromText } = await import("@/lib/documents/layout");
  const lines = (body: string) => docxXmlToPageLines(doc(body)).flat();
  const tiers = (text: string) => benefitRowsFromText(text).map((r) => `${r.label} | ${r.value} | ${r.tier}`);

  // ---- 1. Empty cells keep their place ----
  await test("C1 S$ plan table: a blank middle cell does not move the next plan's amount left", () => {
    const got = lines(tbl(tr("Benefit", "Plan A", "Plan B", "Plan C"), tr("Accidental death", "S$50,000", "S$100,000", "S$200,000"),
      tr("Medical expenses", "S$2,000", "", "S$8,000"), tr("Hospital cash per day", "", "S$150", "S$300"), tr("Fracture benefit", "", "", "S$5,000")));
    assert.deepEqual(got, ["Benefit\tPlan A\tPlan B\tPlan C", "Accidental death\tS$50,000\tS$100,000\tS$200,000", "Medical expenses\tS$2,000\t\tS$8,000",
      "Hospital cash per day\t\tS$150\tS$300", "Fracture benefit\t\t\tS$5,000"]);
    const rows = tiers(got.join("\n"));
    assert.ok(rows.includes("Medical expenses | S$8,000 | Plan C"), rows.join("\n"));
    assert.ok(!rows.some((r) => r.startsWith("Medical expenses") && r.endsWith("Plan B")), "Plan B prints no medical expenses amount");
    assert.ok(rows.includes("Fracture benefit | S$5,000 | Plan C") && !rows.some((r) => r.startsWith("Fracture benefit") && !r.endsWith("Plan C")), rows.join("\n"));
    assert.ok(rows.includes("Hospital cash per day | S$150 | Plan B") && rows.includes("Hospital cash per day | S$300 | Plan C"), rows.join("\n"));
  });
  await test("C2 £ tiers (another insurer's wording): a blank first tier", () => {
    const got = lines(tbl(tr("Section", "Bronze", "Silver", "Gold"), tr("Cancellation", "£1,000", "£3,000", "£5,000"), tr("Winter sports equipment", "", "£500", "£750")));
    assert.equal(got[2], "Winter sports equipment\t\t£500\t£750");
    const rows = tiers(got.join("\n"));
    assert.ok(rows.includes("Winter sports equipment | £500 | Silver") && !rows.some((r) => r.startsWith("Winter") && r.endsWith("Bronze")), rows.join("\n"));
  });
  await test("C3 per-person columns in US$: a person with no amount stays without one", () => {
    const got = lines(tbl(tr("Cover", "Daniel Mbeki", "Grace Mbeki"), tr("Term life", "", "US$250,000"), tr("Critical illness", "US$80,000", "")));
    assert.deepEqual(got.slice(1), ["Term life\t\tUS$250,000", "Critical illness\tUS$80,000"]);
  });
  await test("C4 trailing empty cells leave no trailing tabs; an all-empty row is no line; a full table reads as before", () => {
    assert.deepEqual(lines(tbl(tr("Benefit", "Amount", "Notes"), tr("Death", "RM 100,000", ""), tr("", "", ""), tr("Funeral", "RM 5,000", "Paid once"))),
      ["Benefit\tAmount\tNotes", "Death\tRM 100,000", "Funeral\tRM 5,000\tPaid once"]);
  });
  await test("C5 the stored page keeps a row's leading empty cell (a label printed on the row above)", async () => {
    const file = await docxFile({ "word/document.xml": doc(p("Schedule of Benefits") + tbl(tr("Insured person", "Cover", "Sum insured"), tr("Priya Raman", "Death", "S$100,000"), tr("", "Total permanent disability", "S$100,000"))) });
    const [page] = await docxToPages(file);
    assert.deepEqual(page.text.split("\n"), ["Schedule of Benefits", "Insured person\tCover\tSum insured", "Priya Raman\tDeath\tS$100,000", "\tTotal permanent disability\tS$100,000"]);
  });

  // ---- 2. Merged cells ----
  await test("M1 a cell merged across two columns takes two slots", () => {
    const got = lines(tbl(tr("Benefit", "Plan 1", "Plan 2", "Plan 3"), tr("Outpatient", tc("Not covered", `<w:gridSpan w:val="2"/>`), "A$1,500")));
    assert.equal(got[1], "Outpatient\tNot covered\t\tA$1,500");
    assert.ok(tiers(got.join("\n")).includes("Outpatient | A$1,500 | Plan 3"));
  });
  await test("M2 a cell merged down from the row above is an empty slot, not a shift", () => {
    const got = lines(tbl(tr("Person", "Cover", "Sum insured"), tr(tc("Ana Lima", `<w:vMerge w:val="restart"/>`), "Death", "S$100,000"), tr(tc("", "<w:vMerge/>"), "Disability", "S$60,000")));
    assert.deepEqual(got.slice(1), ["Ana Lima\tDeath\tS$100,000", "\tDisability\tS$60,000"]);
  });
  await test("M3 a table nested in a cell still flows into that cell", () => {
    const got = lines(tbl(tr("Benefit", "Limit"), `<w:tr><w:tc>${p("Dental")}</w:tc><w:tc>${p("HK$2,000")}${tbl(tr("per", "year"))}<w:p/></w:tc></w:tr>`));
    assert.deepEqual(got, ["Benefit\tLimit", "Dental\tHK$2,000 per year"]);
  });

  // ---- 3. Headers and footers ----
  const header = `<w:hdr>${`<w:p><w:r><w:t>Northgate Mutual Assurance</w:t><w:tab/><w:t>Policy No: NM-4471902</w:t></w:r></w:p>`}</w:hdr>`;
  const footer = `<w:ftr>${p("Insured: Priya Raman")}<w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> of </w:t></w:r><w:r><w:t>3</w:t></w:r></w:p></w:ftr>`;
  await test("H1 a policy number printed only in the page header, and the insured only in the footer, are read once", async () => {
    const body = doc(p("Policy Schedule") + tbl(tr("Benefit", "Sum insured"), tr("Accidental death", "S$100,000")) + `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` + p("General conditions"));
    const pages = await docxToPages(await docxFile({ "word/document.xml": body, "word/header1.xml": header, "word/header2.xml": header, "word/footer1.xml": footer }));
    assert.equal(pages.length, 2);
    assert.deepEqual(pages[0].text.split("\n"), ["Northgate Mutual Assurance\tPolicy No: NM-4471902", "Policy Schedule", "Benefit\tSum insured", "Accidental death\tS$100,000", "Insured: Priya Raman"]);
    assert.equal(pages[1].text, "General conditions");
  });
  await test("H2 a page counter is not a line; a header line the body already prints is not repeated", async () => {
    assert.deepEqual(docxMarginLines(footer), ["Insured: Priya Raman"]);
    for (const counter of ["Page 2 of 6", "3", "Page 4", "2 / 9", "Page of"]) assert.deepEqual(docxMarginLines(`<w:ftr>${p(counter)}</w:ftr>`), [], counter);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Policy 2 of 3 held by this member")}</w:ftr>`), ["Policy 2 of 3 held by this member"]);
    // The counter beside other words (Critic #1360 HIGH): the words are kept, the counter is not.
    const tabbed = `<w:ftr><w:p><w:r><w:t>Form ABC-12</w:t><w:tab/><w:t>Page 1 of 6</w:t></w:r></w:p></w:ftr>`;
    assert.deepEqual(docxMarginLines(tabbed), ["Form ABC-12"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Insurer Ltd | Page 3 of 6")}</w:ftr>`), ["Insurer Ltd"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Harbourline Insurance plc - Page 2")}${p("Policy No: HL-20931 (Page 1/4)")}${p("Ref 2026/04, 3 of 9")}</w:ftr>`), ["Harbourline Insurance plc", "Policy No: HL-20931", "Ref 2026/04, 3 of 9"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("See page 4 for how to claim")}</w:ftr>`), ["See page 4 for how to claim"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Visit our web page")}${p("Claims: see our home page | Page 2 of 2")}</w:ftr>`), ["Visit our web page", "Claims: see our home page"]);
    const { PAGE_MARK_SQL } = await import("@/lib/documents/partial-upload");
    const pageMark = new RegExp(PAGE_MARK_SQL.replace(/\\[mM]/g, "\\b"), "i");
    assert.ok(pageMark.test("Schedule\nInsurer Ltd | Page 1 of 6"), "the stand-in for the stored-page mark finds a counter");
    for (const foot of [tabbed, `<w:ftr>${p("Insurer Ltd | Page 1 of 6")}</w:ftr>`, footer]) {
      const [only] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Policy Schedule") + tbl(tr("Accidental death", "S$100,000"))), "word/footer1.xml": foot }));
      assert.ok(!pageMark.test(only.text), `no page mark on the stored page:\n${only.text}`);
    }
    const [page] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Harbourline Insurance plc") + p("Certificate of Insurance")), "word/header1.xml": `<w:hdr>${p("Harbourline  Insurance plc")}</w:hdr>` }));
    assert.equal(page.text, "Harbourline Insurance plc\nCertificate of Insurance");
  });
  await test("H3 a file with no header or footer reads as before", async () => {
    const [page] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Schedule") + tbl(tr("Fracture of arm", "S$1,000"))) }));
    assert.equal(page.text, "Schedule\nFracture of arm\tS$1,000");
  });

  // ---- 4. Text boxes ----
  const boxLines = `<w:txbxContent>${p("Policy number: TP-88120045")}${p("Medical expenses overseas: US$250,000")}</w:txbxContent>`;
  const box = `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${boxLines}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox>${boxLines}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent>`;
  await test("B1 a text box is read once, after the words its paragraph printed before it", () => {
    const got = lines(p("Certificate of Insurance") + `<w:p><w:r><w:t>Travel Protect Annual</w:t></w:r><w:r>${box}</w:r><w:r><w:t>Issued in Singapore</w:t></w:r></w:p>` + p("Baggage loss: US$3,000"));
    assert.deepEqual(got, ["Certificate of Insurance", "Travel Protect Annual", "Policy number: TP-88120045", "Medical expenses overseas: US$250,000", "Issued in Singapore", "Baggage loss: US$3,000"]);
  });
  await test("B2 an older file's text box (no second copy) is still read", () => {
    assert.deepEqual(lines(`<w:p><w:r><w:pict><v:textbox>${boxLines}</v:textbox></w:pict></w:r></w:p>`), ["Policy number: TP-88120045", "Medical expenses overseas: US$250,000"]);
  });
  await test("B3 a text box inside a table cell stays in that cell, once", () => {
    const got = lines(tbl(tr("Benefit", "Limit"), `<w:tr><w:tc><w:p><w:r><w:t>Dental</w:t></w:r><w:r>${box.replaceAll(boxLines, `<w:txbxContent>${p("(accident only)")}</w:txbxContent>`)}</w:r></w:p></w:tc>${tc("€900")}</w:tr>`));
    assert.deepEqual(got, ["Benefit\tLimit", "Dental (accident only)\t€900"]);
  });
  await test("B4 a deleted (tracked) amount is not read; the amount that replaced it is", () => {
    assert.deepEqual(lines(`<w:p><w:r><w:t xml:space="preserve">Trip cancellation: </w:t></w:r><w:del><w:r><w:delText>US$5,000</w:delText></w:r></w:del><w:ins><w:r><w:t>US$10,000</w:t></w:r></w:ins></w:p>`), ["Trip cancellation: US$10,000"]);
  });

  console.log(`docx table cells: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
