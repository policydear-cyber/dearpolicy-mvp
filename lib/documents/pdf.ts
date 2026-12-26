import { isCodeName } from "@/lib/policies/document-name";
import { PDF_PASSWORD_INCORRECT_MESSAGE, PDF_PASSWORD_REQUIRED_MESSAGE, UserActionableProcessingError } from "@/lib/documents/processing-errors";
import { existsSync } from "node:fs";
import path from "node:path";
import { renderPageLayout, type PageLine } from "./layout";
import { quarterTurn, turnedBack } from "./raised-marks";

/** PDF.js's own character maps and standard fonts, shipped in pdfjs-dist (and
 * traced into the deployed function by next.config.ts). Without the character
 * maps, a page set in a CJK font that uses a predefined CMap (common in
 * Chinese/English bilingual insurer documents) yields NO text at all -- not
 * even the English on it. Undefined when the folders are not present. */
function pdfjsDataDir(name: "cmaps" | "standard_fonts"): string | undefined {
  const dir = path.join(process.cwd(), "node_modules", "pdfjs-dist", name);
  return existsSync(dir) ? dir + path.sep : undefined;
}

/** The scan bar (lib/documents/ocr.ts OCR_TEXT_BAR; a test holds the two equal): a page with a picture and fewer letters
 * and digits of its own than this is read from its image. */
export const SCAN_TEXT_BAR = 24;

export type PdfPage = {
  pageNumber: number;
  text: string;
  imageCount?: number;
  extractionMethod?: "native" | "ocr";
  /** OCR was needed and the reader returned nothing for this page even after
   * a retry: anything printed only here is not available. */
  unreadable?: boolean;
  /** OCR was needed but no reader looked at the page (none is configured, or reading scans is switched off): it is not
   * known whether anything is printed there, so the document is never called unreadable because of it. */
  notRead?: boolean;
  /** The page's text held a character its font maps to nothing (NUL): no word or figure of it is used, and the page is
   * read from its image instead. */
  unmappedText?: boolean;
  /** Round 10: the reader said the page is hard to read (handwriting, a
   * smudged photo): only parts of it were transcribed with confidence. */
  legibility?: "poor";
  /** The page's text showed signs of a scrambled table and a second reading from its image did not agree with it
   * (lib/documents/layout-check.ts): its text stays searchable, but no amount is read from it. */
  unchecked?: boolean;
  /** Why the two readings of an unchecked page did not agree: kept for the processing history only, never as page text. */
  uncheckedWhy?: string;
  /** Some of the page's figure lines were confirmed by the image reading and some were not: the confirmed lines are kept
   * word for word, and the others keep their words with each figure shown as "[amount not checked]". */
  partChecked?: boolean;
  /** The one currency the page image prints when its text layer prints none: read in memory at intake only (lib/documents/image-currency). */
  imageCurrency?: string;
  /** Every currency the page's image reading names (lib/documents/household-currency): read in memory at intake only. */
  imageCurrencies?: string[];
  /** What kind of difference the two readings had (counts, shapes and positions of the figures, never a figure or a
   * word): kept for the processing history only. */
  checkLog?: string;
  /** Round 10: the page was photographed or scanned sideways or upside down
   * and was read after turning it by this many degrees (clockwise). */
  turnedBy?: number;
  /** Lines and cells recovered from the page geometry. A benefit schedule is a
   * table, and this is what makes it readable as one. */
  lines?: PageLine[];
};

type FormFieldAnnotation = { subtype?: string; fieldType?: string; fieldValue?: unknown; rect?: number[]; hidden?: boolean; noView?: boolean; password?: boolean; multiLine?: boolean;
  options?: { exportValue?: unknown; displayValue?: unknown }[]; actions?: Record<string, unknown> | null; defaultAppearanceData?: { fontSize?: number }; rotation?: number };
/** One piece of page text: where it starts (stored page coordinates, y up), how wide it is, and its words. */
export type PrintedItem = { x: number; y: number; w?: number; text?: string };

/** A line to write on, a row of dots, a dash: printed inside a field's box to show where to type, not words of its own. */
const FILL_LINE = /^[\s_.\-\u2013\u2014\u2026]*$/;

