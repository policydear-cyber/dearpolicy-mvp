/** Fillable PDF forms (made-up documents, several insurers and currencies; pure logic, no database, network or model).
 * A certificate an insurer's system filled in as a form keeps its values in form fields, not in the page text: it read as
 * labels with nothing beside them. Rule: every filled text or drop-down field a person can see is read where it is
 * printed, beside its own label. A hidden or password field, an empty field, a tick box and an option button are not.
 *   npm run -s documents:form-field-values-test */
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

type Row = { label: string; value?: string; kind?: "text" | "dropdown" | "checkbox" | "hidden" | "password" | "multiline" | "printed"; options?: string[]; /** Page text printed inside the field's box. */ over?: string };

/** A one-page form: each row prints its label as page text at the left and keeps its value in a field at x=280. */
async function formPdf(title: string, rows: Row[], opts: { flatten?: boolean; startY?: number; step?: number; fieldFont?: number } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  page.drawText(title, { x: 72, y: 790, size: 15, font });
  const form = pdf.getForm();
  let y = opts.startY ?? 740;
  rows.forEach((row, i) => {
    page.drawText(`${row.label}:`, { x: 72, y, size: 10, font });
    const box = { x: 280, y: y - 5, width: 230, height: row.kind === "multiline" ? 44 : 18, font };
    if (row.over) page.drawText(row.over, { x: 284, y, size: 10, font });
    if (row.kind === "printed") page.drawText(row.value ?? "", { x: 280, y, size: 10, font });
    else if (row.kind === "checkbox") { const f = form.createCheckBox(`f${i}`); f.addToPage(page, { x: 280, y: y - 5, width: 12, height: 12 }); if (row.value) f.check(); }
    else if (row.kind === "dropdown") { const f = form.createDropdown(`f${i}`); f.addOptions(row.options ?? []); if (row.value) f.select(row.value); f.addToPage(page, box); }
    else {
      const f = form.createTextField(`f${i}`);
      if (row.kind === "multiline") { f.enableMultiline(); box.y = y - 31; }
      if (row.kind === "password") f.enablePassword();
      if (row.value) f.setText(row.value);
      f.addToPage(page, { ...box, hidden: row.kind === "hidden" });
      if (opts.fieldFont) f.setFontSize(opts.fieldFont);
    }
    y -= row.kind === "multiline" ? 60 : opts.step ?? 28;
  });
  page.drawText("Subject to the terms and conditions of the policy.", { x: 72, y: y - 10, size: 9, font });
  if (opts.flatten) form.flatten();
  return pdf.save();
}

