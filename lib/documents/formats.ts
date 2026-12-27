/**
 * Supported upload formats: real-signature sniffing, validation and
 * normalization for every document DearPolicy ingests (policy documents and
 * claim evidence).
 *
 * The extraction pipeline itself reads PDFs (lib/documents/pdf.ts +
 * lib/documents/ocr.ts), so everything else that is supported is NORMALIZED
 * to that path at processing time:
 *   - images (JPEG/PNG/WebP/TIFF) are decoded with sharp and wrapped into a
 *     PDF, one page per image frame, which then flows through the ordinary
 *     scanned-page OCR path;
 *   - Word documents (.docx) are read as text with mammoth -- an XML parse of
 *     the document body; embedded macros/objects are never executed -- and
 *     split into stored "pages" so citations still point at a stable page of
 *     the stored text.
 * The ORIGINAL uploaded bytes are always what is stored and checksummed;
 * normalization is recomputed from them at processing time and never
 * replaces them.
 *
 * What is deliberately NOT supported, and why the sniffing here rejects it
 * by real file signature rather than by extension alone:
 *   - executables (PE/ELF/Mach-O) -- never accepted, whatever the name;
 *   - archives (zip/rar/7z/gzip; a .docx is a zip but must contain the Word
 *     document entry to count as one);
 *   - HEIC/HEIF photos -- the deployed runtime's image decoder (sharp's
 *     prebuilt libvips) decodes AV1/AVIF but not HEVC-encoded HEIC, so
 *     accepting them would promise a format production cannot parse;
 *   - GIF and everything unrecognised.
 */
import { docxParts, MAIN_PART } from "./docx-parts";
import { ISO_CODES } from "@/lib/format/currency";
import { withRaised } from "@/lib/documents/raised-marks";
import { OTHER_KIND_MESSAGES } from "@/lib/documents/other-kind";
import { PDFDocument } from "pdf-lib";
import type { PdfPage } from "./pdf";
import { OF_WORD, PAGE_WORD } from "./page-of";

export type SupportedUploadFormat = "pdf" | "jpeg" | "png" | "webp" | "tiff" | "docx";

export const SUPPORTED_UPLOAD_FORMATS: SupportedUploadFormat[] = ["pdf", "jpeg", "png", "webp", "tiff", "docx"];

/** One sentence every rejection can end with, so the person always learns
 * what WOULD work. */
export { OTHER_KIND_MESSAGES };
export const ACCEPTED_FORMATS_MESSAGE =
  "DearPolicy accepts PDF documents, photos or scans as JPEG, PNG, WebP or TIFF, and Word (.docx) files.";

export const FORMAT_EXTENSIONS: Record<SupportedUploadFormat, string[]> = {
  pdf: [".pdf"],
  jpeg: [".jpg", ".jpeg"],
  png: [".png"],
  webp: [".webp"],
  tiff: [".tif", ".tiff"],
  docx: [".docx"],
};

export const FORMAT_MIME_TYPES: Record<SupportedUploadFormat, string[]> = {
  pdf: ["application/pdf"],
  jpeg: ["image/jpeg", "image/jpg"],
  png: ["image/png"],
  webp: ["image/webp"],
  tiff: ["image/tiff", "image/tif"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
};

/** The `accept` attribute value for upload inputs. */
export const UPLOAD_ACCEPT_ATTRIBUTE = SUPPORTED_UPLOAD_FORMATS.flatMap((f) => FORMAT_MIME_TYPES[f].slice(0, 1).concat(FORMAT_EXTENSIONS[f])).join(",");

export type DocumentUploadRejection =
  | "EMPTY_FILE"
  | "FILE_TOO_LARGE"
  | "EXECUTABLE_FILE"
  | "ARCHIVE_FILE"
  | "UNSUPPORTED_FORMAT"
  | "UNSUPPORTED_MIME_TYPE"
  | "UNSUPPORTED_EXTENSION"
  | "MIME_EXTENSION_MISMATCH"
  | "SIGNATURE_MISMATCH"
  | "CORRUPTED_FILE";

export type FormatSniff =
  | { ok: true; format: SupportedUploadFormat }
  | { ok: false; reasonCode: DocumentUploadRejection; message: string };

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return Buffer.from(bytes.subarray(start, start + length)).toString("latin1");
}

function zipContains(bytes: Uint8Array, marker: string | RegExp): boolean {
  // A .docx keeps `word/document.xml` in its central directory (at the end)
  // and usually near the start too; search a bounded window of each.
  const has = (part: Buffer) => (typeof marker === "string" ? part.includes(Buffer.from(marker, "latin1")) : marker.test(part.toString("latin1")));
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headWindow = buffer.subarray(0, Math.min(buffer.length, 4 * 1024 * 1024));
  if (has(headWindow)) return true;
  const tailWindow = buffer.subarray(Math.max(0, buffer.length - 256 * 1024));
  return has(tailWindow);
}

/** The name of the first file stored in a zip (its first local header: name length at byte 26, name from byte 30). */
function zipFirstEntryName(bytes: Uint8Array): string {
  if (bytes.length < 30 || ascii(bytes, 0, 4) !== "PK\x03\x04") return "";
  const length = bytes[26] | (bytes[27] << 8);
  return ascii(bytes, 30, Math.min(length, 256, Math.max(0, bytes.length - 30)));
}

/** Classifies the ACTUAL uploaded bytes by their real file signature.
 * Fails closed: anything unrecognised is rejected, never defaulted through. */
/** A file named .pdf whose contents are not a PDF. */
export const NOT_A_REAL_PDF_MESSAGE =
  "This file isn't a real PDF -- its contents are a different kind of file. Open it and save or export it as a PDF, then upload that.";
/** A file named .pdf that is a PDF cut short or damaged (its start lost, its body still PDF): re-saving cannot help, a
 * fresh copy can (TE2 r54 #4). */
export const DAMAGED_PDF_MESSAGE =
  "This PDF looks damaged or incomplete. Download it again from your insurer or email, then upload it.";
/** A file named .docx whose zip holds no Word document (TE2 r59 #3: it was called an "archive"). */
export const DAMAGED_DOCX_MESSAGE =
  "This Word file looks damaged. Open it in Word and save it again, or download it again, then upload it.";
/** What is left of a PDF whose first bytes are not its header: the header a little later (junk before it), or the PDF
 * body's own structure words in its first or last bytes. Plain text, a web page or another format has neither. */
function pdfRemnant(bytes: Uint8Array): boolean {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // A header at the start of a line within the first 1 KB (junk before it): only a PDF has it there (Critic #1070 LOW).
  if (/(?:^|[\r\n])%PDF-\d\.\d/.test(buffer.subarray(0, 1024).toString("latin1"))) return true;
  // A piece cut from a PDF's middle keeps neither header nor end marker, but keeps its objects ("3 0 obj … endobj",
  // "/Type /Page") (TE2 r54: 2,000 bytes from a PDF's middle). Two different kinds of structure, each in its PDF form, so
  // a note or web page that mentions one PDF word is not taken for a PDF.
  const text = [buffer.subarray(0, 64 * 1024), buffer.subarray(Math.max(0, buffer.length - 64 * 1024))].map((w) => w.toString("latin1")).join("\n");
  const kinds = [/(?:^|[\r\n\s])\d+\s+\d+\s+obj\b/, /(?:^|[\r\n\s>])endobj\b/, /(?:^|[\r\n])endstream\b/, /(?:^|[\r\n])%%EOF/, /(?:^|[\r\n])startxref\b/, /\/Type\s*\/[A-Z][A-Za-z]+/];
  return kinds.filter((k) => k.test(text)).length >= 2;
}

