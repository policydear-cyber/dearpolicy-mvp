/** What a household is told when an upload, or the reading after it, did not fully work: one place for the words, so
 * the upload routes, the browser upload and the Documents page always say the same thing.
 *
 * Owner's rules: never give up on reading a policy, and name any page that was not read. A failure on our side (a
 * dropped connection, a server error, the reading service not answering) is said to be ours, never the file's. Only a
 * file that really is invalid (a type DearPolicy can't read, a password it wasn't given, too big, empty) is said to be
 * the file's, and that is said by the checks that know it (lib/documents/formats.ts, processing-errors.ts).
 *
 * Pure and dependency-free apart from the fixed advice readers, so the client page and offline tests import it. */
import { isoDateWords } from "@/lib/format/detail-date";
import { coverReadingPending, notReadPagesAdvice, readInPartAdvice, unreadablePagesAdvice } from "@/lib/documents/failure-advice";
import { DOCUMENT_READING_SERVICE_MESSAGE, PDF_PASSWORD_INCORRECT_MESSAGE, PDF_PASSWORD_REQUIRED_MESSAGE, READING_LIMIT_REACHED_MESSAGE } from "@/lib/documents/processing-errors";

/** A failed document that only waits for its PDF password (none given, or a wrong one): nothing is wrong with the file,
 * so it is never called "could not be read" (new-household score, 15 Dec). The reason is in processing_error: the worker
 * stores processing_message "Analysis stopped" for every failure (lib/rag/ingest.ts; Test engineer, PR 822). */
export function waitsForPassword(doc: { processing_status: string; processing_error?: string | null }): boolean {
  return doc.processing_status === "failed" && (doc.processing_error === PDF_PASSWORD_REQUIRED_MESSAGE || doc.processing_error === PDF_PASSWORD_INCORRECT_MESSAGE);
}

/** A failed document with nothing wrong with the file itself: it waits for its PDF password, or the reading stopped on
 * DearPolicy's side (the reading service failed, or the month's reading limit was reached) and Read again can still read
 * it. Pages say such an upload "hasn't been read yet"; only the others "couldn't be read" (Critic on PR 1378). */
export function mayStillBeRead(doc: { processing_status: string; processing_error?: string | null }): boolean {
  return waitsForPassword(doc) || (doc.processing_status === "failed" && (doc.processing_error === DOCUMENT_READING_SERVICE_MESSAGE || doc.processing_error === READING_LIMIT_REACHED_MESSAGE));
}

/** Which step of an upload went wrong (components/upload-document.ts). */
export type UploadStep = "start" | "send" | "finalize";

export const UPLOAD_COPY = {
  /** The browser lost its connection to DearPolicy before the file was taken. */
  connectionLost: "We lost the connection while uploading, so your file wasn't saved. Nothing is wrong with your file. Upload it again in a moment.",
  /** The connection dropped after the file was sent, while DearPolicy was taking it in: it may have arrived. */
  connectionLostAtFinish: "We lost the connection just as your upload was finishing. Refresh the page to see if it arrived. If it isn't listed, upload it again.",
  /** Sending the file took too long and the browser stopped it. */
  timedOut: "The upload took too long and stopped, so your file wasn't saved. Nothing is wrong with your file. Upload it again in a moment.",
  /** Storage refused or failed the file's bytes for a reason that isn't the file's size. */
  storageFailed: "We couldn't save your file just now because of a problem on our side. Nothing is wrong with your file. Upload it again in a moment.",
  /** A server error (or a gateway page instead of an answer) before the file was sent. */
  startFailed: "We couldn't start your upload because of a problem on our side. Nothing is wrong with your file. Upload it again in a moment.",
  /** A server error while taking the file in: it may or may not be listed. */
  finishFailed: "We couldn't finish your upload because of a problem on our side. Nothing is wrong with your file. Refresh the page, and if it isn't listed, upload it again.",
  /** A part of a local-driver upload was refused as malformed: our own sending went wrong, not the file. */
  interrupted: "The upload was interrupted on our side, so your file wasn't saved. Nothing is wrong with your file. Upload it again in a moment.",
  /** The file's name is longer than DearPolicy keeps. */
  nameTooLong: "This file's name is too long to upload. Rename it to something shorter, then upload it again.",
  /** The person chosen at upload is no longer an active family member. */
  memberGone: "The family member you chose is no longer in your household. Choose who it's for again, then upload it.",
} as const;