/** The filled-in text and drop-down fields of one page, as text placed where each field is printed (stored page
 * coordinates, y up). Only what a person sees typed in the field:
 *  - a hidden or password field, an empty one, one too small to show anything, one outside the page, and a tick box or
 *    option button (whose stored value is an internal name such as "Yes" or "Off", not printed words) are left out;
 *  - a drop-down is read as the words it shows, never the value it stores for them ("x2");
 *  - a number, date or fixed-shape format is read as the form shows it ("250000" as "S$250,000.00"); a percent format
 *    or any other script, whose shown form cannot be worked out, is left out (shownFieldText);
 *  - a field with a figure, or its own words, printed across it is left out: the printed words are what the person
 *    sees, and reading both glued two amounts into one ("S$210.00S$188.40", Critic #1361). A fill line, dots or a hint
 *    ("DD/MM/YYYY") there is not the value;
 *  - a one-line field's text stands on the same line as the page text beside it (its label): its place is taken from
 *    that text, never guessed, so a value is never read one line above its label (TE on #1361).
 * `printed` is the page's own text; `pageBox` is the page's box. Exported for tests. */
/** A field's typed characters as the form shows them, or null when the form shows something this cannot work out.
 * A number format prints the same figure with separators and a currency sign ("250000" as "S$250,000.00"); a date, time
 * or fixed-shape format (postal code, phone) prints the characters as typed. Most forms put one of these on every amount
 * and date, so leaving them out read the names and left every amount blank (Test engineer on #1361). A percent format
 * shows the figure times a hundred ("0.05" as "5.00%"). Any other script may show anything and is left out. The check a
 * form makes while the person types (AFDate_Keystroke) shows nothing of its own: PDF.js lists it beside a date's format,
 * and every date field that Acrobat makes read as empty for it. */
