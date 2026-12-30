/**
 * Every way an upload, or the reading after it, can go wrong, and what the household is told: a specific message in
 * plain words, the page numbers of any page not read, and the retry path where one exists. A document with a page not
 * read is never labelled or summed up as fully read (lib/documents/upload-problems.ts).
 *
 * Offline: no database server (PGlite), no network (fetch and XMLHttpRequest are mocked), no model, no OCR provider
 * (Baidu is pointed at a mocked network that fails; no AI reader key is set). Made-up documents only.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY|BAIDU|OCR_|DETERMINISTIC|CHAOS/i.test(k)) delete process.env[k];
const realFetch = globalThis.fetch;
globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;

import * as errors from "@/lib/documents/processing-errors";
import { ACCEPTED_FORMATS_MESSAGE, DAMAGED_DOCX_MESSAGE, DAMAGED_PDF_MESSAGE, NOT_A_REAL_PDF_MESSAGE, validateDocumentUpload } from "@/lib/documents/formats";
import { failedDocumentAdvice, unreadablePagesAdvice, notReadPagesAdvice } from "@/lib/documents/failure-advice";
import { POLL_LIMIT_MS, pollDelay } from "@/lib/documents/poll-schedule";
import { LONG_WAIT_MINUTES, CHANGE_NOT_CONFIRMED, UPLOAD_COPY, documentReadLabel, isReadingFinishedLine, isReadingNotice, mayHaveArrived, pageList, readingNotice, readingFinishedSummary, readingWaitCopy, unreadPageNumbers, uploadFailureMessage } from "@/lib/documents/upload-problems";
import { customerError, customerMessage } from "@/components/customer-text";
import { FINISH_LIMIT_MS, SILENCE_LIMIT_MS, answerLimitMs, START_LIMIT_MS, UploadError, uploadPolicyDocument } from "@/components/upload-document";

void realFetch;
/** One made-up database for the whole file (the spend check before any reading, and the Home count). */
let database: Promise<import("@electric-sql/pglite").PGlite> | null = null;
const installed = () => (database ??= import("../r6/fixture").then((f) => f.installDatabase()));
const MB = 1024 * 1024;
const name = (_doc: unknown) => "Made-up Travel Certificate";
/** Every message a household sees passes the screen guard unchanged: no raw text, code or internal word. */
const shown = (message: string) => { assert.equal(customerMessage(message, "FALLBACK"), message, "the screen guard would hide: " + message); return message; };
/** Never the file's fault for a failure on our side. */
const notBlamingFile = (message: string) => assert.doesNotMatch(message, /clearer|damaged|corrupt|your file is|invalid file|re-?export|re-?save/i, message);

// ---------------------------------------------------------------------------------------------------------------------
// The browser upload (components/upload-document.ts) with fetch and XMLHttpRequest mocked.

type Reply = { status: number; body?: unknown; text?: string } | "network";
function mockFetch(replies: Record<string, Reply>) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    const key = String(url);
    calls.push(key);
    const reply = replies[key];
    if (!reply || reply === "network") throw new TypeError("Failed to fetch");
    const text = reply.text ?? JSON.stringify(reply.body ?? {});
    return new Response(text, { status: reply.status, headers: { "content-type": reply.text ? "text/html" : "application/json" } });
  }) as typeof fetch;
  return calls;
}
type XhrOutcome = { status: number; text?: string } | "error" | "timeout";
function mockXhr(outcome: XhrOutcome) {
  class FakeXhr {
    status = 0; responseText = "";
    upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number }) => void } = {};
    onload?: () => void; onerror?: () => void; ontimeout?: () => void;
    open() {} setRequestHeader() {}
    send(body: Blob) {
      queueMicrotask(() => {
        if (outcome === "error") return this.onerror?.();
        if (outcome === "timeout") return this.ontimeout?.();
        this.upload.onprogress?.({ lengthComputable: true, loaded: body.size });
        this.status = outcome.status; this.responseText = outcome.text ?? "";
        this.onload?.();
      });
    }
  }
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = FakeXhr;
}
const pdfFile = (bytes = 2048) => new File([new Uint8Array(bytes)], "made-up-schedule.pdf", { type: "application/pdf" });
const signed = { status: 200, body: { token: "t", mode: "signed-url", uploadUrl: "https://storage.example/put", method: "PUT" } };
const parts = { status: 200, body: { token: "t", mode: "parts", partUrl: "/api/policies/upload/part", partBytes: 4 * MB } };
async function uploadError(file: File): Promise<UploadError> {
  try { await uploadPolicyDocument(file); } catch (error) { assert.ok(error instanceof UploadError, String(error)); return error; }
  throw new Error("the upload was expected to fail");
}

const page0 = () => readFileSync("app/policies/page.tsx", "utf8");
test("network error during upload: never the browser's raw 'Failed to fetch', and says the file wasn't saved", async () => {
  mockFetch({});
  const atStart = await uploadError(pdfFile());
  assert.equal(atStart.message, UPLOAD_COPY.connectionLost);
  assert.doesNotMatch(atStart.message, /fetch|network ?error|load failed/i);
  // What the Documents page shows (customerError keeps a plain message and hides anything else).
  assert.equal(customerError(atStart, "FALLBACK"), UPLOAD_COPY.connectionLost);
  notBlamingFile(shown(atStart.message));

  mockFetch({ "/api/policies/upload/start": signed });
  mockXhr("error");
  assert.equal((await uploadError(pdfFile())).message, UPLOAD_COPY.connectionLost);
  mockXhr("timeout");
  const slow = await uploadError(pdfFile());
  assert.equal(slow.message, UPLOAD_COPY.timedOut);
  notBlamingFile(shown(slow.message));

  // The connection drops at the last step: the file may have arrived, so the step is to look before uploading again.
  mockFetch({ "/api/policies/upload/start": signed });
  mockXhr({ status: 200 });
  const atFinish = await uploadError(pdfFile());
  assert.equal(atFinish.message, UPLOAD_COPY.connectionLostAtFinish);
  assert.match(atFinish.message, /Refresh the page/);
  shown(atFinish.message);
});

test("no answer at all: every step of an upload ends by itself, and a slow file that keeps moving is never cut off", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); await new Promise((r) => setImmediate(r)); };
  /** Awake time passes in small steps; a phone asleep jumps. */
  const awake = async (ms: number) => { for (let left = ms; left > 0; left -= 1000) t.mock.timers.tick(Math.min(1000, left)); await settle(); };
  const asleep = async (ms: number) => { t.mock.timers.setTime(Date.now() + ms); await settle(); };
  const silentFetch = (answers: Record<string, unknown>) => { globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    if (answers[String(url)]) return new Response(JSON.stringify(answers[String(url)]), { status: 200 });
    return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  }) as typeof fetch; };
  const message = (state: { error?: UploadError }) => state.error?.message;
  const run = async (size = 1_000_000) => { const state: { error?: UploadError; done?: boolean } = {}; void uploadPolicyDocument(pdfFile(size)).then(() => { state.done = true; }, (e) => { state.error = e; }); await settle(); return state; };

  silentFetch({});
  const start = await run();
  await awake(59_000);
  assert.equal(start.error, undefined);
  await awake(1_000);
  assert.equal(message(start), UPLOAD_COPY.connectionLost);

  let xhr!: { upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number }) => void }; onload?: () => void; status: number; aborted: boolean };
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = class { status = 0; responseText = ""; upload = {}; aborted = false; constructor() { xhr = this; } open() {} setRequestHeader() {} send() {} abort() { this.aborted = true; } };
  const moved = (loaded: number) => xhr.upload.onprogress?.({ lengthComputable: true, loaded });
  silentFetch({ "/api/policies/upload/start": signed.body });

  // Never a byte out: the wait counts from the send itself.
  const nothing = await run();
  await awake(115_000); assert.equal(nothing.error, undefined);
  await awake(10_000); assert.equal(message(nothing), UPLOAD_COPY.timedOut);

  // The file: slow for twenty minutes, then silence part-way. Before this, the page said "Uploading… 80%" for good.
  const sending = await run();
  for (let i = 1; i <= 11; i++) { await awake(110_000); moved(i * 80_000); }
  assert.equal(sending.error, undefined, "twenty minutes of slow progress goes on");
  await awake(125_000);
  assert.equal(message(sending), UPLOAD_COPY.timedOut);
  assert.equal(xhr.aborted, true, "nothing goes on being sent after the page said it stopped");

  // Every byte handed over is not every byte gone: the last few MB wait in the device's own buffer, and storage takes its
  // time. These three finished on main and were stopped at two minutes (Test engineer 1, PR 1610).
  const buffered = await run(3_500_000);
  moved(3_500_000); await awake(400_000);
  assert.equal(buffered.error, undefined, "3.5 MB at 20 KB a second has nearly three minutes of silence, and more to spare");
  xhr.status = 200; xhr.onload?.(); await settle();
  await awake(FINISH_LIMIT_MS);
  assert.equal(message(buffered), UPLOAD_COPY.connectionLostAtFinish, "it went on to the last step");
  const slowStorage = await run(400_000);
  moved(400_000); await awake(150_000);
  assert.equal(slowStorage.error, undefined);
  await awake(answerLimitMs(400_000) - 150_000 + 5_000);
  assert.equal(message(slowStorage), UPLOAD_COPY.timedOut, "and this wait ends too");
  assert.ok(answerLimitMs(50 * MB) <= 20 * 60_000, "even for the largest file");

  // A phone that slept: the wait starts again on waking, as often as it sleeps.
  const slept = await run();
  moved(400_000);
  for (let i = 0; i < 3; i++) { await awake(100_000); await asleep(135_000); }
  await awake(100_000);
  assert.equal(slept.error, undefined);
  await awake(30_000);
  assert.equal(message(slept), UPLOAD_COPY.timedOut);

  // Sent, and no word on whether it was taken in: it may have arrived. The page waits longer than the server may take.
  const allowed = Number(/maxDuration = (\d+)/.exec(readFileSync("app/api/policies/upload/finalize/route.ts", "utf8"))![1]) * 1000;
  const reread = Number(/maxDuration = (\d+)/.exec(readFileSync("app/api/policies/reprocess/route.ts", "utf8"))![1]) * 1000;
  const finishing = await run();
  xhr.status = 200; xhr.onload?.(); await settle();
  await awake(Math.max(allowed, reread) + 5_000);
  assert.equal(finishing.error, undefined);
  await awake(30_000);
  assert.equal(message(finishing), UPLOAD_COPY.connectionLostAtFinish);
});

