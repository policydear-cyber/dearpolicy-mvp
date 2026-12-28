import {
  ADOBE_FORM_MESSAGE, ATTACHMENTS_ONLY_MESSAGE, DOCUMENT_READ_IN_PART_FINAL_MESSAGE, DOCUMENT_READ_IN_PART_MESSAGE, DOCUMENT_READING_FAILED_MESSAGE, DOCUMENT_READING_SERVICE_MESSAGE, INCOMPLETE_PDF_MESSAGE, READING_LIMIT_REACHED_MESSAGE, SCAN_TOO_LONG_MESSAGE, PDF_PASSWORD_INCORRECT_MESSAGE,
  PDF_PASSWORD_REQUIRED_MESSAGE, UNOPENABLE_DOCUMENT_MESSAGE, UNREADABLE_DOCUMENT_MESSAGE, UNREADABLE_PHOTO_MESSAGE,
} from "@/lib/documents/processing-errors";

/** What the Documents page tells a household about a document that could not be read: why, in their words, and
 * the one next step that can actually work for that kind of failure.
 *
 * An allow-list: each stored reason DearPolicy writes (lib/documents/processing-errors.ts) has its own entry. A
 * reading that cannot succeed a second time from the same file (a damaged or cut-off file, an unreadable photo) never
 * offers "Try reading it again"; a document with no text found is read again first (never give up on a policy), with
 * another copy offered beside it; a failure of the reading service never says "it will try
 * again automatically" once nothing is scheduled. Any other value -- including the API's fixed "Analysis stopped"
 * stand-in for a raw error -- gets the plain generic sentence, never its own text.
 *
 * Pure and dependency-free apart from the fixed strings, so the client page can import it. */
export type FailedDocumentNextStep = "unlock" | "read_again" | "upload_another";
export type FailedDocumentAdvice = {
  kind: "password_missing" | "password_wrong" | "no_text" | "unopenable" | "incomplete" | "too_long" | "attachments" | "adobe_form" | "photo" | "service" | "limit" | "reading_failed" | "unknown";
  /** One or two sentences: why it could not be read. */
  reason: string;
  /** What to do, said under the reason. */
  hint: string;
  nextStep: FailedDocumentNextStep;
  /** The button's label for read_again / upload_another. */
  action: string;
  /** A second button, beside a read_again one, that opens the upload box for another copy (no readable text found:
   * reading is never given up on, and a clearer copy is offered too). */
  uploadAction?: string;
};

const READ_AGAIN = "Try reading it again";
const READ_AGAIN_HINT = "Try reading it again. If it still can’t be read, delete it and upload a clearer copy or the original file.";
const UPLOAD_HINT = "If you have a clearer copy or the original file, upload that, then delete this one.";
/** When the monthly reading limit resets, from lib/ai/ledger.ts (the cap counts use since the start of the month). */
export const READING_LIMIT_RESETS = "at the start of next month";
const READING_LIMIT_HINT = "The limit resets " + READING_LIMIT_RESETS + "; press Try reading it again after that. There is no need to upload it again.";
const SAME_FILE = "Reading the same file again won’t change this.";

export const READING_SERVICE_STOPPED_REASON =
  "DearPolicy couldn’t finish reading this document because of a connection problem on our side. Nothing is wrong with the file.";

