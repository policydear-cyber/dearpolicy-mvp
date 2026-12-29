import { docxParts } from "./docx-parts";
import { PDFDocument } from "pdf-lib";
import { ALWAYS_READ_PAGES, MAX_IMAGE_BYTES, docxToPages } from "@/lib/documents/formats";
import type { PdfPage } from "@/lib/documents/pdf";

/** The pictures in a Word file that are big enough to be a page or a table someone pasted in. A schedule scanned or
 * photographed and put into a Word file was dropped without a word: the file counted as fully read, and the benefits
 * printed in the picture were simply absent. Each such picture is read as a page of its own, after the file's text, by
 * the same reader as any scanned page. */
type Shown = { target: string | null; crop: [number, number, number, number]; /** Shown so small, or as so thin a strip, that it is as likely a logo or a signature: read, but not missed when nothing is found in it. */ slight?: boolean; strip?: boolean };

/** A picture shown smaller than this (in EMU, 914,400 to the inch) is usually a logo, a signature or an icon. */
const INCH = 914_400, MIN_WIDTH = 2.5 * INCH, MIN_HEIGHT = 0.8 * INCH;
/** Unless it is a strip across the page (a table pasted in slices) or has the pixels of a whole page (a phone photo of
 * the schedule, shown two inches wide). */
const STRIP = { width: 4 * INCH, height: 0.3 * INCH }, THUMBNAIL = { width: 1.5 * INCH, height: INCH, pixels: 900 };
/** In a page header, where letterheads stand, only a picture that covers most of the page; as it is as often a border or a
 * watermark behind the text, it is `slight` too. */
const PAGE_WIDTH = 5 * INCH, PAGE_HEIGHT = 5 * INCH;
const MIN_PIXELS = { width: 300, height: 80 };
const MAX_DIMENSION = 2600; // as for an uploaded image (formats.ts)
const MAX_PICTURES = 100;

const HIDDEN = String.raw`<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:vanish(?:\s+w:val="(?:1|true|on)")?\s*\/>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>\s*`;
/** What a reader of the document sees: not what a tracked change deleted or moved away, not a picture in hidden text, and not the second copy of a
 * drawing Word keeps for older versions. */
const shownXml = (xml: string) => xml
  .replace(/<mc:Fallback\b[^>]*>[\s\S]*?<\/mc:Fallback>/g, "")
  .replace(/<w:(del|moveFrom)\b(?:[^>]*[^/>])?>[\s\S]*?<\/w:\1>/g, "")
  .replace(new RegExp(HIDDEN + String.raw`(?:<w:drawing\b[^>]*>[\s\S]*?<\/w:drawing>|<w:pict\b[^>]*>[\s\S]*?<\/w:pict>)`, "g"), "");