test("the server returning 500 (or a gateway page): our side's plain copy, never a code or raw text", async () => {
  mockFetch({ "/api/policies/upload/start": { status: 500, body: { error: "relation \"policies\" does not exist" } } });
  const start = await uploadError(pdfFile());
  assert.equal(start.message, UPLOAD_COPY.startFailed);
  assert.equal(start.status, 500);
  notBlamingFile(shown(start.message));

  mockFetch({ "/api/policies/upload/start": signed });
  mockXhr({ status: 503, text: "<html>Service Unavailable</html>" });
  const storage = await uploadError(pdfFile());
  assert.equal(storage.message, UPLOAD_COPY.storageFailed);
  notBlamingFile(shown(storage.message));

  mockFetch({ "/api/policies/upload/start": signed, "/api/policies/upload/finalize": { status: 504, text: "<html>An error occurred with your deployment FUNCTION_INVOCATION_TIMEOUT</html>" } });
  mockXhr({ status: 200 });
  const finish = await uploadError(pdfFile());
  assert.equal(finish.message, UPLOAD_COPY.finishFailed);
  assert.doesNotMatch(finish.message, /504|FUNCTION|deployment/);
  notBlamingFile(shown(finish.message));

  // The local parts driver: a refused part says the server's own plain words; a broken one says ours.
  mockFetch({ "/api/policies/upload/start": parts });
  mockXhr({ status: 409, text: JSON.stringify({ error: UPLOAD_COPY.interrupted }) });
  assert.equal((await uploadError(pdfFile())).message, UPLOAD_COPY.interrupted);
  mockXhr({ status: 500, text: "Internal Server Error" });
  assert.equal((await uploadError(pdfFile())).message, UPLOAD_COPY.storageFailed);
});

test("a refusal the server explains (4xx) is shown in its own words", async () => {
  const refusal = `".txt" is not a supported file extension. ${ACCEPTED_FORMATS_MESSAGE}`;
  mockFetch({ "/api/policies/upload/start": { status: 400, body: { error: refusal, reasonCode: "UNSUPPORTED_EXTENSION" } } });
  assert.equal((await uploadError(new File(["x".repeat(20)], "notes.txt", { type: "text/plain" }))).message, refusal);
  // A 4xx with no message is still ours to explain, never empty.
  assert.equal(uploadFailureMessage("finalize", { status: 409, serverMessage: "" }), UPLOAD_COPY.finishFailed);
});

test("a file over the size limit, or empty, is refused before anything is sent", async () => {
  const calls = mockFetch({});
  const big = new File([new Uint8Array(1)], "big.pdf", { type: "application/pdf" });
  Object.defineProperty(big, "size", { value: 51 * MB });
  assert.match((await uploadError(big)).message, /^Files must be 50 MB or smaller\. Split the document or export it at a lower resolution/);
  assert.match((await uploadError(new File([], "empty.pdf", { type: "application/pdf" }))).message, /empty/);
  assert.equal(calls.length, 0, "nothing is sent for a file refused in the browser");
  // The same refusal from storage (413) says the limit and the way forward too.
  mockFetch({ "/api/policies/upload/start": signed });
  mockXhr({ status: 413 });
  assert.match((await uploadError(pdfFile())).message, /^Files must be 50 MB or smaller\. Split the document/);
  // And on the server: the shared check refuses it by size with its reason code.
  const v = validateDocumentUpload({ filename: "big.pdf", mimeType: "application/pdf", byteSize: 51 * MB, bytes: new Uint8Array(8), maxBytes: 50 * MB });
  assert.equal(v.valid, false);
  assert.equal(!v.valid && v.reasonCode, "FILE_TOO_LARGE");
});

// ---------------------------------------------------------------------------------------------------------------------
// Files that really are invalid: refused at upload, saying what would work.

test("a file that is not a PDF or image is refused, saying what DearPolicy accepts", () => {
  const cases: [string, string, Uint8Array][] = [
    ["notes.txt", "text/plain", new TextEncoder().encode("Made-up notes, not a document at all")],
    ["setup.exe", "application/octet-stream", new Uint8Array([0x4d, 0x5a, 0, 0, 0, 0, 0, 0, 0, 0])],
    ["photos.zip", "application/zip", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0])],
  ];
  for (const [filename, mimeType, bytes] of cases) {
    const v = validateDocumentUpload({ filename, mimeType, byteSize: bytes.length, bytes, maxBytes: 50 * MB });
    assert.equal(v.valid, false, filename);
    if (!v.valid) assert.ok(v.message.endsWith(ACCEPTED_FORMATS_MESSAGE), filename + ": " + v.message);
  }
  // Named .pdf but not one: said as what the person thinks it is.
  const fake = new TextEncoder().encode("<html>a saved web page</html>");
  const v = validateDocumentUpload({ filename: "schedule.pdf", mimeType: "application/pdf", byteSize: fake.length, bytes: fake, maxBytes: 50 * MB });
  assert.equal(!v.valid && v.message, NOT_A_REAL_PDF_MESSAGE);
});

test("a PDF with its start cut off is called damaged, with a fresh copy as the fix; a file that only mentions PDF words is not (TE2 r54 #4)", () => {
  const enc = (t: string) => new TextEncoder().encode(t);
  const body = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\nxref\n0 3\ntrailer\n<< /Root 1 0 R >>\nstartxref\n120\n%%EOF\n";
  const check = (filename: string, bytes: Uint8Array) => validateDocumentUpload({ filename, mimeType: "application/pdf", byteSize: bytes.length, bytes, maxBytes: 50 * MB });
  // Header lost, body kept.
  for (const bytes of [enc(body), enc("\x00\x00garbage" + body), enc("junk before the header\n%PDF-1.7\n" + body.slice(0, 40))]) {
    const v = check("Schedule.pdf", bytes);
    assert.equal(!v.valid && v.message, DAMAGED_PDF_MESSAGE);
    assert.equal(!v.valid && v.reasonCode, "CORRUPTED_FILE");
  }
  // A piece cut from a PDF's middle: no header, no end marker, only its objects (TE2 r54 fixture shape).
  const middle = new Uint8Array([0x47, 0xac, 0xd9, 0xc3, 0x2f, 0x92, 0x01, 0x40, ...enc("\nendstream\nendobj\n4 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n5 0 obj\n<< /Length 80 >>\nstream\n"), 0x9c, 0x01]);
  assert.equal((check("s-broken.pdf", middle) as { message: string }).message, DAMAGED_PDF_MESSAGE);
  // A web page or text that names PDF words is still "not a real PDF" (Critic #1070 LOW).
  for (const t of ["<html>How to fix a PDF with no %%EOF marker</html>", "Notes: endobj is a PDF keyword.", "<p>Save as %PDF-1.7 or newer; files end with %%EOF and endobj marks an object.</p>"]) assert.equal(!check("notes.pdf", enc(t)).valid && (check("notes.pdf", enc(t)) as { message: string }).message, NOT_A_REAL_PDF_MESSAGE, t);
  // A zip renamed .pdf keeps its own message; a real PDF still passes; another extension is never called a damaged PDF.
  assert.equal((check("x.pdf", new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0])) as { message: string }).message, NOT_A_REAL_PDF_MESSAGE);
  assert.equal(check("ok.pdf", enc("%PDF-1.7\n" + body)).valid, true);
  const other = validateDocumentUpload({ filename: "scan.txt", mimeType: "text/plain", byteSize: body.length, bytes: enc(body), maxBytes: 50 * MB });
  assert.ok(!other.valid && other.message !== DAMAGED_PDF_MESSAGE);
});

test("a damaged Word file is called a damaged Word file, never an archive (TE2 r59 #3)", () => {
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const check = (filename: string, bytes: Uint8Array, mimeType = DOCX) => validateDocumentUpload({ filename, mimeType, byteSize: bytes.length, bytes, maxBytes: 50 * MB });
  const brokenZip = new Uint8Array([0x50, 0x4b, 3, 4, 0x14, 0, 0, 0, 8, 0, 0x21, 0x00, 0xde, 0xad, 0xbe, 0xef]);
  const v = check("Policy.docx", brokenZip);
  assert.equal(!v.valid && v.message, DAMAGED_DOCX_MESSAGE);
  assert.equal(!v.valid && v.reasonCode, "CORRUPTED_FILE");
  // A zip named .zip is still an archive; a rar named .docx is not called a Word file.
  assert.match((check("docs.zip", brokenZip, "application/zip") as { message: string }).message, /Archives are not accepted/);
  const rar = new TextEncoder().encode("Rar!\x1a\x07\x00 more bytes here");
  assert.notEqual((check("Policy.docx", rar) as { message: string }).message, DAMAGED_DOCX_MESSAGE);
});