const KNOWN = new Map<string, Omit<FailedDocumentAdvice, "reason"> & { reason?: string }>(Object.entries({
  [PDF_PASSWORD_REQUIRED_MESSAGE]: { kind: "password_missing", nextStep: "unlock", hint: "", action: "" },
  [PDF_PASSWORD_INCORRECT_MESSAGE]: { kind: "password_wrong", nextStep: "unlock", hint: "", action: "" },
  // Never give up on reading a policy (owner's rule): read it again, and if it still has no text, another copy helps.
  [UNREADABLE_DOCUMENT_MESSAGE]: { kind: "no_text", nextStep: "read_again", action: READ_AGAIN, uploadAction: "Upload a clearer copy",
    hint: "Try reading it again. If it still can’t be read, upload the original PDF or a clearer scan, then delete this one." },
  [UNOPENABLE_DOCUMENT_MESSAGE]: { kind: "unopenable", nextStep: "upload_another", action: "Upload another copy",
    hint: SAME_FILE + " Upload the original file (or ask the insurer for a fresh copy), then delete this one." },
  // These two stored reasons end in the owner's step; the card says the reason, then the step as the hint, so a member
  // (who sees only the reason) is never told to download or photograph again (Test engineer, PR 849).
  [INCOMPLETE_PDF_MESSAGE]: { kind: "incomplete", nextStep: "upload_another", action: "Upload the new copy",
    reason: "This PDF is incomplete — the file stops part-way, as happens when a download or copy is cut off, so none of its contents could be opened.",
    hint: "Download it again from the insurer’s email or website (or ask the insurer for a fresh copy), upload the new download, then delete this one." },
  // A scan with more pages than one image file is read for: the same file can never be read, a PDF or shorter files can.
  [SCAN_TOO_LONG_MESSAGE]: { kind: "too_long", nextStep: "upload_another", action: "Upload the new file",
    reason: "This scan has more pages than DearPolicy reads from one image file, so none of it has been read.",
    hint: "Save it as a PDF, or split it into shorter files, upload that, then delete this one." },
  // Its own page is only a notice: the documents inside it, or a printed copy, can be read.
  [ATTACHMENTS_ONLY_MESSAGE]: { kind: "attachments", nextStep: "upload_another", action: "Upload the documents inside",
    reason: "This PDF only holds other documents attached inside it, which DearPolicy can’t open, so none of its contents are available.",
    hint: "Open it in Adobe Acrobat Reader, save each document inside it, upload those, then delete this one." },
  [ADOBE_FORM_MESSAGE]: { kind: "adobe_form", nextStep: "upload_another", action: "Upload the printed copy",
    reason: "This PDF is a form that only Adobe Acrobat Reader can show, so none of its contents are available.",
    hint: "Open it in Adobe Acrobat Reader, print it to PDF, upload the printed copy, then delete this one." },
  [UNREADABLE_PHOTO_MESSAGE]: { kind: "photo", nextStep: "upload_another", action: "Upload a new photo",
    reason: "DearPolicy couldn’t read this photo — it is too blurred, dark or faint to make out the words, so nothing in it is available.",
    hint: "Take it again: lay the page flat in good light with no shadow across it, hold the phone steady and straight above the page, and keep the whole page in the frame. A PDF from the insurer is even better. Upload the new photo, then delete this one." },
  // Stored only once the job's attempts AND its one later re-read have failed: nothing else is scheduled, so the
  // stored "it will try again automatically" would never come true here.
  [DOCUMENT_READING_SERVICE_MESSAGE]: { kind: "service", nextStep: "read_again", action: READ_AGAIN, reason: READING_SERVICE_STOPPED_REASON,
    hint: "Try reading it again in a little while." },
  // The household's monthly limit stopped reading. Reading again works only once the limit resets (it counts the
  // calendar month's use, lib/ai/ledger.ts), so the step says when; nothing is wrong with the file, so never another copy.
  [READING_LIMIT_REACHED_MESSAGE]: { kind: "limit", nextStep: "read_again", action: READ_AGAIN, hint: READING_LIMIT_HINT },
  [DOCUMENT_READING_FAILED_MESSAGE]: { kind: "reading_failed", nextStep: "read_again", action: READ_AGAIN, hint: READ_AGAIN_HINT },
}));

/** `hasPages`: the document was read before (it has a page count), so an unknown failure is more likely the file's
 * than the service's -- the page's long-standing choice for a reason it does not know. */