function shownFieldText(value: string, actions: Record<string, unknown> | null | undefined): string | null {
  const format = actions?.Format;
  const script = (Array.isArray(format) ? format : format == null ? [] : [format]).filter((part): part is string => typeof part === "string")
    .filter((part) => !/^\s*AF(?:Date|Time|Number|Percent|Special)_Keystroke(?:Ex)?\([^;]*\)\s*;?\s*$/.test(part)).join(";").trim();
  if (!script) return value;
  const percent = /^AFPercent_Format\(\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*false\s*)?\)\s*;?$/.exec(script);
  if (percent) {
    const typed = value.replace(/\s+/g, "");
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(typed)) return null;
    const figure = (Number(typed) * 100).toFixed(Math.min(Number(percent[1]), 6));
    return `${/^[23]$/.test(percent[2]) ? figure.replace(".", ",") : figure}%`;
  }
  const number = /^AFNumber_Format\(\s*(\d+)\s*,\s*(\d+)\s*,\s*\d+\s*,\s*\d+\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*(true|false)\s*\)\s*;?$/.exec(script);
  if (number) {
    const typed = value.replace(/\s+/g, "");
    if (!/^-?\d+(?:\.\d+)?$/.test(typed)) return value;
    const decimals = Math.min(Number(number[1]), 6), style = Number(number[2]);
    const [whole, fraction = ""] = Math.abs(Number(typed)).toFixed(decimals).split(".");
    const comma = style === 2 || style === 3, grouped = style === 0 || style === 2 ? whole.replace(/\B(?=(\d{3})+$)/g, comma ? "." : ",") : whole;
    const figure = (typed.startsWith("-") ? "-" : "") + grouped + (fraction ? (comma ? "," : ".") + fraction : "");
    const sign = number[3].replace(/\\u([0-9a-fA-F]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
    if (!sign.trim() || sign.includes("\\")) return figure;
    return number[4] === "true" ? sign + figure : figure + sign;
  }
  if (/^AF(?:Date|Time|Special)_Format(?:Ex)?\([^;]*\)\s*;?$/.test(script)) return value;
  return null;
}

export function formFieldItems(annotations: unknown[], printed: readonly PrintedItem[] = [], pageBox?: readonly number[] | null): { text: string; stored: number[]; w: number }[] {
  const out: { text: string; stored: number[]; w: number }[] = [];
  const box = pageBox && pageBox.length >= 4 && pageBox.every((n) => Number.isFinite(n))
    ? [Math.min(pageBox[0], pageBox[2]), Math.min(pageBox[1], pageBox[3]), Math.max(pageBox[0], pageBox[2]), Math.max(pageBox[1], pageBox[3])] : null;
  const words = printed.filter((t) => !FILL_LINE.test(t.text ?? "x"));
  for (const raw of annotations) {
    const a = raw as FormFieldAnnotation;
    if (a?.subtype !== "Widget" || (a.fieldType !== "Tx" && a.fieldType !== "Ch")) continue;
    if (a.hidden || a.noView || a.password) continue;
    const rect = a.rect;
    if (!Array.isArray(rect) || rect.length < 4 || !rect.every((n) => Number.isFinite(n))) continue;
    const [x1, y1, x2, y2] = [Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])];
    if (x2 - x1 < 3 || y2 - y1 < 3) continue;
    if (box && (x1 >= box[2] || x2 <= box[0] || y1 >= box[3] || y2 <= box[1])) continue;
    let values = (Array.isArray(a.fieldValue) ? a.fieldValue : [a.fieldValue]).filter((v): v is string => typeof v === "string");
    if (a.fieldType === "Ch" && Array.isArray(a.options) && a.options.length) {
      // What the list shows for each stored value; a value the list does not hold shows nothing a person chose from it.
      const shown = values.map((v) => a.options!.find((o) => o?.exportValue === v)?.displayValue);
      if (shown.some((v) => typeof v !== "string")) continue;
      values = shown as string[];
    } else if (a.fieldType === "Tx") {
      const shown = values.map((v) => shownFieldText(v, a.actions));
      if (shown.some((v) => v == null)) continue;
      values = shown as string[];
    }
    const typed = values.join(", ");
    // Only a box made for several lines prints several: a line break typed into a one-line box shows as one line.
    const lines = (a.multiLine ? typed.split(/\r\n?|\n/) : [typed]).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!lines.length) continue;
    // Page text across the box: it starts inside it, or starts to its left and runs into it. A run that ends in a line
    // to write on ("Policy No: ________") is counted only as far as its words go.
    const plain = (text: string) => text.replace(/\s+/g, "").toLowerCase();
    const across = words.flatMap((t) => {
      // Text whose words are not known is taken for a figure: the field is left out, never read over it.
      const text = t.text ?? "0", core = text.replace(/[\s_.\-\u2013\u2014\u2026]{3,}$/, "");
      const end = t.x + Math.max(t.w ?? 0, 0) * (text.length ? core.length / text.length : 1);
      return t.y >= y1 && t.y <= y2 && core.trim() && ((t.x >= x1 && t.x <= x2) || (t.x < x1 && end > x1 + 1)) ? [{ core, end, inside: t.x >= x1 }] : [];
    });
    // Printed there and itself the value (a figure, or the very words typed): the printed words are what is read, and
    // reading both glued two amounts into one. A hint ("DD/MM/YYYY", "S$", "Enter name", a "%" or a "/") is not the
    // value: the typed words are read after it (Test engineer on #1361: every such field lost what was typed).
    if (across.some((t) => /\d/.test(t.core) || lines.some((line) => plain(line) === plain(t.core)))) continue;
    const afterHint = Math.max(x1 + 2, ...across.filter((t) => t.inside).map((t) => t.end + 3));
    const height = y2 - y1;
    // A box of several typed lines prints them from its top, one line height apart; a one-line box prints on its middle.
    const size = Math.min(Math.max(a.defaultAppearanceData?.fontSize || (lines.length > 1 ? 10 : height * 0.6), 4), 14);
    const guess = y1 + (height - size) / 2 + size * 0.2;
    // The line the box stands on: page text whose own line runs through the box (its label, the next column), also when
    // the box starts a little above that line's foot. A box taller than wide runs up the page:
    // no line of the page is its line, and it keeps its own place (Test engineer: a turned table lost four amounts).
    // Text beside the box, never over or under it: a line printed across the box's own width is another row's words,
    // and a value set on it was glued to them (Test engineer 2: "L00100000.50" on a tightly set page).
    const besideBox = words.filter((t) => t.x + Math.max(t.w ?? 0, 0) <= x1 + 1 || t.x >= x2 - 1);
    const nearest = (low: number) => besideBox.filter((t) => t.y >= low && t.y <= y2 - size * 0.3).sort((p, q) => Math.abs(p.y - guess) - Math.abs(q.y - guess))[0];
    // A box taller than wide runs up the page. With one line of the page beside it, that is its line ("Sum Assured:"
    // beside a turned box); beside several lines (a table on a turned page) no one line is its own and it keeps its place.
    const tall = height > x2 - x1;
    const through = tall ? besideBox.filter((t) => t.y >= y1 - 1 && t.y <= y2) : [];
    const oneLine = through.length > 0 && through.every((t) => Math.abs(t.y - through[0].y) <= 2);
    // A line that runs through the box comes first; one just under the box's foot only when none does, so on a tightly
    // set page a value is never moved to the row below.
    const beside = lines.length !== 1 ? undefined : tall ? (oneLine ? through[0] : undefined) : nearest(y1 - 1) ?? nearest(y1 - size * 0.7);
    lines.forEach((text, index) => {
      const y = lines.length > 1 ? y2 - size * 1.2 * (index + 1) : beside ? beside.y : guess;
      let x = lines.length > 1 ? x1 + 2 : afterHint;
      // Page text that the page's rows would put on this same line, printed where the value starts (another row's label
      // on a tightly set page): the value starts clear of it, so the two are never read as one token ("L0010" + "0000.50").
      const row = (at: number) => Math.round(at / 4) * 4;
      for (const t of words) {
        const end = t.x + Math.max(t.w ?? 0, 0);
        if (row(t.y) === row(y) && t.x <= x + 1 && end > x - 8) x = Math.max(x, end + 8);
      }
      out.push({ text, stored: [1, 0, 0, 1, x, y], w: Math.min(x2 - x1, text.length * size * 0.5) });
    });
  }
  return out;
}