test("an over-long file name is the one start refusal that names the fix; other bad requests are ours", async () => {
  const { POST } = await import("@/app/api/policies/upload/start/route");
  const { NextRequest } = await import("next/server");
  const call = async (body: unknown) => {
    const response = await POST(new NextRequest("http://localhost/api/policies/upload/start", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } }));
    return { status: response.status, body: await response.json() as { error: string; reasonCode?: string } };
  };
  const long = await call({ filename: "a".repeat(300) + ".pdf", mimeType: "application/pdf", byteSize: 100 });
  assert.equal(long.status, 400);
  assert.equal(long.body.error, UPLOAD_COPY.nameTooLong);
  shown(long.body.error);
  const garbled = await call({ filename: "x.pdf", byteSize: "lots" });
  assert.equal(garbled.body.error, UPLOAD_COPY.startFailed);
});

test("the upload routes answer a server error with our side's copy, and a gone family member plainly", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  for (const [route, copy] of [["app/api/policies/upload/route.ts", "finishFailed"], ["app/api/policies/upload/start/route.ts", "startFailed"],
    ["app/api/policies/upload/finalize/route.ts", "finishFailed"], ["app/api/policies/upload/part/route.ts", "interrupted"]] as const) {
    const source = read(route);
    assert.match(source, new RegExp(String.raw`status === 500\) return NextResponse\.json\(\{ error: UPLOAD_COPY\.${copy} \}`), route);
    assert.doesNotMatch(source, /"Upload failed"|"Invalid upload part\."|Please try again\./, route);
  }
  assert.match(read("app/api/policies/upload/accept.ts"), /FamilyMemberNotFound\) \{ reject\(\); return NextResponse\.json\(\{ error: UPLOAD_COPY\.memberGone \}/);
  for (const message of Object.values(UPLOAD_COPY)) { shown(message); assert.doesNotMatch(message, /--|—|e\.g\./); }
  for (const message of [UPLOAD_COPY.connectionLost, UPLOAD_COPY.timedOut, UPLOAD_COPY.storageFailed, UPLOAD_COPY.startFailed, UPLOAD_COPY.finishFailed, UPLOAD_COPY.interrupted]) {
    notBlamingFile(message);
    assert.match(message, /Nothing is wrong with your file\./);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// Reading: what the stored outcome says on the Documents page.

async function pdfWith(pageKinds: ("text" | "scan" | "blank")[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  // A tiny made-up "scan": a 2x2 PNG drawn over the page, with no text layer.
  const png = await pdf.embedPng(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR42mP8z8DwnwEJMDGgAcwFAI/AAf+qJ1N2AAAAAElFTkSuQmCC", "base64"));
  for (const kind of pageKinds) {
    const page = pdf.addPage([400, 400]);
    if (kind === "text") page.drawText("Made-up Insurance Co. Schedule of benefits. Hospital cash 100 per day for each night in hospital.", { x: 10, y: 300, size: 8, font });
    if (kind === "scan") page.drawImage(png, { x: 0, y: 0, width: 400, height: 400 });
  }
  return pdf.save();
}

test("an encrypted PDF: the household is asked for its password, never told the file is broken", () => {
  for (const [message, kind] of [[errors.PDF_PASSWORD_REQUIRED_MESSAGE, "password_missing"], [errors.PDF_PASSWORD_INCORRECT_MESSAGE, "password_wrong"]] as const) {
    assert.ok(errors.USER_ACTIONABLE_PROCESSING_ERRORS.has(message));
    const advice = failedDocumentAdvice(message, { hasPages: false });
    assert.equal(advice.kind, kind);
    assert.equal(advice.nextStep, "unlock");
  }
});

test("a zero-page or corrupt PDF: said to be a file that couldn't be opened, never 'try a clearer scan'", async () => {
  const { extractPdfPages } = await import("@/lib/documents/pdf");
  const empty = await (await PDFDocument.create()).save({ addDefaultPage: false });
  const shownPages = await extractPdfPages(empty);
  assert.equal(shownPages.length, 0);
  const problem = errors.noPagesProblem(shownPages.length);
  assert.ok(problem instanceof errors.UserActionableProcessingError);
  assert.equal(problem!.message, errors.UNOPENABLE_DOCUMENT_MESSAGE);
  assert.equal(errors.noPagesProblem(1), null);
  const advice = failedDocumentAdvice(errors.UNOPENABLE_DOCUMENT_MESSAGE, { hasPages: false });
  assert.equal(advice.kind, "unopenable");
  assert.doesNotMatch(advice.reason + advice.hint, /clearer scan/);
  // The reading stops on it before any reader is asked (lib/rag/ingest.ts).
  assert.match(readFileSync("lib/rag/ingest.ts", "utf8"), /const empty = ocrSourceBytes \? noPagesProblem\(pages\.length\) : null;\n\s*if \(empty\) throw empty;\n\n\s*const ocrPageNumbers/);
  // A PDF cut off part-way says so.
  assert.equal(failedDocumentAdvice(errors.INCOMPLETE_PDF_MESSAGE, { hasPages: false }).kind, "incomplete");
  await assert.rejects(extractPdfPages(new TextEncoder().encode("%PDF-1.7\nnot really a pdf")));
});

// A mocked OCR network: Baidu's host refuses every connection (it is down, or unreachable from where DearPolicy runs);
// the AI reader (a fake OpenAI-compatible host) transcribes what it is asked, and says which page it could not make out.
const OCR_ACCOUNT = "00000000-0000-4000-8000-0000000e0b01";
function mockOcrNetwork(unreadableByAi: number[]) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
    asked.push(url);
    if (!/fake-openai/.test(url)) throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect failed"), { code: "ECONNREFUSED" }) });
    const body = JSON.parse(String(init?.body ?? "{}"));
    const pagesAsked = String(body?.messages?.[1]?.content?.[1]?.text ?? "").match(/in this order: ([\d, ]+)\./)?.[1].split(",").map((n: string) => Number(n.trim())) ?? [];
    const content = JSON.stringify({ pages: pagesAsked.map((n: number) => unreadableByAi.includes(n)
      ? { pageNumber: n, text: "", orientation: "upright", rotation: 0, legibility: "unreadable" }
      : { pageNumber: n, text: `Made-up reading of page ${n}: Hospital cash 100 per day`, orientation: "upright", rotation: 0, legibility: "good" }) });
    return new Response(JSON.stringify({ id: "chatcmpl-fake", model: "gpt-6-luna", choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20 } }),
      { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return asked;
}
async function readWithMockedOcr(kinds: ("text" | "scan" | "blank")[], unreadableByAi: number[], aiReader: boolean) {
  const db = await installed();
  await db.query("INSERT INTO accounts(id,name) VALUES($1,'Made-up OCR household') ON CONFLICT DO NOTHING", [OCR_ACCOUNT]);
  Object.assign(process.env, {
    BAIDU_AISTUDIO_TOKEN: "made-up-token-not-real", BAIDU_OCR_BASE_URL: "https://fake-baidu.test", BAIDU_OCR_RESULT_HOSTS: "fake-baidu-bucket.test",
    BAIDU_OCR_POLL_INTERVAL_MS: "1", BAIDU_OCR_COOLDOWN_MS: "0", BAIDU_OCR_PROBE_STEP_MS: "0", BAIDU_OCR_CONNECT_RETRIES: "0", MODEL_RETRY_WINDOW_MS: "1000",
    READING_MODEL: "openai:gpt-6-luna", OPENAI_API_KEY: "dummy-not-a-key", OPENAI_BASE_URL: "http://fake-openai.test/v1", OCR_AI_READER: aiReader ? "on" : "off",
  });
  const asked = mockOcrNetwork(unreadableByAi);
  const bd = await import("@/lib/documents/ocr-baidu");
  bd.setBaiduTransportForTests("fetch");
  await bd.resetBaiduCooldown();
  const { extractPdfPages } = await import("@/lib/documents/pdf");
  const { completePdfPagesWithOcr } = await import("@/lib/documents/ocr");
  const bytes = await pdfWith(kinds);
  try {
    const read = await completePdfPagesWithOcr({ accountId: OCR_ACCOUNT, bytes, pages: await extractPdfPages(bytes) });
    return { read, asked };
  } finally {
    for (const k of Object.keys(process.env)) if (/BAIDU|OPENAI|READING_MODEL|OCR_AI_READER|MODEL_RETRY/.test(k)) delete process.env[k];
    await bd.resetBaiduCooldown();
  }
}
/** The page notes the reading stores (lib/rag/ingest.ts), from the pages as the readers left them. */
const storedNotes = (pages: { pageNumber: number; unreadable?: boolean; notRead?: boolean }[]) => errors.withPageNotes("Ready.", [
  errors.unreadablePagesNote(pages.filter((p) => p.unreadable && !p.notRead).map((p) => p.pageNumber)),
  errors.notReadPagesNote(pages.filter((p) => p.notRead).map((p) => p.pageNumber))]);

test("OCR down with no backup reader (Baidu refuses, the AI reader is off): the scanned pages are named as not read, never dropped", async () => {
  const { read, asked } = await readWithMockedOcr(["text", "scan", "text", "scan"], [], false);
  assert.ok(asked.some((u) => /fake-baidu/.test(u)), "Baidu was tried first");
  assert.ok(!asked.some((u) => /fake-openai/.test(u)), "the AI reader is off");
  assert.deepEqual(read.filter((p) => p.notRead).map((p) => p.pageNumber), [2, 4], "every page not read is marked, so its number is stored");
  const message = storedNotes(read);
  assert.deepEqual(unreadPageNumbers(message), [2, 4]);
  assert.equal(notReadPagesAdvice(message)?.what, "Pages 2 and 4 are scanned pages that have not been read yet, so anything printed only there is not available.");
  const label = documentReadLabel({ processing_status: "ready", processing_message: message });
  assert.equal(label.fullyRead, false);
  assert.equal(label.label, "Some pages not read");
  const summary = readingFinishedSummary([{ processing_status: "ready", processing_message: message }], name);
  assert.equal(summary.problem, true);
  assert.match(summary.text, /DearPolicy hasn't read pages 2 and 4 of Made-up Travel Certificate yet\. Answers won't use those pages until they're read\./);
  notBlamingFile(summary.text);
});

test("partial pages failed in OCR (Baidu down, the backup reader can't make out page 4): page 4 is named, page 2 is read", async () => {
  const { read, asked } = await readWithMockedOcr(["text", "scan", "text", "scan"], [4], true);
  assert.ok(asked.some((u) => /fake-baidu/.test(u)) && asked.some((u) => /fake-openai/.test(u)), "Baidu first, then the backup reader");
  assert.match(read[1].text, /Made-up reading of page 2/);
  assert.deepEqual(read.filter((p) => p.unreadable).map((p) => p.pageNumber), [4]);
  const message = storedNotes(read);
  assert.equal(message, "Ready. Page 4 could not be read, so anything printed only there is not available.");
  assert.equal(unreadablePagesAdvice(message)?.title, "A page couldn’t be read");
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: message }).label, "Some pages not read");
  assert.match(readingFinishedSummary([{ processing_status: "ready", processing_message: message }], name).text,
    /We couldn't read page 4 of Made-up Travel Certificate yet\. Answers won't use that page until it's read\./);
});

test("a blank scanned page the reader says is blank is read (nothing printed), not named as unread", async () => {
  const { read } = await readWithMockedOcr(["text", "blank", "text"], [], true);
  // A page with no text and no image needs no reader at all; it is never marked unread.
  assert.equal(read.some((p) => p.unreadable || p.notRead), false);
  assert.equal(storedNotes(read), "Ready.");
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: storedNotes(read) }).fullyRead, true);
});

test("OCR timeout or retries exhausted: our side, nothing wrong with the file, and Read again is offered", () => {
  // While the job retries, and while its one later re-read waits, the card says so instead of "under a minute".
  const retrying = readingWaitCopy("retrying"), scheduled = readingWaitCopy("retry_scheduled");
  for (const copy of [retrying, scheduled]) {
    assert.match(copy.note, /Nothing is wrong with your file\b/);
    assert.doesNotMatch(copy.eta, /under a minute/);
    shown(copy.note);
  }
  assert.match(scheduled.note, /tries again on its own/);
  assert.match(readingWaitCopy("ocr").eta, /few minutes/);
  // A normal reading promises no time (a 70-page booklet takes many minutes); once a page has watched it for a while it says it is still working.
  assert.equal(readingWaitCopy("reading_pdf").eta, "Reading now");
  assert.doesNotMatch(readingWaitCopy("reading_pdf").note + readingWaitCopy("reading_pdf").eta, /under a minute|usually/i);
  assert.match(readingWaitCopy("reading_pdf").note, /long one[^.]*many minutes/);
  assert.match(readingWaitCopy("reading_pdf", LONG_WAIT_MINUTES).title, /^Still reading/);
  assert.match(readingWaitCopy("reading_pdf", LONG_WAIT_MINUTES).note, /nothing is wrong[^.]*\.[^.]*don't need to wait/i);
  assert.equal(readingWaitCopy("reading_pdf", LONG_WAIT_MINUTES - 1).title, "Reading this document…");
  // The retry and scanned-page notes keep their own wording however long it has waited.
  assert.equal(readingWaitCopy("retrying", 30).eta, "Taking a little longer than usual");
  assert.equal(readingWaitCopy("ocr", 30).eta, "Can take a few minutes");
  // Every attempt used up, with no readable text layer to fall back on: the document failed for a service reason.
  const advice = failedDocumentAdvice(errors.DOCUMENT_READING_SERVICE_MESSAGE, { hasPages: false });
  assert.equal(advice.kind, "service");
  assert.equal(advice.nextStep, "read_again");
  assert.match(advice.reason, /Nothing is wrong with the file\./);
  notBlamingFile(advice.reason + " " + advice.hint);
  // ...and with a readable text layer: ready, its scanned pages named, the cover reading still to finish.
  const message = errors.withPageNotes(errors.DOCUMENT_READ_IN_PART_FINAL_MESSAGE, [errors.unreadablePagesNote([3, 5])]);
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: message }).fullyRead, false);
  assert.deepEqual(unreadPageNumbers(message), [3, 5]);
  // A failed document is never summed up as ready.
  const failed = readingFinishedSummary([{ processing_status: "failed", processing_message: "Analysis stopped" }], name);
  assert.equal(failed.text, "One document could not be read. See below for what to do.");
  // Without the old "Finished." opening, the page still tells this line from a refused upload, so it never gets
  // "Not uploaded." in front (Test engineer walk-through, 14 Dec).
  assert.ok(isReadingFinishedLine(failed.text));
  for (const refused of Object.values(UPLOAD_COPY)) if (typeof refused === "string") assert.ok(!isReadingFinishedLine(refused), refused);
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /\{statusIsError && !isReadingFinishedLine\(status\) && !mayHaveArrived\(status\) && <strong>Not uploaded\. <\/strong>\}/);
  // An upload that may be on file is not called "Not uploaded." either (Test engineer 1, PR 1610).
  for (const [key, text] of Object.entries(UPLOAD_COPY)) assert.equal(mayHaveArrived(text), key === "connectionLostAtFinish" || key === "finishFailed", key);
  shown(CHANGE_NOT_CONFIRMED);
  assert.ok(!/\^Finished/.test(page), "no test for the dropped opening");
});

