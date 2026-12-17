/** The unit a row's printed figure is a limit for, printed straight after it: "Up to S$25,000 per disability",
 * "S$2,000 per accident", "S$500 each visit". It changes what the figure means (once per disability, not once in all), so it
 * is the row's qualifier and is never dropped (TE2 on PR 983: Coverage showed "Up to S$25,000" alone). Only a closed list of
 * units, and only right after the row's own figure; a day, a week, a month or a year is the figure's period, shown
 * elsewhere. Returns the printed words ("per disability"), or null. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const UNIT = String.raw`(?:per|each|any\s+one|for\s+each)\s+(?:disability|accident|injury|illness|sickness|disease|claim|event|occurrence|incident|admission|hospitali[sz]ation|confinement|visit|consultation|trip|journey|fracture|surgery|operation|lifetime|condition)s?\b`;
// Not when the unit runs on ("per event of terrorism", "per accident or illness"): the words after it are part of it.
const AFTER = new RegExp(String.raw`^\s*(?:\(\s*)?(${UNIT})(?!\s+(?:of|or|and)\b)`, "i");

export function printedPerUnit(text: string | null | undefined, amount: number | null | undefined): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  // One printing of the figure only: two (another column, another row on the same line) could each carry a different unit.
  if (hits.length !== 1) return null;
  const rest = text.slice(hits[0].index + hits[0].length);
  const m = AFTER.exec(rest);
  return m ? m[1].replace(/\s+/g, " ") : null;
}