export function failedDocumentAdvice(error: string | null | undefined, { hasPages }: { hasPages: boolean }): FailedDocumentAdvice {
  const known = typeof error === "string" ? KNOWN.get(error) : undefined;
  if (known) return { ...known, reason: known.reason ?? (error as string) };
  return hasPages
    ? { kind: "unknown", reason: DOCUMENT_READING_FAILED_MESSAGE, hint: UPLOAD_HINT, nextStep: "upload_another", action: "Upload a clearer copy" }
    : { kind: "unknown", reason: DOCUMENT_READING_FAILED_MESSAGE, hint: READ_AGAIN_HINT, nextStep: "read_again", action: READ_AGAIN };
}

/** The same advice, as chat says it: why (a clause about "it", to follow "couldn’t be read because") and the one next
 * step, naming the Documents page. Built from failedDocumentAdvice, so chat and the Documents page always agree on the
 * kind, and on the button a step names (its own `action` label). Fixed strings only: no stored text, file name, amount
 * or date is ever put in them. An unknown reason gets the generic wording, as on the page. */
export type FailedDocumentChatAdvice = { kind: FailedDocumentAdvice["kind"]; why: string; step: string };

const PHOTO_RETAKE = "lay the page flat in good light with no shadow across it, hold the phone steady and straight above the page, and keep the whole page in the frame";
const CHAT_WHY: Record<FailedDocumentAdvice["kind"], string> = {
  password_missing: "it is password-protected and was uploaded without its password",
  password_wrong: "it is password-protected and the password entered for it didn’t work",
  no_text: "DearPolicy found no readable text in it",
  unopenable: "the file couldn’t be opened — it may be damaged",
  incomplete: "the file is incomplete — it stops part-way, as happens when a download or copy is cut off",
  too_long: "it is a scan with more pages than DearPolicy reads from one image file",
  attachments: "it only holds other documents attached inside it, which DearPolicy can’t open",
  adobe_form: "it is a form that only Adobe Acrobat Reader can show",
  photo: "it is a photo too blurred, dark or faint to read",
  service: "DearPolicy couldn’t finish reading it because of a connection problem on our side — nothing is wrong with the file",
  limit: "reading was paused when the monthly reading limit was reached — nothing is wrong with the file",
  reading_failed: "DearPolicy couldn’t finish reading it",
  unknown: "DearPolicy couldn’t finish reading it",
};
/** The step for a document the Documents page offers another copy for, by kind. */
const CHAT_UPLOAD_STEP: Partial<Record<FailedDocumentAdvice["kind"], string>> = {
  too_long: SAME_FILE + " Save it as a PDF, or split it into shorter files, upload that on the Documents page, then delete the old one.",
  attachments: "Open it in Adobe Acrobat Reader, save each document inside it, upload those on the Documents page, then delete the old one.",
  adobe_form: "Open it in Adobe Acrobat Reader, print it to PDF, upload the printed copy on the Documents page, then delete the old one.",
  unopenable: SAME_FILE + " Upload the original file on the Documents page (or ask the insurer for a fresh copy), then delete the old one.",
  incomplete: "Download it again from the insurer’s email or website (or ask the insurer for a fresh copy), upload the new copy on the Documents page, then delete the old one.",
  photo: "Take it again — " + PHOTO_RETAKE + " — then upload the new photo on the Documents page and delete the old one. A PDF from the insurer is even better.",
  unknown: "If you have a clearer copy or the original file, upload it on the Documents page, then delete the old one.",
};

