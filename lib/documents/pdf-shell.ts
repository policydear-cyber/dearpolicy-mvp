import { createHash } from "node:crypto";
import { sniffFileFormat } from "@/lib/documents/formats";
import { ADOBE_FORM_MESSAGE, ATTACHMENTS_ONLY_MESSAGE } from "@/lib/documents/processing-errors";
import type { PdfPage } from "@/lib/documents/pdf";

/** PDFs whose own pages are not the document: a portfolio or an email saved with its files inside, and an Adobe form that
 * shows "Please wait..." in every other program. Their one page was read as the whole document: marked ready with nothing
 * in it, or "no readable text, upload a clearer scan", which cannot help. */

/** How many documents (PDF, Word file, scan) a PDF carries inside it, attached to the file or to a page. A data file an
 * insurer's system adds (XML) is not one. */
export async function attachedDocuments(bytes: Uint8Array, password?: string): Promise<number> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), password: password || undefined, isEvalSupported: false } as Parameters<typeof pdfjs.getDocument>[0]);
  try {
    const pdf = await task.promise;
    const ids = [...((await pdf.getAttachments())?.keys() ?? [])];
    for (let n = 1; n <= pdf.numPages; n++) for (const a of await (await pdf.getPage(n)).getAnnotations()) if (a.subtype === "FileAttachment" && a.fileId) ids.push(String(a.fileId));
    // The same document attached to the file and pinned to a page is one document.
    const documents = new Set<string>();
    for (const id of new Set(ids)) {
      const content = await pdf.getAttachmentContent(id).catch(() => null);
      if (content && sniffFileFormat(content).ok) documents.add(createHash("sha256").update(content).digest("hex"));
    }
    return documents.size;
  } finally {
    await task.destroy().catch(() => undefined);
  }
}

/** The page Adobe puts in a portfolio for programs that cannot open one, and the one it puts in such a form. */
const PORTFOLIO_PAGE = /\bopen\s+this\s+PDF\s+portfolio\s+in\b/i;
const ADOBE_FORM_PAGE = /\bif\s+this\s+message\s+is\s+not\s+eventually\s+replaced\s+with\s+the\s+proper\s+contents\s+of\s+the\s+document\b/i;

/** Why a PDF's own pages hold nothing to read, or null when they do. Only when those pages are all the file prints: a
 * page with a picture may be a scan, and a file with text of its own beside the notice is read as it is. */
export function pdfShellProblem(pages: Pick<PdfPage, "text" | "imageCount">[], attached: number): string | null {
  const text = pages.map((p) => p.text).join("\n");
  if (pages.length <= 2 && text.length < 1_500) {
    if (ADOBE_FORM_PAGE.test(text)) return ADOBE_FORM_MESSAGE;
    if (PORTFOLIO_PAGE.test(text)) return ATTACHMENTS_ONLY_MESSAGE;
  }
  return attached > 0 && text.trim().length < 100 && pages.every((p) => !p.imageCount) ? ATTACHMENTS_ONLY_MESSAGE : null;
}

/** Said on a document that was read and also carries others inside it. */
export const attachedNote = (attached: number): string | null => attached > 0
  ? `This PDF has ${attached === 1 ? "another document" : `${attached} other documents`} attached inside it, which DearPolicy did not read. Open the PDF, save ${attached === 1 ? "that document" : "each one"} and upload it on its own.` : null;
