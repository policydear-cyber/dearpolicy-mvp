import { coverReadingPending, notReadPagesAdvice, readInPartAdvice, unreadablePagesAdvice } from "@/lib/documents/failure-advice";
import { BENEFITS_NOTE_KEY, reviewNotes } from "@/lib/documents/review-note";

/** A ready document card's state, as the Documents page has it. */
export type RereadCard = {
  processing_status: string;
  processing_message: string | null;
  processing_error?: string | null;
  needs_review?: boolean | null;
  review_reason?: string | null;
  /** Its benefit reading, when one is known: failed / backed_off with its reason, or any other state while it runs. */
  benefits?: { state: string; reason?: string | null } | null;
  /** The card's status already reads "Benefits not read yet" (its own benefits note is then left out). */
  benefitsNotReadShown: boolean;
};

/** True when the card's own words ask for a re-read and no Read again button sits inside the card: a review note's
 * "Reading it again can…", a benefits reason naming Read again, or the read-in-part next step. The row then shows
 * Read again without opening Details, so a card never names an action it hides (new-household score round 17, after
 * #876 moved Read again under Details). A fully read card keeps it under Details. Cards with a page not read, or a
 * cover reading that says "Use Read again", carry their own button in the card and are left out here. */
export function asksReread(card: RereadCard): boolean {
  // A processing error has its own "Try reading it again" in the card (Critic LOW on #899): never a second one here.
  if (card.processing_status !== "ready" || card.processing_error) return false;
  const message = card.processing_message;
  const pending = coverReadingPending(message);
  if (unreadablePagesAdvice(message) || notReadPagesAdvice(message) || (pending && /Read again/.test(pending.next))) return false;
  // Amounts printed in an inflation-linked unit have no next step: reading again cannot change the unit (r77 #4).
  if (readInPartAdvice(message)?.next) return true;
  const b = card.benefits;
  const benefitsEnded = !!b && (b.state === "failed" || b.state === "backed_off");
  if (benefitsEnded && !!b.reason && /Read again/.test(b.reason)) return true;
  const benefitsRunning = !!b && !benefitsEnded;
  if (pending || !card.needs_review) return false;
  return reviewNotes(card.review_reason).some((note) => !!note.step && (note.key !== BENEFITS_NOTE_KEY || (!card.benefitsNotReadShown && !benefitsRunning)));
}