export function sniffFileFormat(bytes: Uint8Array): FormatSniff {
  if (bytes.length < 8) {
    return { ok: false, reasonCode: "CORRUPTED_FILE", message: `That file is too small to be a readable document. ${ACCEPTED_FORMATS_MESSAGE}` };
  }
  const head4 = ascii(bytes, 0, 4);
  const head8 = ascii(bytes, 0, 8);

  // Executables first -- never accepted, whatever they are called.
  if (
    head4.startsWith("MZ") ||
    head4 === "\x7fELF" ||
    ["\xfe\xed\xfa\xce", "\xfe\xed\xfa\xcf", "\xce\xfa\xed\xfe", "\xcf\xfa\xed\xfe", "\xca\xfe\xba\xbe"].includes(head4)
  ) {
    return { ok: false, reasonCode: "EXECUTABLE_FILE", message: `Executable files are never accepted. ${ACCEPTED_FORMATS_MESSAGE}` };
  }

  if (ascii(bytes, 0, 5) === "%PDF-") return { ok: true, format: "pdf" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { ok: true, format: "jpeg" };
  if (head8 === "\x89PNG\r\n\x1a\n") return { ok: true, format: "png" };
  if (head4 === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return { ok: true, format: "webp" };
  if (head4 === "II*\x00" || head4 === "MM\x00*") return { ok: true, format: "tiff" };

  // ISO-BMFF (ftyp) container: HEIC/HEIF/AVIF photos. The deployed runtime
  // cannot reliably decode HEVC-encoded HEIC, so these are rejected with a
  // way forward rather than accepted and failed later.
  if (ascii(bytes, 4, 4) === "ftyp") {
    return {
      ok: false,
      reasonCode: "UNSUPPORTED_FORMAT",
      message: `HEIC/HEIF photos are not supported yet. Share or export the photo as JPEG or PDF and upload that instead. ${ACCEPTED_FORMATS_MESSAGE}`,
    };
  }

  if (head4.startsWith("PK")) {
    if (zipContains(bytes, MAIN_PART)) return { ok: true, format: "docx" };
    // A spreadsheet, a slide deck or an OpenDocument file is a zip inside, but the household uploaded a document, not
    // an archive: "upload the documents inside it" told them nothing they could do.
    // Only when the zip's own first entry is one of that kind's parts: a "download all" archive that holds a
    // spreadsheet among other files shows the spreadsheet's inner names too, and is still an archive (Critic 2).
    const first = zipFirstEntryName(bytes);
    const office = /^(?:\[Content_Types\]\.xml$|_rels\/|docProps\/|customXml\/|xl\/|ppt\/)/.test(first);
    const kind = office && zipContains(bytes, "xl/workbook.") ? "excel" : office && zipContains(bytes, "ppt/presentation.xml") ? "powerpoint"
      : first === "mimetype" && zipContains(bytes, "application/vnd.oasis.opendocument") ? "opendocument" : null;
    if (kind) return { ok: false, reasonCode: "UNSUPPORTED_FORMAT", message: OTHER_KIND_MESSAGES[kind] };
    return {
      ok: false,
      reasonCode: "ARCHIVE_FILE",
      message: `Archives are not accepted -- upload the documents inside it individually. ${ACCEPTED_FORMATS_MESSAGE}`,
    };
  }
  if (head4.startsWith("Rar!") || head8.startsWith("7z\xbc\xaf") || (bytes[0] === 0x1f && bytes[1] === 0x8b)) {
    return { ok: false, reasonCode: "ARCHIVE_FILE", message: `Archives are not accepted -- upload the documents inside it individually. ${ACCEPTED_FORMATS_MESSAGE}` };
  }

  // Word, Excel and PowerPoint files saved in the format before 2007 (.doc, .xls, .ppt) share one signature.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    // A newer file (.docx, .xlsx) locked with a password is wrapped in it too, under this name: calling a .docx "an older
    // format" and asking for a .docx gave its owner nothing to do.
    const locked = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(Buffer.from("EncryptedPackage", "utf16le"));
    return { ok: false, reasonCode: "UNSUPPORTED_FORMAT", message: locked ? OTHER_KIND_MESSAGES.lockedOffice : OTHER_KIND_MESSAGES.oldOffice };
  }
  if (ascii(bytes, 0, 5) === "{\\rtf") return { ok: false, reasonCode: "UNSUPPORTED_FORMAT", message: OTHER_KIND_MESSAGES.rtf };
  if (/^\s*(?:<!doctype\s+html|<html[\s>])/i.test(ascii(bytes, bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0, 256))) {
    return { ok: false, reasonCode: "UNSUPPORTED_FORMAT", message: OTHER_KIND_MESSAGES.webPage };
  }
  return { ok: false, reasonCode: "UNSUPPORTED_FORMAT", message: `That file format is not supported. ${ACCEPTED_FORMATS_MESSAGE}` };
}

export type DocumentUploadValidation =
  | { valid: true; format: SupportedUploadFormat }
  | { valid: false; reasonCode: DocumentUploadRejection; message: string };

function extensionOf(filename: string) {
  const match = /\.[a-z0-9]+$/i.exec(filename.trim());
  return match ? match[0].toLowerCase() : "";
}

/** Validates an upload end to end: size, real file signature, and that the
 * client-declared extension and MIME type both agree with what the bytes
 * actually are. A mismatch is always rejected -- a renamed or mislabelled
 * file never slips through on one check alone. */
export function validateDocumentUpload(args: {
  filename: string;
  mimeType: string;
  byteSize: number;
  bytes: Uint8Array;
  maxBytes: number;
}): DocumentUploadValidation {
  if (args.byteSize <= 0) return { valid: false, reasonCode: "EMPTY_FILE", message: "The uploaded file is empty." };
  if (args.byteSize > args.maxBytes) {
    return { valid: false, reasonCode: "FILE_TOO_LARGE", message: `Files must be ${Math.floor(args.maxBytes / (1024 * 1024))} MB or smaller.` };
  }
  const sniffed = sniffFileFormat(args.bytes);
  const extension = extensionOf(args.filename);
  // A file NAMED .pdf whose bytes are something else (a zip renamed, a web
  // page saved as .pdf) is described as what the person thinks it is: it
  // isn't a real PDF. Executables keep their own message.
  if (!sniffed.ok && extension === ".pdf" && sniffed.reasonCode === "UNSUPPORTED_FORMAT" && pdfRemnant(args.bytes)) {
    return { valid: false, reasonCode: "CORRUPTED_FILE", message: DAMAGED_PDF_MESSAGE };
  }
  // A file named .docx that is a zip with no Word document in it: the household uploaded a Word file, not an archive.
  if (!sniffed.ok && extension === ".docx" && sniffed.reasonCode === "ARCHIVE_FILE" && ascii(args.bytes, 0, 2) === "PK") {
    return { valid: false, reasonCode: "CORRUPTED_FILE", message: DAMAGED_DOCX_MESSAGE };
  }
  // A spreadsheet, slides or an older Office file named .pdf is told what it is: "not a real PDF" left the household
  // to work that out (Test engineer on #1398). A web page saved as .pdf keeps the PDF message, which fits it.
  if (!sniffed.ok && extension === ".pdf" && (Object.values(OTHER_KIND_MESSAGES) as string[]).includes(sniffed.message) && sniffed.message !== OTHER_KIND_MESSAGES.webPage) {
    return { valid: false, reasonCode: sniffed.reasonCode, message: sniffed.message };
  }
  if (!sniffed.ok && extension === ".pdf" && (sniffed.reasonCode === "ARCHIVE_FILE" || sniffed.reasonCode === "UNSUPPORTED_FORMAT")) {
    return { valid: false, reasonCode: sniffed.reasonCode, message: NOT_A_REAL_PDF_MESSAGE };
  }
  if (!sniffed.ok) return { valid: false, reasonCode: sniffed.reasonCode, message: sniffed.message };

  const knownExtension = SUPPORTED_UPLOAD_FORMATS.some((f) => FORMAT_EXTENSIONS[f].includes(extension));
  if (!knownExtension) {
    return { valid: false, reasonCode: "UNSUPPORTED_EXTENSION", message: `"${extension || "(none)"}" is not a supported file extension. ${ACCEPTED_FORMATS_MESSAGE}` };
  }
  if (!FORMAT_EXTENSIONS[sniffed.format].includes(extension)) {
    return {
      valid: false,
      reasonCode: "SIGNATURE_MISMATCH",
      message: "The file's contents do not match its extension. Re-save or re-export the document, then upload it again.",
    };
  }
  const mime = (args.mimeType || "").toLowerCase().split(";")[0].trim();
  const knownMime = SUPPORTED_UPLOAD_FORMATS.some((f) => FORMAT_MIME_TYPES[f].includes(mime));
  if (!knownMime) {
    return { valid: false, reasonCode: "UNSUPPORTED_MIME_TYPE", message: `That file type is not supported. ${ACCEPTED_FORMATS_MESSAGE}` };
  }
  if (!FORMAT_MIME_TYPES[sniffed.format].includes(mime)) {
    return { valid: false, reasonCode: "MIME_EXTENSION_MISMATCH", message: "The file's declared type does not match its contents. Re-save the document and upload it again." };
  }
  return { valid: true, format: sniffed.format };
}

/** Upload-time decode probe for image formats: a corrupted image is rejected
 * at upload with a useful message instead of failing minutes later in the
 * background. Returns null when fine, or a safe message. */
export async function probeImageDecodes(bytes: Uint8Array, format: SupportedUploadFormat): Promise<string | null> {
  if (format === "pdf" || format === "docx") return null;
  try {
    const sharp = (await import("sharp")).default;
    const metadata = await sharp(Buffer.from(bytes), { pages: 1 }).metadata();
    if (!metadata.width || !metadata.height) throw new Error("no dimensions");
    return null;
  } catch {
    return "That image could not be read -- it may be corrupted. Re-export or re-photograph the document, then upload it again.";
  }
}

// ---------------------------------------------------------------------------
// Normalization for extraction
// ---------------------------------------------------------------------------

/** How many pages of one scan file (a multi-page TIFF from a scanner or fax) are read. A scan of 25 or 60 pages used to
 * be cut to its first 20 with no word: the later pages' benefits were simply absent. Every page is read now, up to this
 * many; a longer scan is refused with the reason and the way round it, never read in part without saying so. */
export const MAX_IMAGE_PAGES = 100;
/** The most the pages may weigh together once prepared for reading, so one very long colour scan cannot exhaust memory.
 * Only a scan longer than ALWAYS_READ_PAGES is weighed: a scan of that many pages or fewer was always read whole,
 * whatever it weighs, and still is (Critic #1368). */
export const MAX_IMAGE_BYTES = 200 * 1024 * 1024;
export const ALWAYS_READ_PAGES = 20;
const MAX_IMAGE_DIMENSION = 2600; // px -- plenty for OCR, bounded for memory.

/** Wraps one image upload (possibly multi-frame TIFF) into a PDF, one page
 * per frame, so the ordinary scanned-page pipeline (page store -> OCR ->
 * extraction, with page-numbered citations) applies unchanged. A scan too long to read whole throws
 * SCAN_TOO_LONG_MESSAGE (shown to the household as it is). */
export async function imageToPdf(bytes: Uint8Array, format: SupportedUploadFormat, limits: { maxPages?: number; maxBytes?: number } = {}): Promise<Uint8Array> {
  const sharp = (await import("sharp")).default;
  const buffer = Buffer.from(bytes);
  const metadata = await sharp(buffer).metadata();
  const frameCount = format === "tiff" ? Math.max(metadata.pages ?? 1, 1) : 1;
  const tooLong = async () => new (await import("./processing-errors")).UserActionableProcessingError((await import("./processing-errors")).SCAN_TOO_LONG_MESSAGE);
  if (frameCount > 1 && frameCount > (limits.maxPages ?? MAX_IMAGE_PAGES)) throw await tooLong();
  const pdf = await PDFDocument.create();
  let prepared = 0;
  for (let frame = 0; frame < frameCount; frame++) {
    const frameSharp = sharp(buffer, { page: frame }).rotate(); // honour EXIF orientation
    const png = await frameSharp
      .resize({ width: MAX_IMAGE_DIMENSION, height: MAX_IMAGE_DIMENSION, fit: "inside", withoutEnlargement: true })
      .png()
      .toBuffer();
    prepared += png.length;
    if (frameCount > ALWAYS_READ_PAGES && prepared > (limits.maxBytes ?? MAX_IMAGE_BYTES)) throw await tooLong();
    const embedded = await pdf.embedPng(png);
    const page = pdf.addPage([embedded.width, embedded.height]);
    page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    // Written into the PDF now, so this page's decoded pixels are let go before the next page is opened. Held until
    // save(), a 100-page fax took 1.6 GB (Test engineer on #1368: 247 MB with this line, same output).
    await embedded.embed();
  }
  return pdf.save();
}

const DOCX_PAGE_CHARACTERS = 2800;

/** Reads a .docx body as text, keeping the two things a benefit schedule
 * needs: TABLE ROWS (each row one line, its cells joined by a tab -- the same
 * shape the PDF layout reader stores, so the deterministic benefit-row parser
 * reads a Word schedule exactly like a PDF one) and PRINTED PAGES (a hard page
 * break, or the page break Word recorded when it last laid the document out,
 * starts a new stored page, so a citation points at the page the person sees).
 *
 * The XML is scanned as text with JSZip; nothing embedded is ever executed.
 * A document with no recorded page breaks falls back to splitting on
 * paragraph boundaries every ~2,800 characters; a package this reader cannot
 * make sense of falls back to mammoth's plain-text read. */
export async function docxToPages(bytes: Uint8Array): Promise<PdfPage[]> {
  let structured: string[][] | null = null;
  try {
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(Buffer.from(bytes));
    const read = await docxParts(zip);
    const xml = await read("word/document.xml");
    if (xml) {
      const styles = docxUnstatedStyles((await read("word/styles.xml")) ?? "");
      const body = docxBodyLines(xml, styles);
      structured = body.pages;
      await placeMargins(body, read, styles);
    }
  } catch {
    structured = null;
  }
  const hasText = structured?.some((page) => page.some((line) => line.trim()));
  if (!structured || !hasText) {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    structured = [result.value.split(/\n+/)];
  }
  const printedPages = structured.map((lines) => lines.map((l) => l.replace(/[ \u00a0]+/g, " ").replace(/^ +|\s+$/g, "")).filter((l) => l.trim())).filter((lines) => lines.length);
  if (printedPages.length > 1) {
    return printedPages.map((lines, index) => ({ pageNumber: index + 1, text: lines.join("\n"), imageCount: 0, extractionMethod: "native" as const }));
  }
  // No page breaks recorded: split on line boundaries, as before.
  const pages: PdfPage[] = [];
  let current: string[] = [];
  let currentLength = 0;
  const flush = () => {
    if (!current.length) return;
    pages.push({ pageNumber: pages.length + 1, text: current.join("\n"), imageCount: 0, extractionMethod: "native" });
    current = [];
    currentLength = 0;
  };
  for (const line of printedPages[0] ?? []) {
    if (currentLength + line.length > DOCX_PAGE_CHARACTERS && current.length) flush();
    current.push(line);
    currentLength += line.length + 1;
  }
  flush();
  return pages;
}

const marginKey = (line: string) => line.replace(/\s+/g, " ").trim().toLowerCase();

type DocxSection = { /** Where the section ends: the page, and how many lines that page held then. */ page: number; line: number; /** Its own settings. */ xml: string };
type DocxBody = { pages: string[][]; sections: DocxSection[] };

/** Puts what Word prints at the top and bottom of each page (often the insurer, the policy number, the insured person)
 * into the body's pages. Those words are kept in files of their own, and a document in sections (one per insured person,
 * say) has its own for each section:
 *  - only a file a section really uses is read: the one for ordinary pages, the first-page one only when the section
 *    has a different first page, the even-page one only when the document prints odd and even pages differently. A
 *    template's leftover header that no page shows is never read (another person's name and policy number);
 *  - a section's header is put where that section starts, and its footer at the end of the page it starts on, so each
 *    person's name stands above that person's own figures;
 *  - a line is put once: one the body or an earlier section already prints is not repeated. */
async function placeMargins(body: DocxBody, read: (name: string) => Promise<string | null>, styles?: DocxStyles): Promise<void> {
  const rels = new Map<string, string>();
  for (const m of ((await read("word/_rels/document.xml.rels")) ?? "").matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1], target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target && !/\bTargetMode="External"/.test(m[0])) rels.set(id, target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, ""));
  }
  if (!rels.size) return;
  const oddAndEven = /<w:evenAndOddHeaders(?![^>]*w:val="(?:0|false|off)")[^>]*>/.test((await read("word/settings.xml")) ?? "");
  // Where each header and footer goes. A section's header stands where the section starts. Its footer stands where the
  // section ends when that is on the page it started on (several sections on one page each keep their own footer under
  // their own lines; Test engineer on #1360), else at the foot of the page it started on.
  const placed: { page: number; line: number; lines: string[]; top: boolean; order: number }[] = [];
  let start = { page: 0, line: 0 }, before = { top: new Set<string>(), bottom: new Set<string>() };
  for (const [order, section] of body.sections.entries()) {
    const differentFirst = /<w:titlePg(?![^>]*w:val="(?:0|false|off)")[^>]*>/.test(section.xml);
    const used = (kind: "header" | "footer") => ["first", "default", "even"].flatMap((type) => {
      if ((type === "first" && !differentFirst) || (type === "even" && !oddAndEven)) return [];
      return [...section.xml.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*>`, "g"))].filter((m) => new RegExp(`w:type="${type}"`).test(m[0]))
        .map((m) => rels.get(/r:id="([^"]+)"/.exec(m[0])?.[1] ?? "")).filter((name): name is string => !!name);
    });
    // A section that starts at the very end of a page's lines starts on the next page when there is one.
    const at = start.line >= (body.pages[start.page]?.length ?? 0) && start.page + 1 < body.pages.length && start.line > 0 ? { page: start.page + 1, line: 0 } : start;
    // A section with no line of its own (an empty paragraph that only ends it: a blank page in Word) places nothing, so
    // its person's name never stands over the next section's figures (Critic #1360); its words stay unread, and unseen.
    const empty = section.page === start.page && section.line === start.line;
    if (!empty) {
      // A line is left out only when this section's own lines already print it, or the section just before placed the
      // very same line (one header running on over two sections is read once). Compared with everything read so far,
      // a third section whose header repeats the first one's got none, and its figures stood under the second
      // person's name (Test engineer on #1360: sections A, B, A).
      const own = new Set<string>();
      for (let page = at.page; page <= section.page; page++) {
        const lines = body.pages[page] ?? [];
        for (let line = page === at.page ? at.line : 0; line < (page === section.page ? section.line : lines.length); line++) own.add(marginKey(lines[line]));
      }
      const read1 = async (kind: "header" | "footer", last: Set<string>) => {
        const all: string[] = [];
        for (const name of used(kind)) all.push(...docxMarginLines((await read(name)) ?? "", styles));
        const keys = new Set<string>(), kept = all.filter((line) => { const key = marginKey(line); if (keys.has(key)) return false; keys.add(key); return !own.has(key) && !last.has(key); });
        return { kept, keys };
      };
      const top = await read1("header", before.top), bottom = await read1("footer", before.bottom);
      before = { top: top.keys, bottom: bottom.keys };
      placed.push({ ...at, lines: top.kept, top: true, order });
      placed.push(at.page === section.page ? { page: section.page, line: section.line, lines: bottom.kept, top: false, order }
        : { page: at.page, line: (body.pages[at.page] ?? []).length, lines: bottom.kept, top: false, order });
    }
    start = { page: section.page, line: section.line };
  }
  // Put in from the end of the document backwards, so no place is moved by the lines put in after it. At one place, a
  // footer (of the section that ends there) comes before the header (of the section that starts there).
  placed.sort((a, b) => b.page - a.page || b.line - a.line || Number(b.top) - Number(a.top) || b.order - a.order);
  for (const place of placed) (body.pages[place.page] ?? (body.pages[place.page] = [])).splice(place.line, 0, ...place.lines);
}

/** The lines of one Word header or footer file, without its page counter. Word keeps the counter as the page it last
 * showed ("Page 3 of 6"), alone on its line or beside other words ("Form ABC-12 <tab> Page 1 of 6", "Ltd.Page 1 of 6"),
 * in the page words of any language the page-mark check knows (lib/documents/page-of.ts): left on the first page it
 * would read as that page's own mark, and a whole document would be told it "stops at page 1 of 6". The counter is taken
 * off wherever it ends a cell of the line and the other words are kept. A cell printed empty keeps its place, as in the
 * body's tables, and a number in a table cell is a value, not a counter: a bare number is a counter only when it is all
 * the line prints. A short "P.123" or "PG 12" straight after a number's own label ("Policy No: P.123") is that number,
 * not a counter, unless it says of how many pages. Exported for tests. */
export function docxMarginLines(xml: string, styles?: DocxStyles): string[] {
  const of = `(?:${OF_WORD}|/)`;
  const counter = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${PAGE_WORD}|pg\\.?|p\\.)\\s*\\d{1,3}(?:\\s*${of}\\s*\\d{0,3})?\\)?\\s*$`, "iu");
  const labelled = /(?<!\bpage\s+)(?<![\p{L}\p{N}])(?:no|nos|number|num|ref|reference|id)\b\s*[.:#]*\s*(?:pg\.?|p\.)\s*\d{1,3}\s*$/iu;
  // All a line prints is a counter, its numbers there or not yet filled in ("3", "2 / 9", "Page of"): no words to keep.
  const bare = new RegExp(`^\\(?(?:\\d{1,3}(?:\\s*${of}\\s*\\d{1,3})?|${PAGE_WORD}(?:\\s*${of})?)\\)?$`, "iu");
  const tidy = (part: string) => part.replace(/[ \u00a0]+/g, " ").trim();
  return docxXmlToPageLines(xml, styles).flat().map((line) => {
    if (bare.test(tidy(line.replace(/\t/g, " ")))) return "";
    return line.split("\t")
      .map((cell, c, all) => cell.split(/\s\|\s/).map((part, i, parts) => (labelled.test(`${parts[i - 1] ?? all[c - 1] ?? ""} ${tidy(part)}`) ? tidy(part) : tidy(part).replace(counter, "")).replace(/[\s,;:(\-\u2013\u2014|]+$/, "").trim()).filter(Boolean).join(" | "))
      .join("\t").replace(/\t+$/, "");
  }).filter((line) => line.trim());
}

/** A column heading that names one plan to choose from: "Plan A", "Option 2", "Silver plan", "Gold". A closed list, so
 * that a fact about one plan ("Plan limit", "Plan premium") is never taken for a plan of its own. */
const TIER_WORD = "(?:bronze|silver|gold|platinum|diamond|basic|standard|classic|essential|enhanced|premier|deluxe|elite|executive)";
const PLAN_COLUMN = new RegExp(`^(?:(?:plan|option|tier|class|level|package)\\s+(?:[a-z]\\d?|\\d{1,4}|[ivx]{1,4}|${TIER_WORD})|${TIER_WORD}(?:\\s+(?:plan|option|tier|package))?)$`, "i");

/** A row that adds the plans up ("Total premium", "Total sum assured", "Total"): its merged amount is all of them together,
 * not each one's. "Total and permanent disability" and "Total annual limit" are benefits. */
const ADDS_UP = /\btotals?\b(?!\s+(?:and|&|or|permanent|loss|disab\w*|paralysis|blindness|deafness|incapacity|knee|hip|(?:[\w-]+\s+){0,2}limits?)\b)/i;
/** A later row that heads its columns with facts, not plans, ends the plan headings above it. */
const FACT_COLUMN = /^(?:sums?\s+(?:insured|assured)|(?:(?:annual|yearly|monthly|total)\s+)?premiums?|limits?|amounts?|excess|deductibles?|waiting\s+periods?|date\s+of\s+birth)$/i;

/** The slots of one Word table row, with a value merged across plan columns given to each plan it covers. The page prints
 * "Dental | S$500 | S$900" with the S$500 cell lying under both Plan A and Plan B: kept in the first slot only, Plan B
 * lost a benefit it has. Only a short value is repeated, never the row's own label, and only where every column it
 * covers is headed by a plan's name: across "Sum insured | Premium", or two people, one amount is not each column's. */
function sharedByPlans(cells: string[], spans: number[], headings: string[]) {
  if (ADDS_UP.test(cells[0] ?? "")) return cells;
  return cells.map((cell, at) => {
    const from = spans[at];
    if (cell || from === at || from === 0 || !cells[from] || cells[from].length > 60) return cell;
    for (let col = from; col < cells.length && spans[col] === from; col++) if (!PLAN_COLUMN.test(headings[col] ?? "")) return cell;
    return cells[from];
  });
}

function decodeXmlText(value: string) {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

/** word/document.xml -> pages of lines. Exported for regression tests. */
export function docxXmlToPageLines(xml: string, styles?: DocxStyles): string[][] {
  return docxBodyLines(xml, styles).pages;
}

/** What a Word file's named styles say about words the page does not state: hidden, or struck through. */
type Unstated = { vanish?: boolean; strike?: boolean; dstrike?: boolean };
export type DocxStyles = { byId: Map<string, Unstated>; defaultParagraph: string | null };
const UNSTATED_SETTINGS = ["vanish", "strike", "dstrike"] as const;
const settingOn = (attrs: string) => !/w:val="(?:0|false|off)"/.test(attrs);

/** Reads word/styles.xml. A style says a setting itself or takes it from the style it is based on; a setting a style
 * switches off stays off for the styles built on it. Only the style's own run settings count: a table style's settings
 * for its header row or banded rows are about some cells only, and are not read. */
export function docxUnstatedStyles(xml: string): DocxStyles {
  const own = new Map<string, { basedOn: string | null; says: Unstated }>();
  let defaultParagraph: string | null = null;
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = /w:styleId="([^"]+)"/.exec(m[1])?.[1];
    if (!id) continue;
    if (/w:type="paragraph"/.test(m[1]) && /w:default="(?:1|true|on)"/.test(m[1])) defaultParagraph = id;
    const inner = m[2].replace(/<w:tblStylePr\b[\s\S]*?<\/w:tblStylePr>/g, "");
    const settings = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(inner)?.[1] ?? "";
    const says: Unstated = {};
    for (const name of UNSTATED_SETTINGS) {
      const tag = new RegExp(`<w:${name}(?=[\\s/>])([^>]*)>`).exec(settings);
      if (tag) says[name] = settingOn(tag[1]);
    }
    own.set(id, { basedOn: /<w:basedOn\b[^>]*w:val="([^"]+)"/.exec(inner)?.[1] ?? null, says });
  }
  const byId = new Map<string, Unstated>();
  for (const id of own.keys()) {
    const says: Unstated = {};
    const seen = new Set<string>();
    for (let at: string | null = id; at && own.has(at) && !seen.has(at); at = own.get(at)!.basedOn) {
      seen.add(at);
      for (const name of UNSTATED_SETTINGS) if (says[name] === undefined && own.get(at)!.says[name] !== undefined) says[name] = own.get(at)!.says[name];
    }
    if (UNSTATED_SETTINGS.some((name) => says[name] !== undefined)) byId.set(id, says);
  }
  return { byId, defaultParagraph };
}

/** Something printed in a table cell: a paragraph (its typed line breaks kept as "\n"), or a row of a table inside the
 * cell. */
type CellPiece = { text: string; row: boolean };
type WordTable = {
  /** The row being read: each slot's cell, and for each slot the slot where its cell starts. */
  cells: CellPiece[][]; spans: number[];
  /** The cell being read, and how many columns it covers. */
  pieces: CellPiece[]; span: number;
  /** The table's latest row that names two plans or more. */
  planHeadings: string[];
  /** The rows so far, for a table inside another one's cell. */
  rows: string[];
  /** The table's latest row that heads its columns: every slot a short name, no figure. */
  columnNames: string[];
};

/** The lines a table row prints. */
function rowLines(table: WordTable): string[] {
  const { cells, spans } = table;
  // A cell that holds a table is a frame for it: its words and its rows are lines of their own, cell after cell.
  // Run together in one cell, three benefits and their three amounts became one line.
  // Two such tables side by side are two people's, or two plans': each is read under the name printed over its column.
  // Without it "Accidental death S$20,000" under "Bob" followed Alice's rows as if it were hers.
  if (cells.some((cell) => cell.some((piece) => piece.row))) {
    const sideBySide = cells.filter((cell) => cell.some((piece) => piece.row)).length > 1;
    return cells.flatMap((cell, at) => [...(sideBySide && cell.some((piece) => piece.row) && table.columnNames[at] ? [table.columnNames[at]] : []), ...cell.flatMap((piece) => (piece.row ? [piece.text] : brokenLines(piece.text)))]);
  }
  // A row of one cell is a box around paragraphs, and its paragraphs are lines as they are outside a table.
  if (cells.length && new Set(spans).size === 1 && spans[0] === 0) return cells[0].flatMap((piece) => brokenLines(piece.text));
  const typed = cells.map((cell) => cell.flatMap((piece) => piece.text.split("\n")).map((line) => line.trim()));
  const row = typed.map((cell) => cell.filter(Boolean).join(" "));
  if (row.filter(Boolean).length > 1 && row.every((name) => name.length <= 60 && !/\d{3}|\p{Sc}/u.test(name))) table.columnNames = A_LABEL.test(row[0]) ? [] : row;
  if (row.slice(1).filter((name) => PLAN_COLUMN.test(name)).length >= 2) table.planHeadings = row;
  else if (row.slice(1).some((name) => FACT_COLUMN.test(name)) || /^names?$/i.test(row[0] ?? "")) table.planHeadings = [];
  else return (listTyped(typed) ?? [row]).map((each) => printedRow(sharedByPlans(each, spans, table.planHeadings)));
  return [printedRow(row)];
}
/** "Policyholder | Alice Tan" is a label and its value, not the names of two columns. */
const A_LABEL = /:$|\b(?:insured|assured|\w*holder|owner|name|address|number|no|date|person|member|insurer|agent|adviser|occupation)\b/i;
const printedRow = (cells: string[]) => cells.join("\t").replace(/\t+$/, "");

/** A list typed inside one table row: every name in one cell, one under the other, and every amount in the next
 * one. Each name goes with the amount beside it; run together, the first benefit took all of the amounts. It is such a
 * list only when every cell that prints anything prints the same number of lines, each name starts as a name does and says what it is, and
 * either another cell prints nothing but a figure or a date on every line or each name ends in a colon. A name or a
 * value that only runs over two lines never does, nor does a list whose empty lines say that a name has no value (a
 * heading typed among the names), or whose second line only says how the first one is counted ("Per Trip"). */
function listTyped(typed: string[][]): string[][] | null {
  const cells = typed.map((cell) => cell.filter(Boolean));
  const printed = cells.filter((cell) => cell.length), names = cells.find((cell) => cell.some((line) => /\p{L}/u.test(line))) ?? [];
  if (names.length < 2 || printed.length < 2 || printed.some((cell) => cell.length !== names.length)) return null;
  if (names.some((name, i) => !STARTS_AS_A_NAME.test(name) || ONLY_A_NAMES_END.test(name) || (i > 0 && RUNS_ON.test(names[i - 1])))) return null;
  if (!names.every((name) => /\p{L}.*:$/u.test(name)) && !printed.some((cell) => cell !== names && cell.every((line) => wholeTypedFigure(line)))) return null;
  const others = cells.filter((cell) => cell !== names && cell.length), colons = names.every((name) => name.endsWith(":"));
  if (others.some((cell) => cell.some((line) => RUNS_ON.test(line) || /\btimes$/i.test(line)))) return null;
  if (names.some((name, i) => i > 0 && COUNTS_THE_FIRST.test(name)) && !COUNTS_THE_FIRST.test(names[0])) return null;
  // Two dates and no amount are the start and the end of one period.
  if (!colons && names.length === 2 && !others.some((cell) => cell.every((line) => wholeTypedFigure(line) && !A_DATE.test(line) && !/^\d{1,2}$/.test(line)))) return null;
  // An empty line before the first value, or after a value whose name is too short to run over two lines, is the place
  // of a name that has no value.
  const typedNames = typed[cells.indexOf(names)];
  if (typed.some((cell, at) => cells[at].length && cells[at] !== names && emptyBeside(typedNames, cell))) return null;
  return names.map((_, i) => cells.map((cell) => cell[i] ?? ""));
}
function emptyBeside(names: string[], values: string[]) {
  const gaps = (cell: string[]) => { const at: number[] = [0]; for (const line of cell) if (line) at.push(0); else at[at.length - 1]++; return at.slice(0, -1); };
  const words = names.filter(Boolean), beside = gaps(names);
  return gaps(values).some((empty, i) => empty > beside[i] && (i === 0 || words[i - 1].length < 20));
}
const COUNTS_THE_FIRST = /^(?:per|each|every|max(?:imum)?|min(?:imum)?|up|both|including|excluding|inclusive|exclusive|subject|lump)\b/i;
const A_DATE = /^\d{1,2}[ ./-](?:\d{1,2}|\p{L}{3,9})[ ./-]\d{2,4}$/u;
const STARTS_AS_A_NAME = /^(?:[(\[]?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)\]]\s*)?\p{Lu}/u;
/** A line that is not finished: the next one goes on with it. */
const RUNS_ON = /(?:[,&/(–—-]|(?<!\p{L})(?:a|an|the|and|or|of|for|to|by|per|in|on|at|from|with|due|up|your|our|is|are|any|each|no|not|under|than|except|including|excluding|(?:not|never)\s+(?:cover|pay|include)))$/iu;
/** "Benefit" under "Hospital cash" is the rest of that name. */
const ONLY_A_NAMES_END = /^(?:benefits?|cover(?:age)?|insurance|plan|policy|limits?|allowance|expenses|fees|charges|amount|rider)\s*:?$/i;
const WHOLE_FIGURE = /^(?:(?:\p{L}{1,3}\.?\s?)?\p{Sc}\s?|\p{Lu}{2,3}\.?\s?)?\d{1,3}(?:[,. ]?\d{3})*(?:\.\d{1,2})?(?:\s?%|\s?\p{Lu}{3}|\s?\p{Sc})?$|^(?:nil|n\/a|-|–|—)$|^\d{1,2}[ ./-](?:\d{1,2}|\p{L}{3,9})[ ./-]\d{2,4}$/iu;

/** An explicitly currency-marked amount with one simple benefit unit is still a complete value in
 * a parallel list. A bare count, conditional amount, or multiple figures do not establish a list. */
const TYPED_MONEY_WITH_UNIT = new RegExp(String.raw`^(?:(?:[A-Za-z]{1,3}\.?\s?)?\p{Sc}|RM|Rs\.?|Rp\.?|${ISO_CODES})\s?\d{1,3}(?:[,. ]?\d{3})*(?:\.\d{1,2})?\s+(?:per\s+(?:day|night|week|month|year|visit|trip|claim|accident|event|person|item|session)|a\s+(?:day|night|week|month|year)|daily|weekly|monthly|yearly|annually)$`, "u");
function wholeTypedFigure(line: string): boolean {
  return WHOLE_FIGURE.test(line) || TYPED_MONEY_WITH_UNIT.test(line);
}

/** The lines of a paragraph with typed line breaks. A break before a new name, title or numbered item starts a line, as
 * it is printed: joined, "Accidental death: S$100,000" and the benefit under it were one line. A break inside a
 * sentence, or between a label and its value, is only a wrapped line. */
function brokenLines(text: string): string[] {
  const lines: string[] = [];
  const parts = text.split("\n");
  for (const [i, part] of parts.entries()) {
    const last = lines[lines.length - 1];
    if (last === undefined || !last.trim()) lines.push(part);
    else if (!part.trim()) continue;
    // "Sum assured" and the one amount typed under it are a label and its value.
    else if (AN_AMOUNT.test(part.trim()) && !/\d/.test(last) && !AN_AMOUNT.test((parts[i + 1] ?? "").trim())) lines[lines.length - 1] = `${last} ${part}`;
    else if (STARTS_AS_A_NAME.test(part.trim()) && !/:\s*$/.test(last) && !RUNS_ON.test(last.trim())) lines.push(part);
    else lines[lines.length - 1] = `${last} ${part}`;
  }
  return lines;
}

const AN_AMOUNT = /^(?:\p{L}{0,3}\.?\s?\p{Sc}|\p{Lu}{2,3}\s?)\s?\d/u;

/** A tick, cross or box that Word saves as a character of a symbol font. Any other symbol is left out, as before. */
function symbolMark(attrs: string): string {
  const font = (/w:font="([^"]+)"/.exec(attrs)?.[1] ?? "").toLowerCase(), code = (parseInt(/w:char="([0-9a-f]+)"/i.exec(attrs)?.[1] ?? "0", 16) & 0xff).toString(16);
  return SYMBOL_MARKS[font]?.[code] ?? "";
}
const SYMBOL_MARKS: Record<string, Record<string, string>> = {
  wingdings: { fc: "✓", fb: "✗", fe: "☑", fd: "☒", a8: "☐", "6f": "☐" },
  "wingdings 2": { "50": "✓", "4f": "✗", "52": "☑", "51": "☒", a3: "☐" },
};

/** The pages of lines, and where each section of the document ends (with that section's own settings). */
function docxBodyLines(xml: string, styles?: DocxStyles): DocxBody {
  const bodyStart = xml.indexOf("<w:body");
  const body = bodyStart >= 0 ? xml.slice(bodyStart) : xml;
  const pages: string[][] = [[]];
  const sections: DocxSection[] = [];
  let sectionXml: string | null = null;
  const endSection = () => { if (sectionXml !== null) sections.push({ page: pages.length - 1, line: pages[pages.length - 1].length, xml: sectionXml }); sectionXml = null; };
  let breakPending = false;
  // A paragraph's own line starts at its first word: a tab or space typed before it is an indent, not an empty table
  // cell (only a table row keeps a leading empty slot; TE on #1360: a tab-indented row lost its plan columns).
  const emitParagraph = (text: string) => { for (const line of brokenLines(text)) emit(line.replace(/^\s+/, "")); };
  const emit = (line: string) => {
    if (!line.trim()) return;
    if (breakPending && pages[pages.length - 1].length) pages.push([]);
    breakPending = false;
    pages[pages.length - 1].push(line);
  };
  // The tables being read, the innermost last: a table can stand inside another one's cell (a Word template often puts
  // the whole page in one outer table).
  const tables: WordTable[] = [];
  let paragraph = "";
  let inText = false;
  // How many shapes' fallback copies the reader is inside.
  let fallbackDepth = 0;
  // Words the page does not state: text moved away from here by a tracked change (its new place is read), text set as
  // hidden, and text struck through. Read as printed, "Sum assured: S$50,000 S$80,000" gave a cancelled amount beside
  // the amount in force, and a hidden draft figure was read as the document's own. A deleted run is saved as
  // <w:delText>, which was never read. The setting counts only on the run itself: a paragraph mark's own, and the
  // former settings a tracked change keeps (<w:rPrChange>), say nothing about the words.
  // The setting can also come from a named style (a "Deleted" or "Superseded" character style, a struck paragraph
  // style): the run's own setting wins, on or off; otherwise the run's style and the paragraph's style decide. Word
  // treats these as switches: struck in both the paragraph's style and the run's style prints unstruck.
  // A text box sits inside a run of a paragraph and holds paragraphs and runs of its own: each paragraph and each run
  // keeps its own settings, and the words after the box take the outer paragraph's and the outer run's again (Critic 2
  // on #1407: a struck paragraph inside a box hid the words printed after the box). A paragraph's own settings block
  // (<w:pPr>) holds the paragraph mark's run settings, which are never a run's.
  let movedAway = 0, formerSettings = 0, paragraphSettings = 0;
  const runs: { says: Unstated; style: string | null; raised?: boolean }[] = [], paragraphStyles: (string | null)[] = [];
  const unstated = () => UNSTATED_SETTINGS.some((name) => {
    const run = runs[runs.length - 1];
    if (run?.says[name] !== undefined) return run.says[name];
    if (!styles) return false;
    const fromParagraph = styles.byId.get(paragraphStyles[paragraphStyles.length - 1] ?? styles.defaultParagraph ?? "")?.[name] === true;
    const fromRun = styles.byId.get(run?.style ?? "")?.[name] === true;
    return fromParagraph !== fromRun;
  });
  let runUnstated = false;
  /** Marks saved beside a run's text, not inside it: read only where the run's own words would be. */
  const runUnstatedNow = () => movedAway > 0 || !runs.length || unstated();
  const token = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:r|w:t|w:tab|w:br|w:cr|w:lastRenderedPageBreak|w:noBreakHyphen|w:sym|w:gridSpan|w:gridBefore|w:txbxContent|w:sectPr|mc:Fallback|w:moveFrom|w:rPrChange|w:pPrChange|w:pPr|w:pStyle|w:rStyle|w:vanish|w:strike|w:dstrike|w:vertAlign)(?=[\s/>])([^>]*?)(\/?)>|<[^>]*>|([^<]+)/g;
  for (let m = token.exec(body); m; m = token.exec(body)) {
    const [, closing, tag, attrs, selfClosing, text] = m;
    if (text !== undefined) { if (inText && !fallbackDepth && !runUnstated && !movedAway) paragraph = runs[runs.length - 1]?.raised ? withRaised(paragraph, decodeXmlText(text)) : paragraph + decodeXmlText(text); continue; }
    if (!tag) continue;
    const open = !closing;
    // A text box is saved twice, once for newer and once for older versions of Word (the "fallback"): the same words,
    // so only the first copy is read.
    if (tag === "mc:Fallback") { if (!selfClosing) fallbackDepth = Math.max(0, fallbackDepth + (open ? 1 : -1)); continue; }
    if (fallbackDepth) continue;
    const table = tables[tables.length - 1];
    switch (tag) {
      // The end of a section: its settings sit in the section's last paragraph (or, for the last section, after the
      // last paragraph), so the section ends once that paragraph's line is out.
      case "w:sectPr":
        if (open && !fallbackDepth) { const end = selfClosing ? -1 : body.indexOf("</w:sectPr>", m.index); sectionXml = end < 0 ? m[0] : body.slice(m.index, end); }
        break;
      // A text box sits inside a paragraph and holds paragraphs of its own: what the paragraph printed before the box is
      // kept (it was wiped when the box's first paragraph began), then the box's lines follow.
      case "w:txbxContent":
        if (open && !selfClosing && paragraph.trim()) {
          if (table) table.pieces.push({ text: paragraph, row: false });
          else emitParagraph(paragraph);
          paragraph = "";
        }
        break;
      case "w:gridSpan": { const n = /w:val="(\d+)"/.exec(attrs); if (open && table && n) table.span = Math.min(Math.max(Number(n[1]), 1), 60); break; }
      case "w:r": if (!selfClosing) { if (open) runs.push({ says: {}, style: null }); else runs.pop(); runUnstated = false; } break;
      case "w:pPr": if (!selfClosing) paragraphSettings = Math.max(0, paragraphSettings + (open ? 1 : -1)); break;
      case "w:moveFrom": if (!selfClosing) movedAway = Math.max(0, movedAway + (open ? 1 : -1)); break;
      case "w:rPrChange": case "w:pPrChange": if (!selfClosing) formerSettings = Math.max(0, formerSettings + (open ? 1 : -1)); break;
      case "w:vanish": case "w:strike": case "w:dstrike": if (open && runs.length && !paragraphSettings && !formerSettings) runs[runs.length - 1].says[tag.slice(2) as keyof Unstated] = settingOn(attrs); break;
      // A raised note number is written apart from the amount it stands beside (raised-marks.ts).
      case "w:vertAlign": if (open && runs.length && !paragraphSettings && !formerSettings) runs[runs.length - 1].raised = /w:val="superscript"/.test(attrs); break;
      case "w:rStyle": { const id = /w:val="([^"]+)"/.exec(attrs)?.[1]; if (open && runs.length && !paragraphSettings && !formerSettings && id) runs[runs.length - 1].style = id; break; }
      case "w:pStyle": { const id = /w:val="([^"]+)"/.exec(attrs)?.[1]; if (open && paragraphStyles.length && !formerSettings && id) paragraphStyles[paragraphStyles.length - 1] = id; break; }
      case "w:t": inText = open && !selfClosing; if (inText) runUnstated = unstated(); break;
      // A run's <w:tab/> is a printed tab; a <w:tab w:val=… w:pos=…/> inside
      // paragraph properties is only a tab-stop definition.
      case "w:tab": if (open && !/w:val=/.test(attrs)) paragraph += table ? " " : "\t"; break;
      // A hyphen that Word keeps on one line is saved as a mark of its own: dropped, "14-30 days" read as "1430 days"
      // and a policy number lost its hyphen.
      case "w:noBreakHyphen": if (open && !runUnstatedNow()) paragraph += "-"; break;
      case "w:sym": if (open && !runUnstatedNow()) paragraph += symbolMark(attrs); break;
      case "w:cr": if (open) paragraph += " "; break;
      case "w:br":
      case "w:lastRenderedPageBreak": {
        const isPage = tag === "w:lastRenderedPageBreak" || /w:type="page"/.test(attrs);
        if (!isPage) { if (open) paragraph += "\n"; break; }
        if (!table) { emitParagraph(paragraph); paragraph = ""; }
        breakPending = true;
        break;
      }
      case "w:p":
        if (open && !selfClosing) { paragraph = ""; paragraphStyles.push(null); }
        else if (!open) {
          paragraphStyles.pop();
          if (table) table.pieces.push({ text: paragraph, row: false });
          else { emitParagraph(paragraph); endSection(); }
          paragraph = "";
        }
        break;
      // A cell printed empty keeps its place as an empty slot, as the PDF reader stores it (lib/documents/layout.ts):
      // dropped, every value after it moved one column left, under another plan's or another person's heading. A cell
      // merged across columns takes as many slots as it covers; one merged down from the row above is an empty slot.
      case "w:tc":
        if (!table) break;
        if (open) { table.pieces = []; table.span = 1; }
        else if (!selfClosing) {
          const from = table.cells.length;
          for (let i = 0; i < table.span; i++) { table.cells.push(i ? [] : table.pieces); table.spans.push(from); }
          table.pieces = [];
        }
        break;
      // Columns a row leaves out at its start, so its first cell stands under a later heading.
      case "w:gridBefore": { const n = /w:val="(\d+)"/.exec(attrs); if (open && table && n && !table.cells.length) for (let i = 0; i < Math.min(Number(n[1]), 60); i++) { table.cells.push([]); table.spans.push(i); } break; }
      case "w:tr":
        if (!table) break;
        if (open) { table.cells = []; table.spans = []; break; }
        // The outermost table's rows are put out as they end, so a page break between two rows falls between them.
        if (tables.length === 1) for (const line of rowLines(table)) emit(line);
        else table.rows.push(...rowLines(table));
        break;
      case "w:tbl": {
        if (selfClosing) break;
        if (open) { tables.push({ cells: [], spans: [], pieces: [], span: 1, planHeadings: [], rows: [], columnNames: [] }); break; }
        const ended = tables.pop(), outer = tables[tables.length - 1];
        // A table inside a cell keeps its own rows. One of a single row, or of a single cell in each row, is only a box
        // around the words of that cell.
        if (ended && outer) { const real = ended.rows.filter((row) => row.trim().includes("\t")).length > 1; outer.pieces.push(...ended.rows.map((text) => ({ text: real ? text : text.replace(/\t+/g, " "), row: real }))); }
        break;
      }
    }
  }
  endSection();
  return { pages, sections };
}