/** The message for one failed step. `status` 0 means no answer came back at all (offline, a dropped connection, a
 * blocked request); `serverMessage` is the server's own `error`, used only for a refusal it explains (4xx). A 5xx, or
 * an answer with no usable message, is our side's failure and gets the fixed copy, never a raw text or code. */
export function uploadFailureMessage(step: UploadStep, outcome: { status: number; serverMessage?: string | null; timedOut?: boolean }): string {
  if (outcome.timedOut) return UPLOAD_COPY.timedOut;
  if (!outcome.status) return step === "finalize" ? UPLOAD_COPY.connectionLostAtFinish : UPLOAD_COPY.connectionLost;
  const said = typeof outcome.serverMessage === "string" ? outcome.serverMessage.trim() : "";
  if (outcome.status >= 400 && outcome.status < 500 && said) return said;
  if (step === "send") return UPLOAD_COPY.storageFailed;
  return step === "finalize" ? UPLOAD_COPY.finishFailed : UPLOAD_COPY.startFailed;
}

/** Page numbers a ready document's stored message names as not read: pages tried and not readable, and scanned pages
 * no reader has looked at yet. Only the notes DearPolicy writes are matched (failure-advice.ts), so no other stored
 * text is ever taken for a page list. */
export function unreadPageNumbers(message: string | null | undefined): number[] {
  const notes = [unreadablePagesAdvice(message)?.what, notReadPagesAdvice(message)?.what].filter(Boolean) as string[];
  const pages = notes.flatMap((note) => (note.match(/^(?:Page \d+|Pages \d+(?:, \d+)* and \d+)/)?.[0].match(/\d+/g) ?? []).map(Number));
  return [...new Set(pages)].sort((a, b) => a - b);
}

/** "page 4", "pages 4 and 7", "pages 2, 5 and 7". */
export function pageList(pages: number[]): string {
  if (pages.length === 1) return "page " + pages[0];
  return "pages " + pages.slice(0, -1).join(", ") + " and " + pages[pages.length - 1];
}

/** Presentation only. Extra notes and errors still need attention even when the first sentence describes units. */
export function unitOnly(d: { processing_status: string; processing_message: string | null; processing_error?: string | null }): boolean {
  const message = (d.processing_message ?? "").trim();
  const part = readInPartAdvice(message);
  return d.processing_status === "ready" && !d.processing_error && !!part && !part.next && !part.again &&
    message === `Read in part. ${part.what}`;
}

/** How a document's status label reads. A document with any page not read, or whose cover reading has not finished, is
 * never labelled plain "Ready": the label says what is missing. */
export type DocumentReadLabel = { label: string; fullyRead: boolean; tone: "ready" | "partial" | "failed" | "reading" };
export function documentReadLabel(doc: { processing_status: string; processing_message: string | null; processing_error?: string | null }): DocumentReadLabel {
  if (waitsForPassword(doc)) return { label: "Needs its password", fullyRead: false, tone: "failed" };
  if (doc.processing_status === "failed") return { label: "Could not be read", fullyRead: false, tone: "failed" };
  if (doc.processing_status !== "ready") return { label: "Reading", fullyRead: false, tone: "reading" };
  const message = doc.processing_message;
  if (unreadPageNumbers(message).length) return { label: "Pages to check", fullyRead: false, tone: "partial" };
  const pending = coverReadingPending(message);
  if (pending) return { label: pending.automaticWasScheduled ? "Cover to check" : "Details to check", fullyRead: false, tone: "partial" };
  const part = readInPartAdvice(message);
  if (part) return { label: unitOnly(doc) ? "Policy units" : "Details to check", fullyRead: false, tone: "partial" };
  return { label: "Ready", fullyRead: true, tone: "ready" };
}