test("partial pages failed: the card and the finished line name pages 4 and 7, and offer Read again", () => {
  const message = errors.withPageNotes("Ready.", [errors.unreadablePagesNote([7, 4])]);
  assert.equal(message, "Ready. Pages 4 and 7 could not be read, so anything printed only there is not available.");
  const card = unreadablePagesAdvice(message)!;
  assert.equal(card.title, "Some pages couldn’t be read");
  assert.match(card.next, /^Use Read again to try those pages once more\./);
  assert.deepEqual(unreadPageNumbers(message), [4, 7]);
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: message }).label, "Some pages not read");
  const one = readingFinishedSummary([{ processing_status: "ready", processing_message: message }], name);
  assert.equal(one.text, "We couldn't read pages 4 and 7 of Made-up Travel Certificate yet. Answers won't use those pages until they're read. See below for what to do.");
  shown(one.text.slice(0, 220));
  const single = readingFinishedSummary([{ processing_status: "ready", processing_message: "Ready. " + errors.unreadablePagesNote([4]) }], name);
  assert.match(single.text, /We couldn't read page 4 of Made-up Travel Certificate yet\. Answers won't use that page until it's read\./);
  // Two documents partly read and one failed: counted, never "ready".
  const many = readingFinishedSummary([
    { processing_status: "ready", processing_message: message },
    { processing_status: "ready", processing_message: errors.DOCUMENT_READ_IN_PART_MESSAGE },
    { processing_status: "failed", processing_message: null },
    { processing_status: "ready", processing_message: "Ready." },
  ], name);
  assert.equal(many.text, "One document could not be read. 2 documents weren't fully read yet. See below for what to do.");
  // One document read but with some amounts not used: said as that, not "wasn't fully read" (DC, 21 Nov, PW9 screen).
  const amounts = readingFinishedSummary([{ processing_status: "ready", processing_message: "Read in part. Some amounts on pages 3 and 4 could not be checked against the page image, so they are shown as not checked and not used; the rest of those pages agreed and is used." }], name);
  assert.equal(amounts.text, "Made-up Travel Certificate was read, but some amounts on it aren't used yet. See below for what to do.");
  // The "Reading … again…" line is the one the page clears when the reading finishes; other notices stay.
  assert.ok(isReadingNotice(readingNotice("Made-up Plan", "again")) && isReadingNotice(readingNotice("Made-up Plan", "with the password you entered")));
  assert.ok(!isReadingNotice("Deleted Made-up Plan. It is no longer used in answers, and Home has been updated."));
  assert.match(page0(), /setLibraryNotice\(\(notice\) => \(isReadingNotice\(notice\) \? "" : notice\)\)/, "cleared when reading finishes");
  assert.match(page0(), /<details className="warning-next" open=\{policy\.id === firstReadInPartId\}><summary>What can I do\?/, "the next step is open on the first card, not folded away");
  assert.equal(pageList([2, 5, 7]), "pages 2, 5 and 7");
  // The page offers Read again inside the page note itself, with the same confirming click as the actions row.
  const page = readFileSync("app/policies/page.tsx", "utf8");
  // One owner per household (#538): the owner sees this next step; a member is told the owner can do it.
  assert.match(page, /data-testid="pages-not-read"><b>\{missing\.title\}<\/b><span>\{missing\.what\}<\/span><small>\{canManage \? missing\.next : OWNER_NEXT\}<\/small>\{readAgainButton\}/);
  assert.match(page, /const read = documentReadLabel\(policy\);/);
  assert.match(page, /readingFinishedSummary\(/);
  assert.doesNotMatch(page, /"Your documents are ready\. Home has been updated\."/, "the page no longer says ready on its own");
});