export function failedDocumentChatAdvice(error: string | null | undefined, { hasPages }: { hasPages: boolean }): FailedDocumentChatAdvice {
  const advice = failedDocumentAdvice(error, { hasPages });
  const why = CHAT_WHY[advice.kind];
  const press = "Press “" + advice.action + "” on the Documents page";
  const step = advice.kind === "password_missing"
    ? "Enter its password on the Documents page and DearPolicy will read it — the insurer’s covering email or letter usually says what it is — or ask the insurer for an unlocked copy."
    : advice.kind === "password_wrong"
      ? "Check the password (passwords are case-sensitive) and enter it again on the Documents page, or ask the insurer for an unlocked copy."
      : advice.nextStep === "read_again"
        ? advice.kind === "service" ? press + " in a little while."
          : advice.kind === "limit" ? press + " after the limit resets " + READING_LIMIT_RESETS + ". There is no need to upload it again."
          : advice.kind === "no_text" ? press + ". If it still can’t be read, upload the original PDF from the insurer, or a clearer scan, on the Documents page, then delete the old one."
          : press + ". If it still can’t be read, delete it and upload a clearer copy or the original file."
        : CHAT_UPLOAD_STEP[advice.kind] ?? CHAT_UPLOAD_STEP.unknown!;
  return { kind: advice.kind, why, step };
}

/** What the Documents page tells a household about a document read in part (lib/documents/layout-check.ts
 * uncheckedPagesNote): which pages, what that means, and the next step that can work. The status said only "Read in
 * part", with no next step (live review on 4103e10, finding 5). Allow-list: only the note DearPolicy writes is shown,
 * page numbers and all; any other text gets the plain sentence. */
/** `again` is the same next step without its opening sentence ("Everything else in it is used, and you can still ask about it."), for the second and later cards of a page that says it more than once. */
export type ReadInPartAdvice = { what: string; next: string; again: string };
const NUMBERS = String.raw`\d{1,4}(?:(?:, | and )\d{1,4})*`;
const WHOLE = new RegExp(String.raw`^Pages? ${NUMBERS} could not be checked: a second reading from the page image did not agree with (?:its|their) text, so no amount on (?:it|them) is used\.$`);
/** The note a document read before page checks existed carries (lib/rag/ingest.ts): how many cover amounts, no pages. */
const COUNT = new RegExp(String.raw`^\d{1,4} cover amounts? could not be checked word for word against the document's pages, so (?:it is|they are) not shown as confirmed\.$`);
/** Cover amounts printed in an inflation-linked unit (lib/documents/index-unit.ts indexUnitSentence): nothing to fix. */
const UNIT_NOTE = /^\d{1,4} cover amounts? (?:is|are) printed in (?:UDIs|UF|UVR|UVA)(?: and (?:UDIs|UF|UVR|UVA))*, an inflation-linked unit rather than a currency, so (?:it is|they are) not shown as (?:an amount|amounts)\.$/;
const PART = new RegExp(String.raw`^Some amounts on pages? ${NUMBERS} could not be checked against the page image, so they are shown as not checked and not used; the rest of (?:that page|those pages) agreed and is used\.$`);
/** The notes above are written in the reader's words ("the page image"); a household is shown them in its own: which
 * amounts are confirmed against the page itself and which are left out. Same facts, same pages, no other change. */