export async function extractPdfPages(
  bytes: Uint8Array,
  password?: string,
  onProgress?: (completedPages: number, totalPages: number) => void | Promise<void>,
): Promise<PdfPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  try {
    // Preserve the processing options across PDF.js versions whose TypeScript
    // declarations no longer list the optional legacy isEvalSupported flag.
    const documentOptions = {
      // PDF.js TRANSFERS the buffer it is given and leaves the caller holding a
      // detached ArrayBuffer. The same bytes are needed afterwards to render
      // image-backed pages for OCR, so hand PDF.js its own copy. Without this,
      // any PDF that needs OCR fails with "Cannot perform Construct on a
      // detached ArrayBuffer" after the text pass has already succeeded.
      data: new Uint8Array(bytes),
      password: password || undefined,
      useSystemFonts: true,
      isEvalSupported: false,
      cMapUrl: pdfjsDataDir("cmaps"),
      cMapPacked: true,
      standardFontDataUrl: pdfjsDataDir("standard_fonts"),
    };
    const task = pdfjs.getDocument(documentOptions);
    const pdf = await task.promise;
    const pages: PdfPage[] = [];

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      // Keep the position of every text item. Joining with spaces was throwing
      // away the layout, which is where a benefit table lives.
      // A page stored turned (a landscape statement kept as a portrait page with /Rotate 90) prints its rows along the
      // stored page's x axis: read in the stored coordinates, every table column came out as one line ("StatusIn ForceIn
      // Force", "100,000.002,000.00500.00") and no figure could be tied to its row (a household's schedules, held back
      // since October). Such a page is read where each item is as the page is shown. But a page whose text runs plainly
      // left to right in the stored coordinates and that a viewer only turned (and saved with /Rotate) reads right in
      // them, and not as shown (Critic #401). So the frame is chosen per page by the text's own direction: as shown only
      // when the page is turned and most of its text runs left to right there; otherwise the stored coordinates, as
      // before. y counts up from the bottom, as the layout expects.
      const viewport = page.getViewport({ scale: 1 });
      const items = content.items.flatMap((item) => "str" in item && String(item.str).trim()
        ? [{ text: String(item.str), stored: (item.transform ?? [1, 0, 0, 1, 0, 0]) as number[], w: Number(item.width ?? 0) }] : []);
      // A page with almost no text but one or more painted images is normally a
      // scan. Remembering that signal lets the ingestion pipeline OCR only the
      // affected pages instead of reprocessing an otherwise healthy PDF.
      const operators = await page.getOperatorList();
      const imageOperations = new Set([
        pdfjs.OPS.paintImageXObject,
        pdfjs.OPS.paintInlineImageXObject,
        pdfjs.OPS.paintImageMaskXObject,
      ]);
      const imageCount = operators.fnArray.reduce(
        (count, operation) => count + (imageOperations.has(operation) ? 1 : 0),
        0,
      );
      // A fillable form (a certificate the insurer's system filled in and never flattened) prints its labels as page text
      // and keeps every value -- the policy number, the insured person, the sums insured -- in form fields, which are not
      // page text: the page read as a list of labels with nothing beside them. Each filled field is read where it is
      // printed, so its value lands beside its own label. Not on a scanned page (a picture with almost no text of its
      // own): there the labels are in the picture, the page is read from its image as before, and the fields' text must
      // not make it look already read (TE on #1361: bare amounts with no labels).
      const printedCharacters = (items.map((i) => i.text).join("").match(/[\p{L}\p{N}]/gu) ?? []).length;
      if (!(imageCount > 0 && printedCharacters < SCAN_TEXT_BAR)) {
        items.push(...formFieldItems(await page.getAnnotations().catch(() => []), items.map((i) => ({ x: Number(i.stored[4] ?? 0), y: Number(i.stored[5] ?? 0), w: i.w, text: i.text })), page.view));
      }
      const shownOf = (t: number[]) => pdfjs.Util.transform(viewport.transform, t) as number[];
      // Left to right on the shown page: its baseline runs along +x (a > 0) and barely rises or falls (|b| small).
      const readsAcross = (t: number[]) => t[0] > 0 && Math.abs(t[1]) <= Math.abs(t[0]) * 0.1;
      const turned = ((page.rotate ?? 0) % 360 + 360) % 360 !== 0;
      const asShown = turned && items.filter((i) => readsAcross(shownOf(i.stored))).length * 2 > items.length;
      const heightOf = (t: number[]) => Math.hypot(t[2] ?? 0, t[3] ?? 0) || undefined;
      // A page drawn sideways or upside down with no /Rotate to say so: most of its words run across in neither frame.
      const pageWide = (page.view?.[2] ?? 0) - (page.view?.[0] ?? 0), pageHigh = (page.view?.[3] ?? 0) - (page.view?.[1] ?? 0);
      const turn = asShown || items.filter((i) => readsAcross(i.stored)).length * 2 > items.length ? 0 : quarterTurn(items.map((i) => i.stored));
      const stored = (i: (typeof items)[number]) => { const [x, y] = turnedBack(Number(i.stored[4] ?? 0), Number(i.stored[5] ?? 0), turn, pageWide, pageHigh); return { text: i.text, x, y, w: i.w, h: heightOf(i.stored) }; };
      const shown = (i: (typeof items)[number]) => { const t = shownOf(i.stored); return { text: i.text, x: Number(t[4] ?? 0), y: viewport.height - Number(t[5] ?? 0), w: i.w, h: heightOf(i.stored) }; };
      // On a turned page, text that runs across only in the other frame (a footer added plainly after the page was turned,
      // or a line stamped upright on a page a viewer turned) is its own block, laid out in that frame and put after the
      // rest, never glued into the main block's lines (Critic #401).
      const apart = turn ? items.filter((i) => quarterTurn([i.stored, i.stored, i.stored]) !== turn) : !turned ? [] : asShown ? items.filter((i) => !readsAcross(shownOf(i.stored)) && readsAcross(i.stored))
        : items.filter((i) => !readsAcross(i.stored) && readsAcross(shownOf(i.stored)));
      const rest = items.filter((i) => !apart.includes(i));
      const main = renderPageLayout(rest.map(asShown ? shown : stored), turn % 2 ? pageHigh : turn ? pageWide : viewport.width);
      const plain = (i: (typeof items)[number]) => ({ text: i.text, x: Number(i.stored[4] ?? 0), y: Number(i.stored[5] ?? 0), w: i.w, h: heightOf(i.stored) });
      const extra = apart.length ? renderPageLayout(apart.map(turn ? plain : asShown ? stored : shown), viewport.width) : null;
      const layout = extra ? { text: [main.text, extra.text].filter(Boolean).join("\n"), lines: [...main.lines, ...extra.lines] } : main;
      const text = layout.text || content.items.map((item) => ("str" in item ? String(item.str) : "")).join(" ").replace(/\s+/g, " ").trim();
      // A NUL is a glyph the font maps to no character: a digit of an amount may be one ("S$ 15<NUL>,000"). Dropping it
      // would make another amount, and keeping it fails the upload (the database refuses it), so the page's text is not
      // used at all: the page is read from its image, or said to be not read (Critic #400).
      if (text.includes("\u0000")) pages.push({ pageNumber, text: "", imageCount, extractionMethod: "native", unmappedText: true });
      else pages.push({ pageNumber, text, imageCount, extractionMethod: "native", lines: layout.lines });
      await onProgress?.(pageNumber, pdf.numPages);
    }

    return pages;
  } catch (error) {
    const anyError = error as { name?: string; code?: number; message?: string };
    const message = anyError?.message ?? "";
    if (anyError?.name === "PasswordException" || anyError?.code === 1 || anyError?.code === 2 || /password/i.test(message)) {
      if (!password || anyError?.code === 1 || /no password|need password/i.test(message)) {
        throw new UserActionableProcessingError(PDF_PASSWORD_REQUIRED_MESSAGE);
      }
      throw new UserActionableProcessingError(PDF_PASSWORD_INCORRECT_MESSAGE);
    }
    throw error;
  }
}