async function main() {
  const { extractPdfPages, formFieldItems } = await import("@/lib/documents/pdf");
  const read = async (bytes: Uint8Array) => (await extractPdfPages(bytes))[0].text.split("\n");

  await test("F1 S$ accident certificate: each field's value is read beside its own label", async () => {
    const lines = await read(await formPdf("Certificate of Insurance", [
      { label: "Policy Number", value: "KG-PA-5521877" }, { label: "Insured Person", value: "Farah Binte Osman" },
      { label: "Period of Insurance", value: "01 Jan 2027 to 31 Dec 2027" }, { label: "Accidental Death Sum Insured", value: "S$150,000" },
      { label: "Medical Expenses per Accident", value: "S$3,000" }, { label: "Annual Premium", value: "S$188.40" }]));
    assert.deepEqual(lines, ["Certificate of Insurance", "Policy Number:\tKG-PA-5521877", "Insured Person:\tFarah Binte Osman", "Period of Insurance:\t01 Jan 2027 to 31 Dec 2027",
      "Accidental Death Sum Insured:\tS$150,000", "Medical Expenses per Accident:\tS$3,000", "Annual Premium:\tS$188.40", "Subject to the terms and conditions of the policy."]);
  });
  await test("F2 another insurer, £ and a drop-down plan: the chosen option is read, the others are not", async () => {
    const lines = await read(await formPdf("Travel Insurance Schedule", [
      { label: "Policyholder", value: "Owen Achterberg" }, { label: "Level of cover", kind: "dropdown", options: ["Essential", "Classic", "Premier"], value: "Classic" },
      { label: "Cancellation limit", value: "£3,000" }, { label: "Excess per claim", value: "£95" }]));
    assert.deepEqual(lines.slice(1, 5), ["Policyholder:\tOwen Achterberg", "Level of cover:\tClassic", "Cancellation limit:\t£3,000", "Excess per claim:\t£95"]);
    assert.ok(!lines.join("\n").includes("Premier") && !lines.join("\n").includes("Essential"));
  });
  await test("F3 an empty field leaves its label alone: nothing is filled in for it", async () => {
    const lines = await read(await formPdf("Group Term Life - Member Certificate", [{ label: "Member", value: "Kwame Boateng" }, { label: "Sum Assured" }, { label: "Beneficiary", value: "  " }, { label: "Monthly premium", value: "US$41.75" }]));
    assert.deepEqual(lines.slice(1, 5), ["Member:\tKwame Boateng", "Sum Assured:", "Beneficiary:", "Monthly premium:\tUS$41.75"]);
  });
  await test("F4 a tick box, a hidden field and a password field are not read as words", async () => {
    const lines = await read(await formPdf("Proposal Summary", [{ label: "Insured", value: "Lin Mei Hua" }, { label: "Smoker", kind: "checkbox", value: "x" }, { label: "Non-smoker", kind: "checkbox" },
      { label: "Internal note", kind: "hidden", value: "S$999,999" }, { label: "Portal PIN", kind: "password", value: "482913" }, { label: "Sum assured", value: "RM 300,000" }]));
    assert.deepEqual(lines.slice(1, 7), ["Insured:\tLin Mei Hua", "Smoker:", "Non-smoker:", "Internal note:", "Portal PIN:", "Sum assured:\tRM 300,000"]);
    for (const hiddenWord of ["999,999", "482913", "Yes", "Off"]) assert.ok(!lines.join("\n").includes(hiddenWord), hiddenWord);
  });
  await test("F5 a field of several typed lines reads its lines in order, inside the field", async () => {
    const lines = await read(await formPdf("Home Insurance Schedule", [{ label: "Policy No", value: "HC/2026/0045519" }, { label: "Insured address", kind: "multiline", value: "12 Linden Crescent\nUnit 04-18\nSingapore 120412" }, { label: "Contents sum insured", value: "S$85,000" }]));
    const text = lines.join("\n");
    assert.ok(text.indexOf("12 Linden Crescent") < text.indexOf("Unit 04-18") && text.indexOf("Unit 04-18") < text.indexOf("Singapore 120412"), text);
    assert.ok(text.indexOf("Policy No:\tHC/2026/0045519") < text.indexOf("12 Linden Crescent") && text.indexOf("Singapore 120412") < text.indexOf("Contents sum insured:\tS$85,000"), text);
    assert.ok(lines.includes("Insured address:\t12 Linden Crescent"), text);
  });
  await test("F6 a form whose values are already page text (flattened), and a PDF with no form, read as before: nothing twice", async () => {
    const rows: Row[] = [{ label: "Policy Number", value: "AX-770021" }, { label: "Sum Insured", value: "A$250,000" }];
    const flat = await read(await formPdf("Certificate", rows, { flatten: true }));
    assert.equal(flat.join("\n").split("AX-770021").length - 1, 1, flat.join("\n"));
    assert.equal(flat.join("\n").split("A$250,000").length - 1, 1);
    const plain = await read(await formPdf("Certificate", rows.map((r) => ({ ...r, kind: "printed" as const }))));
    assert.deepEqual(plain.slice(0, 3), ["Certificate", "Policy Number:\tAX-770021", "Sum Insured:\tA$250,000"]);
  });
  await test("F7 a mixed page: printed values and field values each stay on their own row", async () => {
    const lines = await read(await formPdf("Policy Schedule", [{ label: "Plan", value: "Shield Plus", kind: "printed" }, { label: "Life Assured", value: "Daniel Okonkwo" }, { label: "Death benefit", value: "HK$1,200,000", kind: "printed" }, { label: "Critical illness benefit", value: "HK$400,000" }]));
    assert.deepEqual(lines.slice(1, 5), ["Plan:\tShield Plus", "Life Assured:\tDaniel Okonkwo", "Death benefit:\tHK$1,200,000", "Critical illness benefit:\tHK$400,000"]);
  });
  await test("F9 a value printed as page text inside its field is read once, and the printed words win over a stale field (Critic #1361)", async () => {
    const lines = await read(await formPdf("Certificate of Insurance", [{ label: "Sum Insured", value: "S$150,000", over: "S$150,000" }, { label: "Premium", value: "S$210.00", over: "S$188.40" }, { label: "Insured", value: "Nurul Huda" }]));
    assert.deepEqual(lines.slice(1, 4), ["Sum Insured:\tS$150,000", "Premium:\tS$188.40", "Insured:\tNurul Huda"]);
  });
  await test("F10 a drop-down is read as the words it shows, never its stored value; a value the list does not hold is not read (Critic #1361)", async () => {
    const pdf = await PDFDocument.load(await formPdf("Benefit Selection", [{ label: "Plan", kind: "dropdown", options: ["x1", "x2"], value: "x2" }, { label: "Member", value: "Tevita Fonua" }]));
    const { PDFName, PDFString, PDFArray } = await import("pdf-lib");
    const field = pdf.getForm().getDropdown("f0").acroField;
    const pair = (a: string, b: string) => { const arr = PDFArray.withContext(pdf.context); arr.push(PDFString.of(a)); arr.push(PDFString.of(b)); return arr; };
    const opt = PDFArray.withContext(pdf.context); opt.push(pair("x1", "Plan A - S$100,000")); opt.push(pair("x2", "Plan B - S$250,000"));
    field.dict.set(PDFName.of("Opt"), opt);
    const lines = await read(await pdf.save({ updateFieldAppearances: false }));
    assert.deepEqual(lines.slice(1, 3), ["Plan:\tPlan B - S$250,000", "Member:\tTevita Fonua"]);
    assert.ok(!/\bx[12]\b/.test(lines.join("\n")));
    const w = { subtype: "Widget", fieldType: "Ch", rect: [100, 500, 300, 518], options: [{ exportValue: "x1", displayValue: "Plan A" }] };
    assert.deepEqual(formFieldItems([{ ...w, fieldValue: ["x9"] }]), []);
    assert.deepEqual(formFieldItems([{ ...w, fieldValue: ["x1"] }]).map((i) => i.text), ["Plan A"]);
  });
  await test("F11 a field outside the page, or with page text starting inside it, is not read; text just outside leaves it", () => {
    const w = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$10,000", rect: [100, 500, 300, 518] };
    const page = [0, 0, 595, 842];
    assert.equal(formFieldItems([w], [], page).length, 1);
    assert.deepEqual(formFieldItems([{ ...w, rect: [700, 500, 900, 518] }], [], page), []);
    assert.deepEqual(formFieldItems([{ ...w, rect: [100, -60, 300, -42] }], [], page), []);
    assert.deepEqual(formFieldItems([w], [{ x: 104, y: 505 }], page), []);
    assert.equal(formFieldItems([w], [{ x: 72, y: 505 }, { x: 104, y: 530 }, { x: 310, y: 505 }], page).length, 1, "its label to the left, the row above, the next column");
  });
  await test("T1 a value is on its own label's line wherever the row stands on the page, at any type size (TE on #1361 F1)", async () => {
    const rows: Row[] = [{ label: "Insured Person", value: "Farah Binte Osman" }, { label: "Accidental Death Sum Insured", value: "S$150,000" }, { label: "Permanent Disablement Sum Insured" },
      { label: "Medical Expenses per Accident", value: "S$3,000" }, { label: "Hospital Income per Day" }, { label: "Annual Premium", value: "S$188.40" }];
    const want = ["Insured Person:\tFarah Binte Osman", "Accidental Death Sum Insured:\tS$150,000", "Permanent Disablement Sum Insured:", "Medical Expenses per Accident:\tS$3,000", "Hospital Income per Day:", "Annual Premium:\tS$188.40"];
    for (const fieldFont of [8, 9, 10, 12, undefined]) for (let quarter = 0; quarter < 16; quarter++) for (const step of [27, 22.5]) {
      const lines = await read(await formPdf("Certificate of Insurance", rows, { startY: 740 + quarter / 4, step, fieldFont }));
      assert.deepEqual(lines.slice(1, 7), want, `type ${fieldFont ?? "auto"}, first row at ${740 + quarter / 4}, rows ${step} apart`);
    }
  });
  await test("T2 a table of fields, one person's left empty: each amount stays on its own person's row", async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const page = pdf.addPage([595, 842]);
    const cols = [200, 320, 440];
    ["Death Benefit", "Critical Illness", "Premium"].forEach((h, c) => page.drawText(h, { x: cols[c], y: 742, size: 10, font }));
    const people: [string, string[]][] = [["Aaron Lim", ["S$100,000", "S$40,000", "S$1,111.10"]], ["Bella Koh", ["", "", ""]], ["Chandra Raj", ["S$300,000", "S$60,000", "S$3,333.30"]]];
    people.forEach(([name, values], r) => {
      const y = 715 - r * 26;
      page.drawText(name, { x: 72, y, size: 10, font });
      values.forEach((v, c) => { const f = pdf.getForm().createTextField(`g${r}${c}`); if (v) f.setText(v); f.addToPage(page, { x: cols[c], y: y - 3, width: 100, height: 18, font }); f.setFontSize(10); });
    });
    const lines = await read(await pdf.save());
    assert.deepEqual(lines, ["Death Benefit\tCritical Illness\tPremium", "Aaron Lim\tS$100,000\tS$40,000\tS$1,111.10", "Bella Koh", "Chandra Raj\tS$300,000\tS$60,000\tS$3,333.30"]);
  });
  await test("T3 a scanned form with fields laid over the picture is still read from its image: the fields alone are not its text (TE on #1361 F2)", async () => {
    const sharp = (await import("sharp")).default;
    const picture = await sharp({ create: { width: 595, height: 842, channels: 3, background: "#fff" } }).png().toBuffer();
    const build = async (printed: string | null) => {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const page = pdf.addPage([595, 842]);
      page.drawImage(await pdf.embedPng(picture), { x: 0, y: 0, width: 595, height: 842 });
      if (printed) page.drawText(printed, { x: 72, y: 780, size: 10, font });
      ["KG-PA-5521877", "Farah Binte Osman", "S$150,000"].forEach((v, i) => { const f = pdf.getForm().createTextField(`s${i}`); f.setText(v); f.addToPage(page, { x: 280, y: 700 - i * 28, width: 220, height: 18, font }); });
      return pdf.save();
    };
    const { pagesNeedingOcr, OCR_TEXT_BAR } = await import("@/lib/documents/ocr");
    const { SCAN_TEXT_BAR } = await import("@/lib/documents/pdf");
    assert.equal(SCAN_TEXT_BAR, OCR_TEXT_BAR, "one bar");
    const scan = await extractPdfPages(await build(null));
    assert.equal(scan[0].text, "", "labels are in the picture: no bare values");
    assert.deepEqual(pagesNeedingOcr(scan), [1]);
    const stamped = await extractPdfPages(await build("Ref 12"));
    assert.equal(stamped[0].text, "Ref 12");
    assert.deepEqual(pagesNeedingOcr(stamped), [1]);
    // A page with a logo and its own printed labels is not a scan: its fields are read.
    const withLogo = await extractPdfPages(await build("Certificate of Insurance issued by Kestrel General Insurance Limited"));
    assert.ok(withLogo[0].text.includes("Farah Binte Osman") && withLogo[0].text.includes("S$150,000"), withLogo[0].text);
    assert.deepEqual(pagesNeedingOcr(withLogo), []);
  });
  await test("T4 page text that runs into a field from its left wins too; a fill line or dots in the box are not words (TE on #1361 F3, F4)", () => {
    const w = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$250,000", rect: [280, 500, 500, 518] };
    assert.deepEqual(formFieldItems([w], [{ x: 270, y: 505, w: 60, text: "S$250,000" }]), [], "starts left of the box and runs into it");
    assert.deepEqual(formFieldItems([w], [{ x: 72, y: 505, w: 300, text: "Premium: S$120.00 yearly, payable in advance" }]), []);
    assert.equal(formFieldItems([w], [{ x: 72, y: 505, w: 200, text: "Sum Assured:" }]).length, 1, "a label that ends before the box");
    assert.equal(formFieldItems([w], [{ x: 284, y: 505, w: 150, text: "______________________" }]).length, 1);
    assert.equal(formFieldItems([w], [{ x: 284, y: 505, w: 150, text: ". . . . . . . ." }, { x: 72, y: 505, w: 100, text: "Sum Assured" }])[0].stored[5], 505, "and the value stands on the label's line");
    assert.deepEqual(formFieldItems([w], [{ x: 284, y: 505, w: 60, text: "S$210,000" }]), [], "a figure printed in the box still wins");
    assert.deepEqual(formFieldItems([w], [{ x: 284, y: 505, w: 60, text: "s$ 250,000" }]), [], "and so do the typed words themselves, printed there");
  });
  await test("T6 a hint printed in the box is not the value: what was typed is read after it (TE on #1361 R2)", () => {
    const w = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$250,000", rect: [280, 500, 500, 518] };
    for (const hint of ["DD/MM/YYYY", "S$", "%", "Enter amount", "/", "| | | | |", "[", "N/A", "*"]) {
      const [item] = formFieldItems([w], [{ x: 284, y: 505, w: 40, text: hint }]);
      assert.equal(item?.text, "S$250,000", hint);
      assert.ok(item.stored[4] >= 284 + 40, `${hint}: read after the hint, never over it`);
    }
    // A label and its line to write on in one run of text, the field over the line.
    assert.equal(formFieldItems([w], [{ x: 72, y: 505, w: 400, text: "Policy No: ______________________________________" }]).length, 1);
    // The next column's words just right of the box, and a caption just above its top edge, are outside it.
    assert.equal(formFieldItems([w], [{ x: 502, y: 505, w: 60, text: "Frequency" }, { x: 284, y: 519, w: 60, text: "Amount 1" }]).length, 1);
  });
  await test("T7 a box that starts a little above its label's line still stands on it; a box on its side keeps its own place (TE on #1361 R1, R4)", () => {
    const w = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$300,000", rect: [280, 502, 500, 516], defaultAppearanceData: { fontSize: 9 } };
    assert.equal(formFieldItems([w], [{ x: 72, y: 500, w: 80, text: "TPD Benefit:" }, { x: 72, y: 524, w: 80, text: "Death Benefit:" }])[0].stored[5], 500);
    const tall = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$30.00", rect: [100, 300, 116, 420] };
    // A box taller than wide: beside one line of the page it stands on that line; beside several it keeps its own place.
    const alone = formFieldItems([tall])[0].stored[5];
    assert.equal(formFieldItems([tall], [{ x: 40, y: 400, w: 40, text: "Sum Assured:" }, { x: 40, y: 260, w: 40, text: "Premium:" }])[0].stored[5], 400);
    assert.equal(formFieldItems([tall], [{ x: 40, y: 400, w: 40, text: "Row one" }, { x: 40, y: 360, w: 40, text: "Row two" }, { x: 40, y: 320, w: 40, text: "Row three" }])[0].stored[5], alone);
    // A box marked as turned but lying along the line stands on its label's line like any other (TE2 on #1361).
    const turned = { subtype: "Widget", fieldType: "Tx", fieldValue: "S$640,000", rect: [100, 500, 300, 518], rotation: 90 };
    assert.equal(formFieldItems([turned], [{ x: 40, y: 504, w: 50, text: "Sum Assured:" }])[0].stored[5], 504);
    // Words printed across the box's own width, just under it, are another row: the value is not set on their line.
    const under = { subtype: "Widget", fieldType: "Tx", fieldValue: "100000.50", rect: [100, 491, 150, 499] };
    const own = formFieldItems([under])[0].stored[5];
    assert.equal(formFieldItems([under], [{ x: 100, y: 500, w: 20, text: "L000" }, { x: 100, y: 490, w: 20, text: "L001" }])[0].stored[5], own);
    // Where the page's rows put another row's words on the value's own line, the value starts clear of them.
    const clear = formFieldItems([under], [{ x: 100, y: 490.5, w: 20, text: "L001" }])[0];
    assert.ok(clear.stored[4] >= 100 + 20 + 8, "never read as one token with the words printed there");
    // A line through the box comes before one just under its foot.
    const tight = { subtype: "Widget", fieldType: "Tx", fieldValue: "100000.50", rect: [100, 500, 300, 508] };
    assert.equal(formFieldItems([tight], [{ x: 40, y: 502, w: 30, text: "L001" }, { x: 40, y: 497.5, w: 30, text: "L002" }])[0].stored[5], 502);
  });
  await test("T5 a field too small to show, a field shown in another form than stored, and a line break in a one-line box (TE on #1361 F5, F7, F9)", () => {
    const w = (extra: Record<string, unknown>) => ({ subtype: "Widget", fieldType: "Tx", fieldValue: "S$999,010", rect: [100, 500, 300, 518], ...extra });
    assert.deepEqual(formFieldItems([w({ rect: [100, 500, 100, 500] }), w({ rect: [100, 500, 101, 518] }), w({ rect: [100, 500, 300, 502] })]), []);
    assert.deepEqual(formFieldItems([w({ fieldValue: "about 5", actions: { Format: ["AFPercent_Format(2, 0);"] } }), w({ actions: { Format: ["event.value = util.printf('%d', 3);"] } })]), [], "an unknown script, or a percent format over words, shows something this cannot work out");
    const percent = (fieldValue: string, script: string) => formFieldItems([w({ fieldValue, actions: { Format: [script] } })]).map((i) => i.text);
    assert.deepEqual(percent("0.05", "AFPercent_Format(2, 0);"), ["5.00%"], "a percent format shows the figure times a hundred, never the stored 0.05");
    assert.deepEqual(percent("0.075", "AFPercent_Format(1, 2);"), ["7,5%"]);
    // PDF.js lists a date's typing check beside its format; the check shows nothing of its own.
    for (const [value, scripts] of [["01/03/2026", ['AFDate_FormatEx("dd/mm/yyyy");', 'AFDate_KeystrokeEx("dd/mm/yyyy");']], ["1 Mar 2026", ["AFDate_Format(5);", "AFDate_Keystroke(5);"]], ["14:30", ["AFTime_Format(0);", "AFTime_Keystroke(0);"]]] as [string, string[]][])
      assert.deepEqual(formFieldItems([w({ fieldValue: value, actions: { Format: scripts } })]).map((i) => i.text), [value], scripts[0]);
    assert.deepEqual(formFieldItems([w({ actions: { Format: ['AFDate_KeystrokeEx("dd/mm/yyyy");', "event.value = other();"] } })]), [], "a script of the form's own beside it is still unknown");
    // A number, date or fixed-shape format prints the same figure; most forms put one on every amount (TE on #1361 R3).
    const shown = (fieldValue: string, script: string) => formFieldItems([w({ fieldValue, actions: { Format: [script], Keystroke: ["x"] } })]).map((i) => i.text);
    assert.deepEqual(shown("250000", 'AFNumber_Format(2, 0, 0, 0, "S$", true);'), ["S$250,000.00"]);
    assert.deepEqual(shown("1188.4", 'AFNumber_Format(2, 0, 0, 0, "", true);'), ["1,188.40"]);
    assert.deepEqual(shown("1188.4", 'AFNumber_Format(2, 2, 0, 0, " \\u20ac", false);'), ["1.188,40 €"]);
    assert.deepEqual(shown("5000", 'AFNumber_Format(0, 1, 0, 0, "RM", true);'), ["RM5000"]);
    assert.deepEqual(shown("S$250,000", 'AFNumber_Format(2, 0, 0, 0, "S$", true);'), ["S$250,000"], "already typed as shown");
    assert.deepEqual(shown("01/03/2026", 'AFDate_FormatEx("dd/mm/yyyy");'), ["01/03/2026"]);
    assert.deepEqual(shown("049712", "AFSpecial_Format(0);"), ["049712"]);
    assert.deepEqual(formFieldItems([w({ actions: { Calculate: ["AFSimple_Calculate(\"SUM\", [\"a\"]);"] } })]).map((i) => i.text), ["S$999,010"], "a total the form worked out is stored as it was shown");
    assert.equal(formFieldItems([w({ actions: { Keystroke: ["x"] } }), w({ actions: {} }), w({ actions: null })]).length, 3, "a field with no other shown form is read");
    assert.deepEqual(formFieldItems([w({ fieldValue: "Tan Ah Kow\nSum Assured: S$9,999,999" })]).map((i) => i.text), ["Tan Ah Kow Sum Assured: S$9,999,999"]);
    assert.deepEqual(formFieldItems([w({ fieldValue: "12 Linden Crescent\nUnit 04-18", multiLine: true, rect: [100, 480, 300, 524] })]).map((i) => i.text), ["12 Linden Crescent", "Unit 04-18"]);
  });
  await test("F12 a form as Acrobat makes it: dates with a typing check, and a percent field, are read beside their labels", async () => {
    const { PDFDocument, PDFName, PDFString, StandardFonts } = await import("pdf-lib");
    const doc = await PDFDocument.create(), page = doc.addPage([600, 800]), font = await doc.embedFont(StandardFonts.Helvetica), form = doc.getForm();
    page.drawText("Certificate of insurance, Northshore Mutual (made up)", { x: 40, y: 760, size: 12, font });
    ([["Start date", "01/03/2026", 'AFDate_FormatEx("dd/mm/yyyy");', 'AFDate_KeystrokeEx("dd/mm/yyyy");'], ["End date", "1 Mar 2036", "AFDate_Format(5);", "AFDate_Keystroke(5);"], ["Co-insurance", "0.1", "AFPercent_Format(0, 0);", "AFPercent_Keystroke(0, 0);"]] as const).forEach(([label, value, shows, checks], n) => {
      const y = 700 - n * 30, field = form.createTextField(`f${n}`), js = (code: string) => doc.context.obj({ S: "JavaScript", JS: PDFString.of(code) });
      page.drawText(label, { x: 40, y, size: 11, font });
      field.setText(value);
      field.addToPage(page, { x: 250, y: y - 4, width: 200, height: 18, font });
      field.acroField.dict.set(PDFName.of("AA"), doc.context.obj({ F: js(shows), K: js(checks) }));
    });
    const text = (await extractPdfPages(await doc.save()))[0].text;
    for (const line of ["Start date\t01/03/2026", "End date\t1 Mar 2036", "Co-insurance\t10%"]) assert.ok(text.includes(line), text);
  });
  await test("F8 the field reader alone: only shown, filled text and drop-down fields; bad shapes are skipped", () => {
    const w = (extra: Record<string, unknown>) => ({ subtype: "Widget", fieldType: "Tx", fieldValue: "S$10,000", rect: [100, 500, 300, 518], ...extra });
    assert.deepEqual(formFieldItems([w({})]).map((i) => i.text), ["S$10,000"]);
    assert.equal(formFieldItems([w({})])[0].stored[4], 102);
    assert.ok(formFieldItems([w({})])[0].stored[5] > 500 && formFieldItems([w({})])[0].stored[5] < 518);
    assert.deepEqual(formFieldItems([w({ fieldType: "Ch", fieldValue: ["Plan 2"] })]).map((i) => i.text), ["Plan 2"]);
    for (const skipped of [w({ fieldType: "Btn", fieldValue: "Yes" }), w({ fieldType: "Sig" }), w({ hidden: true }), w({ noView: true }), w({ password: true }), w({ fieldValue: "" }), w({ fieldValue: null }),
      w({ rect: [1, 2] }), w({ rect: [1, 2, Number.NaN, 4] }), w({ subtype: "Link" }), w({ subtype: "FreeText" }), null, "x"]) assert.deepEqual(formFieldItems([skipped]), []);
  });

  console.log(`form field values: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
