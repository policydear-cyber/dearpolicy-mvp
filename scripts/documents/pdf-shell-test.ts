/** A PDF that only carries other documents, and an Adobe form that shows "Please wait...", are explained for what they are;
 * a document read normally that also has others attached says so. Made-up files; no model.
 *   node --import tsx scripts/documents/pdf-shell-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import { attachedDocuments, attachedNote, pdfShellProblem } from "@/lib/documents/pdf-shell";
import { extractPdfPages } from "@/lib/documents/pdf";
import { ADOBE_FORM_MESSAGE, ATTACHMENTS_ONLY_MESSAGE, USER_ACTIONABLE_PROCESSING_ERRORS } from "@/lib/documents/processing-errors";
import { attachedDocumentsAdvice, failedDocumentAdvice, failedDocumentChatAdvice } from "@/lib/documents/failure-advice";

let passed = 0; const failures: string[] = [];
const test = async (name: string, run: () => Promise<void> | void) => { try { await run(); passed++; console.log("  ok  " + name); } catch (e) { failures.push(name); console.log(`  FAIL ${name}: ${(e as Error).message.slice(0, 300)}`); } };
async function pdf(lines: string[], inside: Record<string, Uint8Array> = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842]);
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 780 - i * 18, size: 10, font }));
  for (const [name, data] of Object.entries(inside)) await doc.attach(data, name);
  return doc.save();
}
const verdict = async (bytes: Uint8Array) => { const attached = await attachedDocuments(bytes); return { attached, problem: pdfShellProblem(await extractPdfPages(bytes), attached) }; };
const SCHEDULE = ["Harbour Insurance (fictitious)", "Policy Schedule", "Policy number: P-1234", "Life assured: Ada Cole", "Death benefit   S$100,000", "Critical illness benefit   S$50,000", "Annual premium   S$420.00"];
const xml = new TextEncoder().encode("<?xml version=\"1.0\"?><invoice/>                ");

async function main() {
  const schedule = await pdf(SCHEDULE);
  await test("A1 a portfolio, or a near-empty page with documents inside, says to upload what is inside", async () => {
    assert.deepEqual(await verdict(await pdf(["For the best experience, open this PDF portfolio in", "Acrobat X or Adobe Reader X, or later."], { "s.pdf": schedule })), { attached: 1, problem: ATTACHMENTS_ONLY_MESSAGE });
    assert.deepEqual(await verdict(await pdf(["Your documents are attached."], { "s.pdf": schedule, "t.pdf": await pdf(["Policy wording"]) })), { attached: 2, problem: ATTACHMENTS_ONLY_MESSAGE });
  });
  await test("A2 an Adobe form is said to be one", async () => {
    const form = await pdf(["Please wait...", "If this message is not eventually replaced with the proper contents of the document, your PDF", "viewer may not be able to display this type of document."]);
    assert.equal((await verdict(form)).problem, ADOBE_FORM_MESSAGE);
  });
  await test("A3 a policy with documents inside is read, and the ones inside are named as not read", async () => {
    assert.deepEqual(await verdict(await pdf(SCHEDULE, { "s.pdf": schedule })), { attached: 1, problem: null });
    assert.match(attachedNote(1)!, /^This PDF has another document attached inside it, which DearPolicy did not read\./);
    assert.match(attachedNote(3)!, /3 other documents .*save each one/);
    assert.equal(attachedNote(0), null);
  });
  await test("A6 a document pinned to a page as a paper clip counts, once", async () => {
    const doc = await PDFDocument.load(await pdf(["See the paper clip."])), page = doc.getPage(0);
    const file = doc.context.register(doc.context.stream(schedule, { Type: "EmbeddedFile" }));
    const clip = (n: number) => doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [n, 10, n + 20, 30], FS: { Type: "Filespec", F: PDFString.of("s.pdf"), EF: { F: file } } }));
    page.node.set(PDFName.of("Annots"), doc.context.obj([clip(10), clip(50)]));
    assert.deepEqual(await verdict(await doc.save()), { attached: 1, problem: ATTACHMENTS_ONLY_MESSAGE });
  });
  await test("A4 an ordinary PDF, a data file inside, a scan and a mention of the notice change nothing", async () => {
    assert.deepEqual(await verdict(schedule), { attached: 0, problem: null });
    assert.deepEqual(await verdict(await pdf(SCHEDULE, { "data.xml": xml })), { attached: 0, problem: null });
    assert.equal((await verdict(await pdf(["Short page."], { "data.xml": xml }))).problem, null, "too little text keeps its own reason");
    assert.equal(pdfShellProblem([{ text: "", imageCount: 1 }], 2), null, "a scan is read from its picture");
    const long = SCHEDULE.join("\n").repeat(12) + "\nPlease open this PDF portfolio in Adobe Reader.";
    assert.equal(pdfShellProblem([{ text: long, imageCount: 0 }], 1), null);
  });
  await test("A5 the Documents page and chat give a step that can work, never the same file again", () => {
    for (const [message, kind, step] of [[ATTACHMENTS_ONLY_MESSAGE, "attachments", /save each document inside it/], [ADOBE_FORM_MESSAGE, "adobe_form", /print it to PDF/]] as const) {
      assert.ok(USER_ACTIONABLE_PROCESSING_ERRORS.has(message));
      const card = failedDocumentAdvice(message, { hasPages: false }), chat = failedDocumentChatAdvice(message, { hasPages: false });
      assert.deepEqual([card.kind, card.nextStep, chat.kind], [kind, "upload_another", kind]);
      assert.match(card.hint, step); assert.match(chat.step, step); assert.ok(!card.reason.includes("Open it"), "a member sees the reason only");
    }
  });
  await test("A7 a document that was read says so on its card, wherever the note stands", () => {
    for (const n of [1, 3]) for (const message of [`Ready. ${attachedNote(n)}`, `Ready. Page 4 could not be read, so anything printed only there is not available. ${attachedNote(n)} The pages are out of order in the file; DearPolicy read them in their printed order.`]) {
      const card = attachedDocumentsAdvice(message)!;
      assert.equal(`${card.what} ${card.next}`, attachedNote(n), message);
    }
    for (const message of ["Ready.", null, "Ready. This PDF has 2 pages."]) assert.equal(attachedDocumentsAdvice(message), null);
    const page = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(page, /const attached = !processing && policy\.processing_status === "ready" \? attachedDocumentsAdvice\(policy\.processing_message\) : null;/);
    assert.match(page, /\{attached && <div [^>]*data-testid="attached-not-read"/);
  });
  console.log(`pdf shell: ${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}
main();