/** Round 7 (port): the Title in the PDF's own document properties, when it
 * reads as one (not a generator's or a word processor's placeholder).
 *
 * A password-protected PDF keeps its properties encrypted. pdf-lib does not decrypt, so it gave the encrypted bytes as
 * the title: a string of random characters, often with a NUL, which the database refuses ("invalid byte sequence for
 * encoding UTF8: 0x00"), so every password-protected PDF failed after its password was entered correctly (10 Nov). Such
 * a PDF's title is read by PDF.js with the same password, and a title holding a control character or a replacement
 * character is never a title. */
export async function pdfDocumentTitle(bytes: Uint8Array, password?: string): Promise<string | null> {
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const title = ((doc.isEncrypted ? await decryptedTitle(bytes, password) : doc.getTitle()) ?? "").replace(/\s+/g, " ").trim();
  if (/[\u0000-\u001f\u007f-\u009f\ufffd]/.test(title)) return null;
  if (title.length < 4 || title.length > 120 || /^(?:untitled|document\d*|microsoft word|scan\d*|img[_-]?\d+)/i.test(title) || /\.(?:pdf|docx?|jpe?g|png)$/i.test(title)) return null;
  // A system's code for the file ("SGGRP_COI_APP", "POL_SCHED_V2"), not a name a person reads: one word joined by underscores.
  if (isCodeName(title)) return null;
  return title;
}