test("the finish summary distinguishes pages not yet read from pages actually unreadable, including a mixed document", () => {
  const service = (pages: number[]) => errors.withPageNotes("Ready.", [errors.notReadPagesNote(pages)]);
  const blurred = (pages: number[]) => errors.withPageNotes("Ready.", [errors.unreadablePagesNote(pages)]);
  const mixed = errors.withPageNotes("Ready.", [errors.notReadPagesNote([2, 5]), errors.unreadablePagesNote([4])]);
  const finish = (processing_message: string) => readingFinishedSummary([{ processing_status: "ready", processing_message }], name);
  assert.deepEqual(finish(service([2])), { text: "DearPolicy hasn't read page 2 of Made-up Travel Certificate yet. Answers won't use that page until it's read. See below for what to do.", problem: true });
  assert.deepEqual(finish(service([2, 5])), { text: "DearPolicy hasn't read pages 2 and 5 of Made-up Travel Certificate yet. Answers won't use those pages until they're read. See below for what to do.", problem: true });
  assert.deepEqual(finish(blurred([4])), { text: "We couldn't read page 4 of Made-up Travel Certificate yet. Answers won't use that page until it's read. See below for what to do.", problem: true });
  assert.deepEqual(finish(mixed), { text: "DearPolicy hasn't read pages 2 and 5 of Made-up Travel Certificate yet. It couldn't read page 4. Answers won't use those pages until they're read. See below for what to do.", problem: true });
  for (const message of [service([2]), service([2, 5]), blurred([4]), mixed]) {
    assert.equal(documentReadLabel({ processing_status: "ready", processing_message: message }).fullyRead, false);
    shown(finish(message).text);
    assert.doesNotMatch(finish(message).text, /automatically|clearer copy|upload another|documents are ready/i);
  }
  assert.deepEqual(unreadPageNumbers(mixed), [2, 4, 5]);
  assert.equal(unreadablePagesAdvice(mixed)?.what, errors.unreadablePagesNote([4]));
  assert.equal(notReadPagesAdvice(mixed)?.what, errors.notReadPagesNote([2, 5]));
  assert.match(unreadablePagesAdvice(mixed)!.next, /clearer copy/);
  assert.equal(notReadPagesAdvice(mixed)!.next, "Use Read again later to read them.");
});

