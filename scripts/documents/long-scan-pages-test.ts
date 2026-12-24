/** A scan saved as one multi-page image file (a TIFF from a scanner or fax; made-up pages, no database, network or model).
 * Rule: every page of the scan is read. A scan of 25 or 60 pages used to be cut to its first 20 with no word. A scan longer
 * than is read from one image file is refused whole, with the reason and the way round it; it is never read in part.
 *   npm run -s documents:long-scan-pages-test */
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function tiff(pages: number, width = 240, height = 320, first = 0): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  const frame = (i: number) => sharp({ create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } } })
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><rect x="20" y="${20 + (i % 12) * 20}" width="${40 + (i % 7) * 20}" height="10"/></svg>`) }]).png().toBuffer();
  const frames = await Promise.all(Array.from({ length: pages }, (_, i) => frame(first + i)));
  return new Uint8Array(await (frames.length === 1 ? sharp(frames[0]) : sharp(frames, { join: { animated: true } })).tiff({ compression: "lzw" }).toBuffer());
}

async function main() {
  const { imageToPdf, MAX_IMAGE_PAGES } = await import("@/lib/documents/formats");
  const { SCAN_TOO_LONG_MESSAGE, USER_ACTIONABLE_PROCESSING_ERRORS, UserActionableProcessingError } = await import("@/lib/documents/processing-errors");
  const { failedDocumentAdvice, failedDocumentChatAdvice } = await import("@/lib/documents/failure-advice");
  const sharp = (await import("sharp")).default;
  const pagesOf = async (bytes: Uint8Array, limits?: { maxPages?: number; maxBytes?: number }) => (await PDFDocument.load(await imageToPdf(bytes, "tiff", limits))).getPageCount();

  const tiff7 = await tiff(7);
  await test("L1 the made-up scans really hold their pages", async () => {
    for (const n of [1, 25, 60]) assert.equal((await sharp(Buffer.from(await tiff(n))).metadata()).pages ?? 1, n);
  });
  await test("L2 a 25-page and a 60-page scan keep every page (they were cut to 20)", async () => {
    assert.equal(await pagesOf(await tiff(25)), 25);
    assert.equal(await pagesOf(await tiff(60)), 60);
  });
  await test("L3 short scans read as before: 1, 2 and 20 pages", async () => {
    for (const n of [1, 2, 20]) assert.equal(await pagesOf(await tiff(n)), n);
  });
  await test("L4 a scan of exactly the most pages is read whole; one page more is refused whole with the household's reason", async () => {
    assert.ok(MAX_IMAGE_PAGES >= 60);
    assert.equal(await pagesOf(await tiff(6), { maxPages: 6 }), 6);
    await assert.rejects(() => imageToPdf(tiff7, "tiff", { maxPages: 6 }), (e) => e instanceof UserActionableProcessingError && e.message === SCAN_TOO_LONG_MESSAGE);
    await assert.rejects(async () => imageToPdf(await tiff(MAX_IMAGE_PAGES + 1, 40, 40), "tiff"), (e) => e instanceof UserActionableProcessingError && e.message === SCAN_TOO_LONG_MESSAGE);
  });
  await test("L5 pages that weigh too much together are refused whole, never read in part; one heavy single photo is not refused", async () => {
    await assert.rejects(async () => imageToPdf(await tiff(21), "tiff", { maxBytes: 600 }), (e) => e instanceof UserActionableProcessingError && e.message === SCAN_TOO_LONG_MESSAGE);
    // A scan of 20 pages or fewer was always read whole, however heavy: it still is (Critic #1368).
    assert.equal(await pagesOf(tiff7, { maxBytes: 600 }), 7);
    assert.equal(await pagesOf(await tiff(12), { maxBytes: 10 }), 12);
    assert.equal(await pagesOf(await tiff(20), { maxBytes: 10 }), 20);
    assert.equal(await pagesOf(await tiff(1), { maxBytes: 10 }), 1);
    const png = new Uint8Array(await sharp({ create: { width: 300, height: 300, channels: 3, background: "#fff" } }).png().toBuffer());
    assert.equal((await PDFDocument.load(await imageToPdf(png, "png", { maxBytes: 10, maxPages: 0 }))).getPageCount(), 1);
  });
  await test("L7 page N of the scan is page N of what is read: no page moved or repeated (Test engineer)", async () => {
    const pictures = async (bytes: Uint8Array) => {
      const pdf = await PDFDocument.load(await imageToPdf(bytes, "tiff"));
      return pdf.getPages().map((page) => {
        const objects = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
        const stream = pdf.context.lookup(objects.values()[0]);
        assert.ok(stream instanceof PDFRawStream);
        return Buffer.from(stream.contents).toString("base64");
      });
    };
    const whole = await pictures(await tiff(25));
    assert.equal(new Set(whole).size, 25, "every page is its own picture");
    for (const n of [0, 13, 21, 24]) assert.equal(whole[n], (await pictures(await tiff(1, 240, 320, n)))[0], `page ${n + 1}`);
  });
  await test("L6 the refusal has its own card and chat words: why, and a step that can work (never 'Try reading it again')", () => {
    assert.ok(USER_ACTIONABLE_PROCESSING_ERRORS.has(SCAN_TOO_LONG_MESSAGE));
    const card = failedDocumentAdvice(SCAN_TOO_LONG_MESSAGE, { hasPages: false });
    assert.equal(card.kind, "too_long");
    assert.equal(card.nextStep, "upload_another");
    assert.equal(card.reason, "This scan has more pages than DearPolicy reads from one image file, so none of it has been read.");
    assert.match(card.hint, /Save it as a PDF, or split it into shorter files/);
    assert.ok(!/read(?:ing)? it again/i.test(card.hint + card.action));
    const chat = failedDocumentChatAdvice(SCAN_TOO_LONG_MESSAGE, { hasPages: false });
    assert.equal(chat.kind, "too_long");
    assert.match(chat.why, /more pages than DearPolicy reads from one image file/);
    assert.match(chat.step, /Save it as a PDF/);
    assert.ok(!/\d/.test(SCAN_TOO_LONG_MESSAGE + card.hint + chat.why + chat.step), "no figure is said");
  });

  console.log(`long scan pages: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