async function decryptedTitle(bytes: Uint8Array, password?: string): Promise<string | null> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // PDF.js takes over the buffer it is given: its own copy, as in extractPdfPages.
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), password: password || undefined, isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0]);
  try {
    const { info } = await (await task.promise).getMetadata();
    const title = (info as { Title?: unknown } | null)?.Title;
    return typeof title === "string" ? title : null;
  } finally {
    await task.destroy();
  }
}

/** Whether a stored file is a PDF that won't open as asked (19 Nov: Read again on a locked PDF that had been read with its
 * password, typed at upload and never stored, failed and took its working reading with it): "needed" when it is locked
 * and no password is given, "incorrect" when the password given doesn't open it, else null. An owner-password-only PDF
 * opens without one. A file with no /Encrypt is never locked, so pdf.js runs only on encrypted files. Not a PDF, or not
 * openable for another reason: null, and the read goes ahead as before (Critic #565 MED-1, cost LOW). */
export async function pdfPasswordProblem(bytes: Uint8Array, password?: string): Promise<"needed" | "incorrect" | null> {
  if (!(bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) return null; // %PDF
  if (!Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes("/Encrypt")) return null;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), password: password || undefined, isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0]);
  try {
    await task.promise;
    return null;
  } catch (error) {
    const e = error as { name?: string; code?: number };
    if (e?.name !== "PasswordException" || (e.code !== 1 && e.code !== 2)) return null; // 1 NEED_PASSWORD, 2 INCORRECT_PASSWORD
    return password ? "incorrect" : "needed";
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