test("same clear image page recovers through an explicit second offline reader call; unavailable and unreadable remain different", async () => {
  // Real synthetic raster content, not the existing tiny placeholder image. No actual OCR competence or automatic worker retry is claimed.
  const { default: sharp } = await import("sharp");
  const { createHash } = await import("node:crypto");
  const { extractPdfPages } = await import("@/lib/documents/pdf");
  const { completePdfPagesWithOcr, pagesNeedingOcr } = await import("@/lib/documents/ocr");
  const { evidenceFor } = await import("@/lib/documents/evidence");
  const bd = await import("@/lib/documents/ocr-baidu");
  const db = await installed();
  const account = "00000000-0000-4000-8000-0000000e0b02";
  await db.query("INSERT INTO accounts(id,name) VALUES($1,'Made-up clear-page OCR household')", [account]);
  const line = "Avery Example: Accident benefit S$25,000, only for listed accidental injuries.";
  const rasterLines = ["SYNTHETIC TEST DOCUMENT", "Avery Example: Accident benefit S$25,000,", "only for listed accidental injuries."];
  const escaped = (s: string) => s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600" viewBox="0 0 1200 1600"><rect width="1200" height="1600" fill="white"/>' +
    rasterLines.map((s,i)=>'<text x="60" y="'+(140+i*75)+'" fill="black" font-family="sans-serif" font-size="43">'+escaped(s)+'</text>').join("")+"</svg>");
  const clearRaster = await sharp(svg).png().toBuffer();
  const blurredRaster = await sharp(clearRaster).blur(30).png().toBuffer();
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const clearMeta=await sharp(clearRaster).metadata(), blurredMeta=await sharp(blurredRaster).metadata();
  assert.equal(clearMeta.width,1200);assert.equal(clearMeta.height,1600);assert.equal(blurredMeta.width,1200);assert.equal(blurredMeta.height,1600);
  assert.notEqual(hash(clearRaster),hash(blurredRaster));
  const clearStats=await sharp(clearRaster).removeAlpha().stats(), blurStats=await sharp(blurredRaster).removeAlpha().stats();
  assert.ok(clearStats.channels[0].min < 30 && clearStats.channels[0].max > 240,"clear raster has dark ink and a white page");
  assert.ok(blurStats.channels[0].stdev < clearStats.channels[0].stdev,"blur reduces contrast in the separate synthetic image");
  const makePdf=async(raster:Uint8Array)=>{
    const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
    const p1=pdf.addPage([595,842]);p1.drawText("Synthetic policy schedule. Policy number: MIXED-002.",{x:40,y:780,size:11,font});
    p1.drawText("Life assured: Avery Example. This is a made-up policy for testing only.",{x:40,y:750,size:11,font});
    p1.drawText("Administrative documents are kept for the household's reference.",{x:40,y:720,size:11,font});
    const p2=pdf.addPage([595,842]),image=await pdf.embedPng(raster);p2.drawImage(image,{x:0,y:0,width:595,height:842});
    const p3=pdf.addPage([595,842]);p3.drawText("Administrative information. Please keep the original policy schedule.",{x:40,y:780,size:11,font});
    p3.drawText("This last page has no benefit amount and is a genuine readable page.",{x:40,y:750,size:11,font});
    return pdf.save();
  };
  const bytes=await makePdf(clearRaster),originalHash=hash(bytes),blurredBytes=await makePdf(blurredRaster);
  assert.notEqual(originalHash,hash(blurredBytes));
  assert.equal((await PDFDocument.load(bytes)).getPageCount(),3);
  const parsed=await extractPdfPages(bytes);
  assert.deepEqual(parsed.map(p=>p.pageNumber),[1,2,3]);
  assert.deepEqual(pagesNeedingOcr(parsed),[2]);
  assert.equal(parsed[1].text.trim(),"","image page has no text layer");
  assert.ok(parsed[0].text.length>100);assert.ok(parsed[2].text.includes("no benefit amount"));
  const originalNative=[parsed[0].text,parsed[2].text];
  const env={
    BAIDU_AISTUDIO_TOKEN:"synthetic-not-real",BAIDU_OCR_ENABLED:"1",BAIDU_PADDLEOCR_MODEL:"PaddleOCR-VL-1.6",
    BAIDU_OCR_BASE_URL:"https://fake-baidu.test",BAIDU_OCR_RESULT_HOSTS:"fake-baidu-bucket.test",BAIDU_OCR_SUBMIT:"upload",
    BAIDU_OCR_POLL_INTERVAL_MS:"1",BAIDU_OCR_COOLDOWN_MS:"0",BAIDU_OCR_PROBE_STEP_MS:"0",BAIDU_OCR_CONNECT_RETRIES:"0",
    MODEL_RETRY_WINDOW_MS:"1000",READING_MODEL:"openai:gpt-6-luna",OPENAI_API_KEY:"dummy-not-a-key",OPENAI_BASE_URL:"http://fake-openai.test/v1",OCR_AI_READER:"off",
  };
  const previous=Object.entries(env).map(([k])=>[k,process.env[k]] as const);
  const previousFetch=globalThis.fetch;
  let mode:"unavailable"|"recovered"|"blurred"="unavailable";
  const posts:{mode:string;pages:number}[]=[];let polls=0,reads=0,backup=0,unexpected=0,handoffs=0;
  const json=(body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{"content-type":"application/json"}});
  const refused=()=>new TypeError("fetch failed",{cause:Object.assign(new Error("synthetic connection refused"),{code:"ECONNREFUSED"})});
  try {
    Object.assign(process.env,env);
    bd.setBaiduTransportForTests("fetch");
    bd.setBaiduHandoffForTests({stage:async()=>{handoffs++;throw new Error("synthetic handoff forbidden");},remove:async()=>{handoffs++;throw new Error("synthetic handoff forbidden");}});
    globalThis.fetch=(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=typeof input==="string"?input:input instanceof URL?input.href:input.url,method=init?.method??"GET";
      if(url==="https://fake-baidu.test/api/v2/ocr/jobs"&&method==="POST"){
        assert.ok(init?.body instanceof FormData);
        const form=init.body;assert.equal(form.get("model"),"PaddleOCR-VL-1.6");
        const file=[...form.values()].find(v=>typeof v!=="string");assert.ok(file&&typeof file!=="string");
        const subset=new Uint8Array(await file.arrayBuffer());const subsetPages=await extractPdfPages(subset);
        assert.equal((await PDFDocument.load(subset)).getPageCount(),1);
        assert.deepEqual(subsetPages.map(p=>p.pageNumber),[1]);assert.deepEqual(pagesNeedingOcr(subsetPages),[1]);
        posts.push({mode,pages:subsetPages.length});
        if(mode!=="recovered")throw refused();
        return json({code:0,msg:"ok",data:{jobId:"synthetic-mixed-recovery"}});
      }
      if(url==="https://fake-baidu.test/api/v2/ocr/jobs/synthetic-mixed-recovery"&&method==="GET"&&mode==="recovered"){
        polls++;return json({code:0,data:{jobId:"synthetic-mixed-recovery",state:"done",model:"PaddleOCR-VL-1.6",extractProgress:{totalPages:1,extractedPages:1},resultUrl:{jsonUrl:"https://fake-baidu-bucket.test/mixed.jsonl"}}});
      }
      if(url==="https://fake-baidu-bucket.test/mixed.jsonl"&&method==="GET"&&mode==="recovered"){
        reads++;assert.equal(new Headers(init?.headers).get("authorization"),null);
        return new Response(JSON.stringify({result:{layoutParsingResults:[{markdown:{text:line,images:{}},prunedResult:{}}],dataInfo:{numPages:1}}})+"\n",{status:200,headers:{"content-type":"application/jsonl"}});
      }
      // Explicit unreadable verdict from the same existing offline fallback contract, not a newly configured live reader.
      if(url==="http://fake-openai.test/v1/chat/completions"&&method==="POST"&&mode==="blurred"){
        backup++;const body=JSON.parse(String(init?.body??"{}"));
        const asked=String(body?.messages?.[1]?.content?.[1]?.text??"").match(/in this order: ([\d, ]+)\./)?.[1].split(",").map((n:string)=>Number(n.trim()))??[];
        assert.deepEqual(asked,[2]);
        return json({id:"synthetic-blurred",model:"gpt-6-luna",choices:[{message:{content:JSON.stringify({pages:[{pageNumber:2,text:"",orientation:"upright",rotation:0,legibility:"unreadable"}]})},finish_reason:"stop"}],usage:{prompt_tokens:100,completion_tokens:20}});
      }
      unexpected++;throw Error("unexpected outbound request in synthetic mixed-page test");
    }) as typeof fetch;
    const readSame=async(input:Uint8Array)=>{await bd.resetBaiduCooldown();return completePdfPagesWithOcr({accountId:account,bytes:input,pages:await extractPdfPages(input)});};
    const unchanged=(p:Awaited<ReturnType<typeof readSame>>)=>{assert.deepEqual(p.map(x=>x.pageNumber),[1,2,3]);assert.deepEqual([p[0].text,p[2].text],originalNative);assert.ok(!p[0].notRead&&!p[2].notRead&&!p[0].unreadable&&!p[2].unreadable);};
    const first=await readSame(bytes);unchanged(first);assert.equal(hash(bytes),originalHash);
    assert.equal(first[1].notRead,true);assert.equal(first[1].unreadable,true);assert.equal(first[1].text.trim(),"");
    const before=storedNotes(first);assert.deepEqual(unreadPageNumbers(before),[2]);
    assert.equal(notReadPagesAdvice(before)?.what,errors.notReadPagesNote([2]));
    assert.equal(unreadablePagesAdvice(before),null);assert.equal(documentReadLabel({processing_status:"ready",processing_message:before}).fullyRead,false);
    const beforeSummary=readingFinishedSummary([{processing_status:"ready",processing_message:before}],name);
    assert.match(beforeSummary.text,/DearPolicy hasn't read page 2/);assert.doesNotMatch(beforeSummary.text,/clearer|automatically|couldn't read page 2/i);
    assert.equal(evidenceFor({pageText:first[1].text,quote:line,name:"Avery Example",amount:25000,amountKind:"money",currency:"SGD"}).verified,false);
    assert.equal(backup,0);assert.equal(reads,0);
    mode="recovered";
    // Intentional second in-process adapter call with original bytes, NOT an automatic retry, job, or new upload.
    const after=await readSame(bytes);unchanged(after);assert.equal(hash(bytes),originalHash);
    assert.equal(after[1].extractionMethod,"ocr");assert.equal(after[1].text,line);assert.ok(!after[1].notRead&&!after[1].unreadable);
    assert.deepEqual(unreadPageNumbers(storedNotes(after)),[]);assert.equal(documentReadLabel({processing_status:"ready",processing_message:storedNotes(after)}).fullyRead,true);
    const exact={quote:line,name:"Avery Example",amount:25000,amountKind:"money" as const,currency:"SGD"};
    assert.deepEqual(evidenceFor({...exact,pageText:after[1].text}),{start:0,end:line.length,verified:true});
    for(const p of [after[0],after[2]])assert.equal(evidenceFor({...exact,pageText:p.text}).verified,false);
    assert.equal(polls,1);assert.equal(reads,1);assert.equal(backup,0);
    mode="blurred";process.env.OCR_AI_READER="on";
    const unreadable=await readSame(blurredBytes);unchanged(unreadable);
    assert.equal(unreadable[1].unreadable,true);assert.ok(!unreadable[1].notRead);assert.equal(unreadable[1].text.trim(),"");
    const blurredNote=storedNotes(unreadable);assert.deepEqual(unreadPageNumbers(blurredNote),[2]);
    assert.equal(notReadPagesAdvice(blurredNote),null);assert.equal(unreadablePagesAdvice(blurredNote)?.what,errors.unreadablePagesNote([2]));
    assert.match(unreadablePagesAdvice(blurredNote)!.next,/clearer copy/);
    assert.equal(documentReadLabel({processing_status:"ready",processing_message:blurredNote}).fullyRead,false);
    assert.equal(backup,1);assert.equal(unexpected,0);assert.equal(handoffs,0);
    assert.deepEqual(posts,[{mode:"unavailable",pages:1},{mode:"recovered",pages:1},{mode:"blurred",pages:1}]);
  } finally {
    globalThis.fetch=previousFetch;for(const [k,v] of previous){if(v==null)delete process.env[k];else process.env[k]=v;}
    bd.setBaiduHandoffForTests(null);await bd.resetBaiduCooldown();
  }
});

