import { printedDay, singaporeDay } from "./dates";

/** One condition sentence that says a waiting period applies to the benefit ("This benefit is subject to the waiting period as
 * stated in Clause 8"). A sentence that denies, waives or empties it ("No waiting period applies", "Waiting period: nil", "waived
 * for accidents", "Not subject to any waiting period") says nothing: when unsure, nothing is shown (Critic #633). */
const NEGATION = /\b(?:no|nil|none|not|without|waive[sd]?|waiver|exempt(?:ed)?|n\/a|nor|never)\b|\bdoes(?:n['’]t|\s+not)\b|\bzero\b|\b0(?:[\s-]*days?)?\b(?![\d.])/i;
const APPLIES = /\b(?:subject\s+to|applies|apply|after|during|within|before|until|served|elapsed?|completion\s+of)\b/i;
export function sayingWaitingApplies(text: string): boolean {
  return text.split(/(?<=[.;])\s+/).some((sentence) => /\bwaiting\s+period/i.test(sentence) && !NEGATION.test(sentence) && APPLIES.test(sentence));
}

/** A waiting period's own length, printed beside it ("A waiting period of 90 days applies", "a 30-day waiting period",
 * "Waiting period: 120 days"). A number elsewhere in the sentence ("claims within 30 days of discharge") is not its length. */
const N = String.raw`\d+\s*(?:-\s*)?(?:days?|weeks?|months?|years?)`;
const PRINTED_LENGTH = new RegExp(String.raw`\bwaiting\s+period\s*(?:of|is|:|-|–|=)?\s*${N}\b|\b${N}\s+(?:of\s+)?waiting\s+period`, "i");
/** A waiting period runs this long at most: a cover that started earlier is past every one (same bound as lib/benefit-table/chat.ts). */
const LONGEST_WAIT_DAYS = 365;

/**
 * The one line a cover card adds when a benefit says it is "subject to the waiting period" and the cover began within the
 * last year. It gives no length, no end date and no verdict: the card cannot know them, so it says a waiting period applies,
 * that the benefit may not be payable yet, and where to ask. A cover with no printed start date, or one that began more than
 * a year ago, gets nothing. Never an amount or a "covered" statement.
 */
export function waitingNote(cover: { startDate: string | null }, rows: { conditions?: string[]; benefit?: string }[], now: Date = new Date()): string | null {
  const since = printedDay(cover.startDate);
  if (since == null) return null;
  const age = singaporeDay(now) - since;
  if (age < 0 || age >= LONGEST_WAIT_DAYS) return null;
  const conditions = rows.flatMap((r) => r.conditions ?? []);
  const waiting = conditions.flatMap((c) => c.split(/(?<=[.;])\s+/)).filter(sayingWaitingApplies);
  if (!waiting.length) return null;
  // Every waiting period printed with its length is already on its card: this line would only repeat it (value audit, 16 Dec).
  if (waiting.every((sentence) => PRINTED_LENGTH.test(sentence))) return null;
  return "This cover began less than a year ago, so a waiting period may still apply.";
}