const lengthInEmu = (style: string, name: "width" | "height") => {
  const m = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([\\d.]+)\\s*(pt|in|cm|mm|px)?`, "i").exec(style);
  return m ? Number(m[1]) * { pt: 12_700, in: 914_400, cm: 360_000, mm: 36_000, px: 9_525 }[(m[2] ?? "px").toLowerCase() as "pt"] : 0;
};

/** The large pictures of the document's body, in order, each once. A null target is a picture the file only links to. */
export function docxShownPictures(documentXml: string, relsXml: string, header = false): Shown[] {
  const rels = new Map<string, string | null>();
  for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1], target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) rels.set(id, /\bTargetMode="External"/.test(m[0]) ? null : target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, ""));
  }
  const found: Shown[] = [], seen = new Set<string>();
  const add = (id: string | undefined, width: number, height: number, crop: Shown["crop"]) => {
    if (!id || !rels.has(id)) return;
    const large = header ? width >= PAGE_WIDTH && height >= PAGE_HEIGHT : width >= MIN_WIDTH && height >= MIN_HEIGHT;
    const slight = !header && ((width >= STRIP.width && height >= STRIP.height) || (width >= THUMBNAIL.width && height >= THUMBNAIL.height));
    if (!large && !slight) return;
    const target = rels.get(id) ?? null, key = `${target ?? id}|${crop.join()}`;
    if (!seen.has(key)) { seen.add(key); found.push(large && !header ? { target, crop } : { target, crop, slight: true, strip: width >= STRIP.width }); }
  };
  for (const m of shownXml(documentXml).matchAll(/<w:drawing\b[^>]*>([\s\S]*?)<\/w:drawing>|<v:shape\b([^>]*)>((?:(?!<w:drawing\b|<v:shape\b|<\/v:shape>)[\s\S])*)/g)) {
    if (m[1] === undefined) {
      const style = /\bstyle="([^"]*)"/.exec(m[2])?.[1] ?? "";
      if (!/visibility\s*:\s*hidden/i.test(style)) add(/<v:imagedata\b[^>]*\br:id="([^"]+)"/.exec(m[3])?.[1], lengthInEmu(style, "width"), lengthInEmu(style, "height"), [0, 0, 0, 0]);
      continue;
    }
    if (/<wp:docPr\b[^>]*\bhidden="(?:1|true)"/.test(m[1])) continue;
    const size = (tag: string, xml: string) => {
      const t = new RegExp(`<${tag}\\b[^>]*\\bcx="\\d+"[^>]*>`).exec(xml)?.[0] ?? "";
      return [Number(/\bcx="(\d+)"/.exec(t)?.[1] ?? 0), Number(/\bcy="(\d+)"/.exec(t)?.[1] ?? 0)];
    };
    const pictures = [...m[1].matchAll(/<pic:pic\b[^>]*>([\s\S]*?)<\/pic:pic>/g)].map((p) => p[1]);
    for (const picture of pictures) {
      const blip = /<a:blip\b[^>]*>/.exec(picture)?.[0] ?? "";
      // Alone, a picture is as large as its drawing; in a group, as its own frame says.
      const [width, height] = pictures.length > 1 ? size("a:ext", picture) : size("wp:extent", m[1]);
      const cut = /<a:srcRect\b[^>]*>/.exec(picture)?.[0] ?? "";
      const side = (name: string) => Math.max(0, Number(new RegExp(`\\b${name}="(-?\\d+)"`).exec(cut)?.[1] ?? 0)) / 100_000;
      add(/\br:(?:embed|link)="([^"]+)"/.exec(blip)?.[1], width, height, [side("l"), side("t"), side("r"), side("b")]);
    }
  }
  return found;
}

/** A picture format the reader can open, by its first bytes; Word's own drawing formats (EMF, WMF) are not one. */
const canOpen = (b: Buffer) => (b[0] === 0xff && b[1] === 0xd8) || b.toString("latin1", 0, 4) === "\x89PNG" || b.toString("latin1", 0, 4) === "GIF8"
  || (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") || /^(?:II\*\0|MM\0\*)$/.test(b.toString("latin1", 0, 4));

/** The header and footer files some page prints: the first-page one only when a section has a different first page, the
 * even-page one only when odd and even pages differ. A template's leftover header is never read (as in formats.ts). */
function headersInUse(body: string, rels: string, settings: string): string[] {
  const on = (xml: string, tag: string) => new RegExp(`<w:${tag}(?![^>]*w:val="(?:0|false|off)")[^>]*>`).test(xml);
  const names = [...body.matchAll(/<w:sectPr\b[^>]*>[\s\S]*?<\/w:sectPr>/g)].flatMap(([section]) =>
    [...section.matchAll(/<w:(?:header|footer)Reference\b[^>]*>/g)].flatMap(([reference]) => {
      const type = /\bw:type="(\w+)"/.exec(reference)?.[1] ?? "default", id = /\br:id="([^"]+)"/.exec(reference)?.[1];
      if ((type === "first" && !on(section, "titlePg")) || (type === "even" && !on(settings, "evenAndOddHeaders"))) return [];
      const found = [...rels.matchAll(/<Relationship\b[^>]*>/g)].find((m) => /\bId="([^"]+)"/.exec(m[0])?.[1] === id)?.[0];
      return found ? [(/\bTarget="([^"]+)"/.exec(found)?.[1] ?? "").replace(/^(?:\/word\/|\.\/)/, "")] : [];
    }));
  return [...new Set(names)].filter(Boolean);
}

/** The picture pages that follow a Word file's `textPages` pages of text, and the PDF their numbers point into for the
 * scanned-page reader (a blank page stands for each page of text). A picture that cannot be opened is a page that could
 * not be read, so the household is told of it. Null when the file has no such picture. */
export async function docxPicturePages(bytes: Uint8Array, textPages: number, maxBytes = MAX_IMAGE_BYTES): Promise<{ pdf: Uint8Array; pages: PdfPage[]; quiet: Set<number> } | null> {
  const zip = await (await import("jszip")).default.loadAsync(Buffer.from(bytes));
  const part = await docxParts(zip), read = async (name: string) => (await part(name)) ?? "";
  const body = await read("word/document.xml"), rels = await read("word/_rels/document.xml.rels");
  const shown = docxShownPictures(body, rels);
  for (const name of headersInUse(body, rels, await read("word/settings.xml"))) {
    const placed = docxShownPictures(await read(`word/${name}`), await read(`word/_rels/${name}.rels`), true);
    shown.push(...placed.filter((one) => !shown.some((other) => other.target === one.target)));
  }
  if (!shown.length) return null;
  const { UserActionableProcessingError, SCAN_TOO_LONG_MESSAGE } = await import("./processing-errors");
  if (shown.length > MAX_PICTURES && !textPages) throw new UserActionableProcessingError(SCAN_TOO_LONG_MESSAGE);
  const sharp = (await import("sharp")).default;
  const pdf = await PDFDocument.create();
  // The same file always gives the same bytes: a reading that waits for the scanned-page reader is picked up by them.
  pdf.setCreationDate(new Date(0)); pdf.setModificationDate(new Date(0));
  for (let i = 0; i < textPages; i++) pdf.addPage([100, 100]);
  const pages: PdfPage[] = [], quiet = new Set<number>();
  let prepared = 0, full = false;
  for (const { target, crop, slight, strip } of shown) {
    // A file with text of its own is still read; its pictures past the limit are named as pages not read.
    if (pages.length >= MAX_PICTURES) full = true;
    const image = target && !full ? await zip.file(target)?.async("nodebuffer") : undefined;
    let png: Buffer | null = null, small = false;
    if (image && canOpen(image)) {
      try {
        // Turned upright first, then only the part the document shows: what is cropped away is not on the page.
        const upright = await sharp(image, { pages: 1 }).rotate().toBuffer({ resolveWithObject: true });
        const { width, height } = upright.info, left = Math.round(width * crop[0]), top = Math.round(height * crop[1]);
        const area = { left, top, width: Math.round(width * (1 - crop[2])) - left, height: Math.round(height * (1 - crop[3])) - top };
        const least = !slight ? MIN_PIXELS : strip ? { width: 600, height: 40 } : { width: THUMBNAIL.pixels, height: THUMBNAIL.pixels };
        small = area.width < least.width || area.height < least.height;
        if (!small) png = await sharp(upright.data).extract(area).resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true }).png().toBuffer();
      } catch { png = null; }
    }
    if (small || (slight && !png && !full)) continue;
    const pageNumber = textPages + pages.length + 1;
    // As for a long scan (imageToPdf): many photographs cannot exhaust memory once opened.
    if (png && shown.length > ALWAYS_READ_PAGES && prepared + png.length > maxBytes) {
      if (!textPages) throw new UserActionableProcessingError(SCAN_TOO_LONG_MESSAGE);
      full = true; png = null;
    }
    if (!png) { pdf.addPage([100, 100]); pages.push({ pageNumber, text: "", imageCount: 0, extractionMethod: "native", unreadable: true }); continue; }
    prepared += png.length;
    const embedded = await pdf.embedPng(png);
    pdf.addPage([embedded.width, embedded.height]).drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    await embedded.embed(); // written now, so its pixels are let go before the next one
    pages.push({ pageNumber, text: "", imageCount: 1, extractionMethod: "native" });
    if (slight || await mostlyColour(png)) quiet.add(pageNumber);
  }
  return pages.length ? { pdf: await pdf.save(), pages, quiet } : null;
}

/** Most of the picture is strong colour: a photograph or a banner, not a sheet of paper. Only used to say what a picture
 * nothing was read from is; every picture is still given to the reader. */
async function mostlyColour(png: Buffer): Promise<boolean> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(png).flatten({ background: "#ffffff" }).toColourspace("srgb").resize(64, 64, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  if (info.channels < 3) return false;
  let coloured = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const most = Math.max(data[i], data[i + 1], data[i + 2]), least = Math.min(data[i], data[i + 1], data[i + 2]);
    if (most > 0 && (most - least) / most > 0.25) coloured++;
  }
  return coloured > 0.6 * 64 * 64;
}

/** A Word file as pages: its text, then its large pictures. `ocrBytes` is what the scanned-page reader reads the picture
 * pages from (null when there are none), and `settle` is applied once it has: a cover photo or a banner in which it found
 * nothing, or a logo or signature, is not a page that could not be read, so it never makes a fully read file say so. */
export async function readDocx(bytes: Uint8Array): Promise<{ pages: PdfPage[]; ocrBytes: Uint8Array | null; note: string | null; settle: (pages: PdfPage[]) => PdfPage[] }> {
  const text = await docxToPages(bytes), pictures = await docxPicturePages(bytes, text.length);
  if (!pictures) return { pages: text, ocrBytes: null, note: null, settle: (pages) => pages };
  return { pages: [...text, ...pictures.pages], ocrBytes: pictures.pdf, note: text.length ? picturePagesNote(pictures.pages.map((p) => p.pageNumber)) : null,
    settle: (pages) => pages.map((p) => (pictures.quiet.has(p.pageNumber) && p.unreadable && !p.notRead && !p.text.trim() ? { ...p, unreadable: false } : p)) };
}

/** Where the household finds what a picture said: its page number is not one Word prints. */
function picturePagesNote(pages: number[]): string | null {
  if (!pages.length) return null;
  const list = pages.length === 1 ? `page ${pages[0]}` : `pages ${pages[0]} to ${pages[pages.length - 1]}`;
  return `This Word file has ${pages.length === 1 ? "a picture" : `${pages.length} pictures`} in it. DearPolicy reads ${pages.length === 1 ? "it" : "them"} after the text, as ${list}.`;
}