/** The line the upload box shows once every document being read has finished. Names each partly read document's
 * unread pages (or says how many documents when there are several), so "ready" is never said of a document with a page
 * missing. `name` gives a document's household name. A problem is said straight away: an opening "Finished." read as
 * success (Test engineer walk-through, 14 Dec). */
export function readingFinishedSummary<T extends { processing_status: string; processing_message: string | null; processing_error?: string | null; needs_review?: boolean; review_reason?: string | null }>(docs: T[], name: (doc: T) => string, setAside = 0, coming: readonly { name: string; from: string | null }[] = []): { text: string; problem: boolean } {
  const locked = docs.filter(waitsForPassword).length;
  const failed = docs.filter((d) => d.processing_status === "failed").length - locked;
  const notFullyRead = docs.filter((d) => d.processing_status === "ready" && !documentReadLabel(d).fullyRead);
  // The unit note and the review may refer to different items, even with equal counts.
  const reviewedUnits = notFullyRead.filter((d) => unitOnly(d) && (d.needs_review || d.review_reason));
  const units = notFullyRead.filter((d) => unitOnly(d) && !d.needs_review && !d.review_reason);
  const partly = notFullyRead.filter((d) => !unitOnly(d));
  const unitsText = units.length === 1
    ? `${name(units[0])} was read. Some values are expressed in policy units rather than currency.`
    : units.length > 1 ? `${units.length} documents were read. Some values are expressed in policy units rather than currency.` : "";
  const parts: string[] = [];
  if (failed) parts.push(`${failed === 1 ? "One document" : `${failed} documents`} could not be read.`);
  if (locked) parts.push(`${locked === 1 ? "One PDF needs its password" : `${locked} PDFs need their passwords`} before DearPolicy can read ${locked === 1 ? "it" : "them"}.`);
  if (reviewedUnits.length) parts.push(reviewedUnits.length === 1
    ? `${name(reviewedUnits[0])} uses policy units. Some details still need confirmation.`
    : `${reviewedUnits.length} documents use policy units and have details that still need confirmation.`);
  if (partly.length === 1) {
    const pages = unreadPageNumbers(partly[0].processing_message);
    const pending = coverReadingPending(partly[0].processing_message);
    parts.push(pages.length
      ? `${name(partly[0])}: ${pageList(pages)} ${pages.length === 1 ? "needs" : "need"} another reading before ${pages.length === 1 ? "it" : "they"} can support answers.`
      : pending?.automaticWasScheduled ? `An automatic cover check was scheduled for ${name(partly[0])}.`
      : `${name(partly[0])} has details to check before they can be confirmed.`);
  } else if (partly.length > 1) parts.push(`${partly.length} documents have details to check.`);
  // An upload set aside once read (the same policy as a document already on file: lib/rag/ingest.ts) is said, so the
  // household knows it worked and doesn't upload it again (TE2 round 93 #2).
  const aside = setAside > 0 ? `${setAside === 1 ? "One upload matched a document" : `${setAside} uploads matched documents`} already on file for the same policy, so answers use ${setAside === 1 ? "that one" : "those"}.` : "";
  // One set aside until its own start (lib/policies/coming-schedules.ts) is no copy: the day it takes over is said.
  const later = coming.map((c) => `${c.name} starts on ${isoDateWords(c.from) ?? "a later date"}. Until then, DearPolicy uses the schedule in force now.`).join(" ");
  if (later) { const rest = parts.length || unitsText || aside ? readingFinishedSummary(docs, name, setAside) : null; return rest ? { ...rest, text: `${later} ${rest.text}` } : { text: later, problem: false }; }
  if (!parts.length && unitsText) return { text: [aside, unitsText].filter(Boolean).join(" "), problem: false };
  if (!parts.length) return { text: aside ? `${aside} Home has been updated.` : "Your documents are ready. Home has been updated.", problem: false };
  return { text: `${[aside, ...parts, unitsText].filter(Boolean).join(" ")}${READING_FINISHED_TAIL}`, problem: true };
}
const READING_FINISHED_TAIL = " See below for what to do.";
/** The messages for an upload whose last step was not confirmed: it may be on file, so "Not uploaded." never goes in
 * front of them, nor "didn't upload" after them. */
