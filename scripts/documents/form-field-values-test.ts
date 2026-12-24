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
async function formPdf(title: string, rows: Row[], opts: { flatten?: boolean; rotate?: number } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  page.drawText(title, { x: 72, y: 790, size: 15, font });
  const form = pdf.getForm();
  let y = 740;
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
    }
    y -= row.kind === "multiline" ? 60 : 28;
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