test("two nonadjacent scans keep their own exact qualifiers; a short OCR result leaves the whole chunk not read", async () => {
  // Offline adapter contract only: the hosted SDK consumes result order; this is not a provider ordering guarantee.
  const { default: sharp } = await import("sharp");
  const { createHash } = await import("node:crypto");
  const { PDFDict, PDFName, PDFRawStream } = await import("pdf-lib");
  const { extractPdfPages } = await import("@/lib/documents/pdf");
  const { completePdfPagesWithOcr, pagesNeedingOcr } = await import("@/lib/documents/ocr");
  const { evidenceFor } = await import("@/lib/documents/evidence");
  const bd = await import("@/lib/documents/ocr-baidu");
  const db = await installed(), account = "00000000-0000-4000-8000-0000000e0b03";
  await db.query("INSERT INTO accounts(id,name) VALUES($1,'Made-up ordered-scan household')", [account]);
  const prefix = "Avery Example: Accident benefit S$25,000,";
  const qualifiers = ["only for listed accidental injuries.", "only for permanent accidental disability."];
  const lines = qualifiers.map(q => prefix + " " + q);
  const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 4; n++) {
    const page = pdf.addPage([595,842]);
    if (n === 2 || n === 4) {
      const q = qualifiers[n === 2 ? 0 : 1];
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="white"/>' +
        ["SYNTHETIC TEST DOCUMENT", prefix, q].map((s,i) => '<text x="60" y="'+(140+i*75)+'" fill="black" font-family="sans-serif" font-size="43">'+s+'</text>').join("") + "</svg>");
      const raster = await sharp(svg).png().toBuffer(), meta = await sharp(raster).metadata(), stats = await sharp(raster).removeAlpha().stats();
      assert.equal(meta.width,1200); assert.equal(meta.height,1600);
      assert.ok(stats.channels[0].min < 30 && stats.channels[0].max > 240);
      page.drawImage(await pdf.embedPng(raster),{x:0,y:0,width:595,height:842});
    } else {
      page.drawText("Made-up policy ORDERED-003. Readable administrative page "+n+".",{x:40,y:780,size:11,font});
      page.drawText("The household keeps this document for its reference only.",{x:40,y:750,size:11,font});
    }
  }
  const bytes = await pdf.save(), digest = hash(bytes);
  const parsed = await extractPdfPages(bytes), original = await PDFDocument.load(bytes);
  assert.deepEqual(parsed.map(p => p.pageNumber),[1,2,3,4]);
  assert.deepEqual(pagesNeedingOcr(parsed),[2,4]);
  assert.ok(parsed[0].text.length > 100 && parsed[2].text.length > 100);
  // Prove the subset contains the actual distinct embedded image streams in order, not merely two empty text layers.
  const imageDigest = (page: ReturnType<PDFDocument["getPage"]>) => {
    const resources = page.node.Resources(); assert.ok(resources);
    const images = resources.lookup(PDFName.of("XObject"), PDFDict);
    assert.equal(images.keys().length,1);
    const stream = images.lookup(images.keys()[0]); assert.ok(stream instanceof PDFRawStream);
    assert.equal(stream.dict.lookup(PDFName.of("Subtype"),PDFName).asString(),"/Image");
    return hash(stream.getContents());
  };
  const streams = [imageDigest(original.getPage(1)),imageDigest(original.getPage(3))];
  assert.notEqual(streams[0],streams[1]);
  const env = {
    BAIDU_AISTUDIO_TOKEN:"synthetic-not-real",BAIDU_OCR_ENABLED:"1",BAIDU_PADDLEOCR_MODEL:"PaddleOCR-VL-1.6",
    BAIDU_OCR_BASE_URL:"https://fake-baidu.test",BAIDU_OCR_RESULT_HOSTS:"fake-baidu-bucket.test",BAIDU_OCR_SUBMIT:"upload",BAIDU_OCR_PAGES_PER_JOB:"2",
    BAIDU_OCR_POLL_INTERVAL_MS:"1",BAIDU_OCR_COOLDOWN_MS:"0",BAIDU_OCR_PROBE_STEP_MS:"0",BAIDU_OCR_CONNECT_RETRIES:"0",
    MODEL_RETRY_WINDOW_MS:"1000",READING_MODEL:"openai:gpt-6-luna",OPENAI_API_KEY:"dummy-not-a-key",OPENAI_BASE_URL:"http://fake-openai.test/v1",OCR_AI_READER:"off",
  };
  const previous = Object.entries(env).map(([k])=>[k,process.env[k]] as const), previousFetch = globalThis.fetch;
  let mode:"short"|"complete" = "short", unexpected = 0, handoffs = 0;
  const calls:string[] = [], json = (body:unknown)=>new Response(JSON.stringify(body),{status:200,headers:{"content-type":"application/json"}});
  try {
    Object.assign(process.env,env); bd.setBaiduTransportForTests("fetch");
    bd.setBaiduHandoffForTests({stage:async()=>{handoffs++;throw Error("synthetic handoff forbidden");},remove:async()=>{handoffs++;throw Error("synthetic handoff forbidden");}});
    globalThis.fetch = (async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=typeof input==="string"?input:input instanceof URL?input.href:input.url, method=init?.method??"GET";
      if (url==="https://fake-baidu.test/api/v2/ocr/jobs" && method==="POST") {
        calls.push(mode+":submit"); assert.ok(init?.body instanceof FormData);
        assert.equal(init.body.get("model"),"PaddleOCR-VL-1.6");
        const file=[...init.body.values()].find(v=>typeof v!=="string"); assert.ok(file&&typeof file!=="string");
        const part=new Uint8Array(await file.arrayBuffer()), subset=await PDFDocument.load(part);
        assert.equal(subset.getPageCount(),2);
        assert.deepEqual(pagesNeedingOcr(await extractPdfPages(part)),[1,2]);
        assert.deepEqual(subset.getPages().map(imageDigest),streams);
        return json({code:0,msg:"ok",data:{jobId:"synthetic-ordered-"+mode}});
      }
      if (url==="https://fake-baidu.test/api/v2/ocr/jobs/synthetic-ordered-"+mode && method==="GET") {
        calls.push(mode+":poll");
        return json({code:0,data:{jobId:"synthetic-ordered-"+mode,state:"done",model:"PaddleOCR-VL-1.6",extractProgress:{totalPages:2,extractedPages:2},resultUrl:{jsonUrl:"https://fake-baidu-bucket.test/"+mode+".jsonl"}}});
      }
      if (url==="https://fake-baidu-bucket.test/"+mode+".jsonl" && method==="GET") {
        calls.push(mode+":result"); assert.equal(new Headers(init?.headers).get("authorization"),null);
        const resultLines=mode==="short"?[lines[0]]:lines;
        return new Response(resultLines.map(line=>JSON.stringify({result:{layoutParsingResults:[{markdown:{text:line,images:{}},prunedResult:{}}],dataInfo:{numPages:1}}})).join("\n")+"\n",
          {status:200,headers:{"content-type":"application/jsonl"}});
      }
      unexpected++; throw Error("unexpected outbound request in synthetic ordered-scan test");
    }) as typeof fetch;
    const read = async()=>{await bd.resetBaiduCooldown();return completePdfPagesWithOcr({accountId:account,bytes,pages:await extractPdfPages(bytes)});};
    const unchanged = (pages:Awaited<ReturnType<typeof read>>)=>{
      assert.deepEqual(pages.map(p=>p.pageNumber),[1,2,3,4]); assert.equal(hash(bytes),digest);
      assert.deepEqual([pages[0],pages[2]],[parsed[0],parsed[2]]);
    };
    const check = (pageText:string, quote:string)=>evidenceFor({pageText,quote,name:"Avery Example",amount:25000,amountKind:"money",currency:"SGD"});
    // Short count runs FIRST on fresh bytes/account: even the returned page must not be attributed.
    const short=await read(); unchanged(short);
    for (const p of [short[1],short[3]]) {
      assert.equal(p.notRead,true); assert.equal(p.unreadable,true); assert.equal(p.text.trim(),"");
      for (const quote of lines) assert.equal(check(p.text,quote).verified,false);
    }
    const note=storedNotes(short);
    assert.deepEqual(unreadPageNumbers(note),[2,4]); assert.equal(notReadPagesAdvice(note)?.what,errors.notReadPagesNote([2,4]));
    assert.equal(unreadablePagesAdvice(note),null);
    const heldLabel=documentReadLabel({processing_status:"ready",processing_message:note});
    assert.equal(heldLabel.fullyRead,false); assert.notEqual(heldLabel.label,"Ready");
    assert.equal(readingFinishedSummary([{processing_status:"ready",processing_message:note}],name).problem,true);
    assert.match(readingFinishedSummary([{processing_status:"ready",processing_message:note}],name).text,/DearPolicy hasn't read pages 2 and 4/);
    mode="complete";
    // Deliberate same-byte second adapter call, not automatic worker retry, OCR competence, or real provider evidence.
    const full=await read(); unchanged(full);
    for (const [at,i] of [[1,0],[3,1]]) {
      const p=full[at], quote=lines[i];
      assert.equal(p.extractionMethod,"ocr"); assert.equal(p.text,quote); assert.ok(!p.notRead&&!p.unreadable);
      assert.deepEqual(check(p.text,quote),{start:0,end:quote.length,verified:true});
      for (const other of full.filter(x=>x.pageNumber!==p.pageNumber)) assert.equal(check(other.text,quote).verified,false);
    }
    assert.deepEqual(unreadPageNumbers(storedNotes(full)),[]);
    assert.equal(documentReadLabel({processing_status:"ready",processing_message:storedNotes(full)}).fullyRead,true);
    assert.deepEqual(calls,["short:submit","short:poll","short:result","complete:submit","complete:poll","complete:result"]);
    assert.equal(unexpected,0); assert.equal(handoffs,0);
  } finally {
    globalThis.fetch=previousFetch; for (const [k,v] of previous) {if(v==null)delete process.env[k];else process.env[k]=v;}
    bd.setBaiduHandoffForTests(null); await bd.resetBaiduCooldown();
  }
});

test("a blank page with nothing printed is not called unread; only a fully read document is labelled Ready", () => {
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: "Ready." }).label, "Ready");
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: "Ready." }).fullyRead, true);
  assert.deepEqual(unreadPageNumbers("Ready. Page 2 was sideways in the photo or scan; DearPolicy turned it upright to read it."), []);
  assert.equal(readingFinishedSummary([{ processing_status: "ready", processing_message: "Ready." }], name).text, "Your documents are ready. Home has been updated.");
  // Other stored text is never read as a page list.
  assert.deepEqual(unreadPageNumbers("Ready. Pages 4 and 7 were great."), []);
  assert.equal(documentReadLabel({ processing_status: "failed", processing_message: null }).label, "Could not be read");
  assert.equal(documentReadLabel({ processing_status: "extracting", processing_message: null }).fullyRead, false);
});

test("Home and Coverage count a ready document with an unread page as not fully read", async () => {
  const db = await installed();
  const { notFullyRead } = await import("@/lib/policies/not-fully-read");
  const ACCOUNT = "00000000-0000-0000-0000-0000000e0001", ADA = "7e000000-0000-4000-8000-000000000001";
  await db.query("INSERT INTO accounts(id,name) VALUES($1,'Made-up household')", [ACCOUNT]);
  await db.query("INSERT INTO family_members(id,account_id,display_name,relationship) VALUES($1,$2,'Ada Example','self')", [ADA, ACCOUNT]);
  let n = 0;
  const add = async (message: string) => {
    const pid = "7e100000-0000-4000-8000-" + String(++n).padStart(12, "0");
    await db.query(`INSERT INTO policies(id,account_id,family_member_id,original_filename,storage_key,file_hash,processing_status,processing_message,document_role,product_name,quarantine_status)
      VALUES($1,$2,$3,$4,$5,$6,'ready',$7,'certificate',$8,'scan_clean')`, [pid, ACCOUNT, ADA, `upload-${n}.pdf`, "k/" + pid, "h" + pid, message, "Made-up Plan " + n]);
    await db.query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,'Made-up page')", [ACCOUNT, pid]);
    await db.query("INSERT INTO policy_members(account_id,policy_id,family_member_id) VALUES($1,$2,$3)", [ACCOUNT, pid, ADA]);
    return pid;
  };
  const pagesMissing = await add(errors.withPageNotes("Ready.", [errors.unreadablePagesNote([4, 7])]));
  const scansNotRead = await add(errors.withPageNotes("Ready.", [errors.notReadPagesNote([2])]));
  await add("Ready.");
  await add("Ready. Page 2 was sideways in the photo or scan; DearPolicy turned it upright to read it.");
  const result = await notFullyRead(ACCOUNT, ADA);
  assert.deepEqual(result.ids.sort(), [pagesMissing, scansNotRead].sort());
});