const WHOLE_PLAIN = new RegExp(String.raw`^(Pages? ${NUMBERS}) could not be checked: a second reading from the page image did not agree with (?:its|their) text, so no amount on (it|them) is used\.$`);
const PART_PLAIN = new RegExp(String.raw`^Some amounts on (pages? ${NUMBERS}) could not be checked against the page image, so they are shown as not checked and not used; the rest of (that page|those pages) agreed and is used\.$`);
const inYourWords = (sentence: string) => sentence
  .replace(WHOLE_PLAIN, (_m, pages: string) => `${pages} ${pages.startsWith("Page ") ? "needs" : "need"} a check before any figures there can be confirmed.`)
  .replace(PART_PLAIN, (_m, pages: string) => `${pages.replace(/^p/, "P")} ${pages.startsWith("page ") ? "has" : "have"} figures that still need a check against the policy page.`)
  .replace(/^(\d{1,4}) cover amounts? could not be checked word for word against the document's pages, so (?:it is|they are) not shown as confirmed\.$/, (_m, n: string) => `${n} cover ${n === "1" ? "amount needs" : "amounts need"} a check against the policy pages.`);
const READ_IN_PART_USED = "You can still ask about other details that can be confirmed. ";
const READ_IN_PART_AGAIN = "Use Read again to try the check once more. If the figures still need checking, try the insurer’s original PDF if available, or check them with your insurer. Keep this document until a replacement is confirmed.";
export function readInPartAdvice(message: string | null | undefined): ReadInPartAdvice | null {
  const text = (message ?? "").trim();
  if (!/^Read in part\b/.test(text)) return null;
  // The note leads the stored message; other notes may follow it (an unreadable page, sideways pages), and are shown
  // elsewhere. Only the leading sentences that are this note, word for word, are shown (TE pr217 B1-B5).
  const sentences = text.replace(/^Read in part\.\s*/, "").split(/(?<=\.)\s+(?=[\p{Lu}\d])/u).filter(Boolean);
  const known: string[] = [];
  for (const sentence of sentences) { if (!WHOLE.test(sentence) && !PART.test(sentence) && !COUNT.test(sentence) && !UNIT_NOTE.test(sentence)) break; if (!known.includes(sentence)) known.push(sentence); }
  // Only amounts printed in an inflation-linked unit: the page is read; reading again or another copy cannot change the
  // unit, so there is no next step to offer (r77 #4).
  if (known.length && known.every((sentence) => UNIT_NOTE.test(sentence))) return { what: known.join(" "), next: "", again: "" };
  return {
    what: (known.length ? known.map(inYourWords).join(" ") : "Some details still need checking against the policy.") + " Until confirmed, those details are not used in answers. This does not mean you have no cover.",
    next: READ_IN_PART_USED + READ_IN_PART_AGAIN,
    again: READ_IN_PART_AGAIN,
  };
}

/** A ready document whose cover reading did not finish (the reading service failed; lib/rag/ingest.ts readInPart): the
 * stored reason, in the household's words, and whether the saved marker records that a retry was scheduled (not its current job status). The card showed "some details could
 * not be matched to the page they came from" instead, which is another state's reason (new-household audit, 3 Nov,
 * defect 2). Allow-list: only the two messages DearPolicy writes for this state; anything else is null. */
export function coverReadingPending(message: string | null | undefined): { what: string; next: string; automaticWasScheduled: boolean } | null {
  const text = (message ?? "").trim();
  const what = "We have the document’s text and tables. Who it covers and the cover amounts still need to be confirmed before those details are used in answers.";
  // The note leads the stored message; a later note may follow it after a space (an earlier copy kept for reference,
  // lib/rag/ingest.ts concat_ws), and the state is the same (TE #313).
  const is = (note: string) => text === note || text.startsWith(note + " ");
  if (is(DOCUMENT_READ_IN_PART_MESSAGE)) return { what, next: "An automatic check was scheduled. If these details still need checking, refer to the policy or ask your insurer.", automaticWasScheduled: true };
  if (is(DOCUMENT_READ_IN_PART_FINAL_MESSAGE)) return { what, next: "Use Read again to try once more.", automaticWasScheduled: false };
  return null;
}

/** Pages of a ready document that could not be read at all (lib/documents/processing-errors.ts unreadablePagesNote).
 * The note is stored after whatever leads the message ("Ready.", "Read in part.", a cover-reading note), so it is
 * found by its own exact shape wherever it sits, and only that sentence is ever shown: never other stored text. The
 * card showed nothing, so a household could not tell that a page of its schedule was missing. Allow-list: any other
 * wording gives null. */
const UNREADABLE_PAGES = /(?:^|\s)((?:Page \d+|Pages \d+(?:, \d+)* and \d+) could not be read, so anything printed only there is not available\.)(?=\s|$)/;
export function unreadablePagesAdvice(message: string | null | undefined): { title: string; what: string; next: string } | null {
  const found = (message ?? "").match(UNREADABLE_PAGES);
  if (!found) return null;
  return {
    // One page or several, in the heading too (TE #332 nit).
    title: /^Page \d/.test(found[1]) ? "Page to check" : "Pages to check",
    what: found[1].replace(/ could not be read, so anything printed only there is not available\.$/, /^Page \d/.test(found[1]) ? " needs another reading before its content can support answers." : " need another reading before their content can support answers."),
    // True whatever left the page unread (an illegible scan, scan reading off, the reading service failing on its
    // last try), and whatever else the card says: so it never blames the file, and never says the rest is used
    // while cover reading is still pending (Critic #326 M1, L1).
    next: /^Page \d/.test(found[1])
      ? "Use Read again to try that page once more. If it still can't be read, a clearer copy of it, such as the insurer's original PDF, usually helps."
      : "Use Read again to try those pages once more. If they still can't be read, a clearer copy of them, such as the insurer's original PDF, usually helps.",
  };
}

/** A read PDF that carries other documents inside it (lib/documents/pdf-shell.ts attachedNote), found by its own exact
 * shape wherever it sits: an insurer's email saved as a PDF with the schedule attached said only "Ready" (Test engineer
 * on #1486). Allow-list: any other wording gives null. */
const ATTACHED = /(?:^|\s)(This PDF has (?:another document|\d+ other documents) attached inside it, which DearPolicy did not read\.) (Open the PDF, save (?:that document|each one) and upload it on its own\.)(?=\s|$)/;
export function attachedDocumentsAdvice(message: string | null | undefined): { what: string; next: string } | null {
  const found = (message ?? "").match(ATTACHED);
  return found ? { what: found[1], next: found[2] } : null;
}

/** A document whose list of people or cover was too long to read in one go, so it was read on a shorter part of it
 * (lib/ai/extract-policy.ts smallerSample). Nobody was told that people after that part were left out (Test engineer). */
export const LONG_LIST_NOTE = "This document lists more than DearPolicy could read in one go, so some of the people or cover in it may be missing.";
/** Found by its exact words wherever it sits. The next step is one that works: fewer pages are read whole. */
export function longListAdvice(message: string | null | undefined): { what: string; next: string } | null {
  return (message ?? "").includes(LONG_LIST_NOTE)
    ? { what: LONG_LIST_NOTE, next: "If something is missing, save the pages that show it as a separate PDF and upload that." } : null;
}

/** One person's schedule or certificate with no policy number on it (lib/documents/fact-check.ts onlyNumberMissing), most often
 * a photo with part of the page cut off: its cover is not counted, and the card says why and what helps. */
export const NO_NUMBER_NOTE = "No policy number was found on this document, so the cover in it isn't counted yet.";
/** Found by its exact words wherever it sits. */
export function noNumberAdvice(message: string | null | undefined): { what: string; next: string } | null {
  return (message ?? "").includes(NO_NUMBER_NOTE)
    ? { what: NO_NUMBER_NOTE, next: "If part of the page is cut off, upload it again with the whole page showing, then delete this one. If not, upload the policy schedule, which prints the number." } : null;
}

/** Scanned pages of a ready document that no reader looked at (lib/documents/processing-errors.ts notReadPagesNote).
 * Found by its own exact shape wherever it sits, like the note above. Nothing is known to be wrong with those pages, so
 * the next step never asks for a clearer copy. Allow-list: any other wording gives null. */
const NOT_READ_PAGES = /(?:^|\s)((?:Page \d+ is a scanned page that has|Pages \d+(?:, \d+)* and \d+ are scanned pages that have) not been read yet, so anything printed only there is not available\.)(?=\s|$)/;
export function notReadPagesAdvice(message: string | null | undefined): { title: string; what: string; next: string } | null {
  const found = (message ?? "").match(NOT_READ_PAGES);
  if (!found) return null;
  const one = /^Page \d/.test(found[1]);
  return { title: one ? "Scan to check" : "Scans to check",
    what: found[1].replace(/ (?:is a scanned page that has|are scanned pages that have) not been read yet, so anything printed only there is not available\.$/, one ? " is a scan that needs its first reading before it can support answers." : " are scans that need their first reading before they can support answers."),
    next: `Use Read again later to read ${one ? "it" : "them"}.` };
}