export function mayHaveArrived(text: string): boolean {
  return text.startsWith(UPLOAD_COPY.connectionLostAtFinish) || text.startsWith(UPLOAD_COPY.finishFailed);
}
/** After a change on Documents whose answer never came, once the list has been read again. */
export const CHANGE_NOT_CONFIRMED = "We lost the connection before that was confirmed. This page now shows what is saved. If your change isn't there, try again.";
/** A tap on a list that was out of date: it was not sent, and the list has been read again. */
export const CHANGE_NOT_SENT = "This page was out of date, so that change wasn't sent. It now shows what is saved. Please try again.";
/** Whether an upload-box line is that end-of-reading summary, not a refused upload: it never gets "Not uploaded." */
export function isReadingFinishedLine(text: string): boolean {
  return text.endsWith(READING_FINISHED_TAIL);
}

/** The line shown while a document is read again, and how it is told apart from the notices that stay (delete, link). It
 * is cleared when the reading finishes, so "Reading … again…" never sits beside the result of that same reading. */
export const readingNotice = (label: string, how: "again" | "with the password you entered") => `Reading ${label} ${how}…`;
export const isReadingNotice = (notice: string) => /^Reading .+ (?:again|with the password you entered)…$/.test(notice);

/** What a document card says while it is still being read, by the stage the reading stored. A reading that is waiting
 * on our side (a retry after a dropped connection, the one later re-read, scanned pages still with the reader) says so
 * and that the file is fine, instead of "usually ready in under a minute". */
/** Minutes of watching one document being read before the page says it is still working on a long one. */
export const LONG_WAIT_MINUTES = 2;
export function readingWaitCopy(stage: string | null | undefined, waitedMinutes = 0): { title: string; note: string; eta: string } {
  if (stage === "retrying") return { title: "Still reading",
    note: "A connection on our side dropped, so DearPolicy is trying again on its own. Nothing is wrong with your file.", eta: "Taking a little longer than usual" };
  if (stage === "retry_scheduled") return { title: "Reading paused for now",
    note: "We couldn't finish reading it just now because of a connection problem on our side. DearPolicy tries again on its own within about 30 minutes. Nothing is wrong with your file, and you don't need to upload it again.", eta: "Trying again soon" };
  if (stage === "ocr") return { title: "Reading scanned pages…", note: "Scanned pages can take a few minutes. You can keep using DearPolicy while this finishes.", eta: "Can take a few minutes" };
  // No promise about time: a long document (a full policy booklet) takes many minutes, and a page that has watched it
  // for a while says it is still working, so a long wait never looks like a frozen app.
  if (waitedMinutes >= LONG_WAIT_MINUTES) return { title: "Still reading this document…",
    note: "A long document can take a good while, and nothing is wrong. You don't need to wait here or upload it again. You can keep using the app, and this page updates on its own.", eta: "Still reading, longer documents take longer" };
  return { title: "Reading this document…",
    note: "A short document is quick. A long one, such as a full policy booklet, can take many minutes. You can keep using the app, and this page updates on its own.", eta: "Reading now" };
}

/** Every "Read again" and "Try reading it again" button on the Documents page: a re-read is a full paid reading (a
 * weak or empty reading is never cached, so each one asks the readers again), so the first press only arms the button
 * and the second, on the same document, sends it. Returns what the press did. */
export function pressReadAgain(armedId: string | null, id: string, actions: { arm: (id: string | null) => void; send: () => void }): "armed" | "sent" {
  if (armedId !== id) { actions.arm(id); return "armed"; }
  actions.arm(null);
  actions.send();
  return "sent";
}
/** The label of an armed button, whatever it said before. */
export const CONFIRM_READ_AGAIN = "Confirm read again";