test("every Read again and Try reading it again button asks first: the first press sends nothing, the confirm press reads", async () => {
  const { pressReadAgain, CONFIRM_READ_AGAIN } = await import("@/lib/documents/upload-problems");
  const sent: string[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    sent.push(String(url) + " " + String(init?.body ?? ""));
    return new Response(JSON.stringify({ status: "queued" }), { status: 202 });
  }) as typeof fetch;
  // The page's state, as the component holds it: which document's button is armed.
  let armed: string | null = null;
  const press = (id: string) => pressReadAgain(armed, id, {
    arm: (next) => { armed = next; },
    send: () => void fetch("/api/policies/reprocess", { method: "POST", body: JSON.stringify({ policyId: id }) }),
  });
  assert.equal(press("doc-a"), "armed");
  assert.equal(sent.length, 0, "the first press sends no request");
  assert.equal(armed, "doc-a");
  // Pressing another document's button moves the arming there; still nothing is sent.
  assert.equal(press("doc-b"), "armed");
  assert.equal(sent.length, 0);
  assert.equal(press("doc-b"), "sent");
  assert.deepEqual(sent, ['/api/policies/reprocess {"policyId":"doc-b"}'], "the confirming press sends exactly one request");
  assert.equal(armed, null, "and disarms the button");
  assert.equal(press("doc-b"), "armed", "a further read asks again");
  assert.equal(sent.length, 1);
  assert.equal(CONFIRM_READ_AGAIN, "Confirm read again");

  // The page: every read-again button (page notes, the failed card's read_again for no text found and the other
  // reasons, and the actions row) goes through pressRead; nothing else starts a re-read of a read document.
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /function pressRead\(policy: Policy\) \{\n\s*pressReadAgain\(confirmRereadId, policy\.id, \{ arm: setConfirmRereadId, send: \(\) => void retryReading\(policy\) \}\);/);
  assert.equal(page.match(/onClick=\{\(\) => pressRead\(policy\)\}/g)?.length, 4, "the page-note, failed-card, reported-problem-fixed and actions-row buttons");
  assert.match(page, /data-testid="read-again-pages"[^>]*onClick=\{\(\) => pressRead\(policy\)\}/);
  assert.match(page, /data-testid="read-again-failed"[^>]*onClick=\{\(\) => pressRead\(policy\)\}>\{retryingId === policy\.id \? "Starting…" : confirmRereadId === policy\.id \? CONFIRM_READ_AGAIN : advice\.action\}/);
  // retryReading is called in two places only: the confirmed press, and a stalled document's "Try again" (its first
  // reading never started, so there is nothing to read "again").
  const calls = [...page.matchAll(/retryReading\(policy\)/g)].map((m) => page.slice(Math.max(0, m.index! - 400), m.index!));
  assert.equal(calls.length, 2);
  assert.ok(calls.some((before) => /pressReadAgain\(/.test(before)));
  assert.ok(calls.some((before) => /policy\.processing_stalled/.test(before)));
  // No text found offers Read again (confirm-first) with another copy beside it.
  const advice = failedDocumentAdvice(errors.UNREADABLE_DOCUMENT_MESSAGE, { hasPages: true });
  assert.equal(advice.nextStep, "read_again");
  assert.equal(advice.uploadAction, "Upload a clearer copy");
});

test("checking on a long reading: fast, then slower, backs off after a failed check, and stops only after an hour", () => {
  assert.equal(pollDelay(0, 0), 1400);
  assert.equal(pollDelay(60_000, 0), 1400);
  assert.equal(pollDelay(61_000, 0), 5000);
  assert.equal(pollDelay(10 * 60_000, 0), 5000);
  assert.equal(pollDelay(10 * 60_000 + 1, 0), 15_000);
  // A failed check doubles the wait, at most eight times, and a good one resets it.
  assert.deepEqual([1, 2, 3, 4, 9].map((m) => pollDelay(0, m)), [2800, 5600, 11_200, 11_200, 11_200].map((_, i) => 1400 * [2, 4, 8, 8, 8][i]));
  assert.equal(pollDelay(0, 0), 1400);
  assert.equal(pollDelay(20 * 60_000, 9), 120_000);
  assert.equal(POLL_LIMIT_MS, 3_600_000);
});

test("a locked PDF is said to need its password, never \"could not be read\" (new-household score, 15 Dec)", () => {
  const name = () => "Made-up Schedule";
  // The stored shape (lib/rag/ingest.ts): every failure has processing_message "Analysis stopped"; the reason is in
  // processing_error, which /api/policies passes through for user-actionable reasons.
  const stopped = (error: string) => ({ processing_status: "failed", processing_message: "Analysis stopped", processing_error: error });
  for (const error of [errors.PDF_PASSWORD_REQUIRED_MESSAGE, errors.PDF_PASSWORD_INCORRECT_MESSAGE]) {
    assert.deepEqual(documentReadLabel(stopped(error)), { label: "Needs its password", fullyRead: false, tone: "failed" });
    assert.equal(readingFinishedSummary([stopped(error)], name).text, "One PDF needs its password before DearPolicy can read it. See below for what to do.");
  }
  // A blank scan and a locked PDF: each said as what it is.
  const both = readingFinishedSummary([stopped(errors.UNREADABLE_DOCUMENT_MESSAGE), stopped(errors.PDF_PASSWORD_REQUIRED_MESSAGE), stopped(errors.PDF_PASSWORD_INCORRECT_MESSAGE)], name);
  assert.equal(both.text, "One document could not be read. 2 PDFs need their passwords before DearPolicy can read them. See below for what to do.");
  assert.ok(both.problem && isReadingFinishedLine(both.text));
  // Any other failure keeps its words; a ready document is never "failed"; the password text in processing_message alone
  // (not the stored shape) does not count.
  assert.equal(documentReadLabel(stopped(errors.UNREADABLE_DOCUMENT_MESSAGE)).label, "Could not be read");
  assert.equal(documentReadLabel({ processing_status: "failed", processing_message: "Analysis stopped", processing_error: null }).label, "Could not be read");
  assert.equal(documentReadLabel({ processing_status: "ready", processing_message: null, processing_error: errors.PDF_PASSWORD_REQUIRED_MESSAGE }).label, "Ready");
  assert.equal(documentReadLabel({ processing_status: "failed", processing_message: errors.PDF_PASSWORD_REQUIRED_MESSAGE }).label, "Could not be read");
});

test("an upload set aside as the same policy as one on file is said once reading ends (TE2 round 93 #2)", () => {
  const ready = { processing_status: "ready", processing_message: null };
  const name = () => "StarShield A";
  assert.deepEqual(readingFinishedSummary([ready], name, 1), { text: "One upload matched a document already on file for the same policy, so answers use that one. Home has been updated.", problem: false });
  assert.equal(readingFinishedSummary([ready], name, 2).text, "2 uploads matched documents already on file for the same policy, so answers use those. Home has been updated.");
  assert.deepEqual(readingFinishedSummary([ready], name), { text: "Your documents are ready. Home has been updated.", problem: false }, "nothing set aside: unchanged");
  const failed = readingFinishedSummary([{ processing_status: "failed", processing_message: "Analysis stopped" }], name, 1);
  assert.equal(failed.problem, true);
  assert.match(failed.text, /^One upload matched a document already on file for the same policy, so answers use that one\. One document could not be read\./);
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /const setAside = policies\.length \? \[\.\.\.wasActive\.current\]\.filter\(\(id\) => !policies\.some\(\(p\) => p\.id === id\) && !waiting\.some\(\(c\) => c\.id === id\)\)\.length : 0;/);
  assert.match(page, /readingFinishedSummary\(finished\.length \? finished : policies, documentName, setAside, waiting\)/);
  // Only uploads that weren't deleted: a document deleted while being read leaves wasActive (Critic, PR 1233).
  assert.match(page, /if \(!response\.ok\) throw new Error\(payload\.error \|\| "Could not delete document"\);\n(?:\s*\/\/[^\n]*\n)*\s*wasActive\.current\.delete\(policy\.id\);/);
});

test("a file already on file is said so, whatever its name: \"Shield 500\" is not an error code (Test engineer 1, PR 1610)", () => {
  assert.match(readFileSync("app/api/policies/upload/accept.ts", "utf8"), /`This exact document is already in DearPolicy as \$\{/);
  shown("This exact document is already in DearPolicy as Family Shield.");
  for (const name of ["Family Shield 500", "Term Plan 404", "Worker Injury Cover", "A".repeat(300)]) assert.equal(customerMessage(`This exact document is already in DearPolicy as ${name}.`, "FALLBACK"), "This exact document is already in DearPolicy.", name);
  assert.equal(customerMessage("Upstream said 500", "FALLBACK"), "FALLBACK", "a real status code stays hidden");
});
