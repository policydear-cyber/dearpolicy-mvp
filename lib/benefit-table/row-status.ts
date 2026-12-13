/**
 * A status the schedule prints on a cover's own row.
 *
 * Fresh review, 13 Dec 2026 (live, read-only): a schedule listed a plan and its riders with a status column. Two riders
 * were printed "Manual Lapse", the plan "In Force". Nothing read that column, so the two riders showed as ordinary cover
 * (S$10,000 and S$1,000) with premiums, and the word "lapse" appeared nowhere in the app.
 *
 * Only a status the document prints for THIS cover counts: one whole cell of the cover's own row (cells are split by tabs
 * or by runs of two or more spaces) that says the cover is not in force. A word inside a sentence, a benefit's name or a
 * policy feature ("No Lapse Privilege", "Trip Cancellation", "Surrender value", "Premium waived on termination") is never
 * a status. A printed end date, period or expiry is a date, never a status: every policy on file is treated as in force
 * whatever dates it prints (DC, 31 Oct), and that rule is untouched here.
 *
 * Pure: no imports.
 */

/** A whole cell that says the cover is not in force, in the words insurers print in a status column. */
const NOT_IN_FORCE_CELL = new RegExp("^(?:" + [
  String.raw`(?:(?:manual|auto(?:matic)?|policy|rider|premium)\s+)?laps(?:e|ed)`,
  String.raw`(?:policy\s+|rider\s+)?(?:terminated|cancell?ed|surrendered|rescinded|ceased|void(?:ed)?|forfeited|withdrawn|discontinued)`,
  String.raw`not\s+in\s*-?\s*force|no\s+longer\s+in\s+force|out\s+of\s+force|inactive`,
].join("|") + ")$", "i");

/** The cells of one printed row: split by tabs, or by runs of two or more spaces when the row has no tab. */
const cellsOf = (line: string) => (line.includes("\t") ? line.split("\t") : line.split(/\s{2,}/)).map((c) => c.trim()).filter(Boolean);

/**
 * The words a cover's own row prints to say it is not in force ("Manual Lapse", "Terminated"), or null.
 * `row` is the cover's quoted line(s) from the document. Only a row with at least three cells is read as a table row
 * (a name, a status and a figure): a lone word on a line of its own is not a status column.
 */
export function notInForceStatus(row: string | null | undefined): string | null {
  for (const line of (row ?? "").split("\n")) {
    const cells = cellsOf(line);
    if (cells.length < 3) continue;
    // Never the first cell: that is the cover's own name ("Lapsed Premium Protector" is a product, not a status).
    const status = cells.slice(1).find((c) => NOT_IN_FORCE_CELL.test(c));
    if (status) return status.replace(/\s+/g, " ");
  }
  return null;
}

/** A line with every run of whitespace removed, lower-cased: how a located excerpt is matched to the page's own line. */
const squash = (t: string) => t.replace(/\s+/g, "").toLowerCase();

/**
 * The same, read from the page itself. A located excerpt has its tabs and spacing collapsed, so it no longer shows where
 * one cell ends; and the cells must be the page's, never the reader's quote's (a quote could put a word of a sentence in
 * a cell of its own). The page lines that hold the excerpt's first line are found by their letters and digits alone, and
 * the status is the one those lines print. When two such lines disagree (the same row printed twice, once in force),
 * which one is this cover's is not known: no status.
 */
export function notInForceOnPage(pageText: string | null | undefined, excerpt: string | null | undefined): string | null {
  const want = squash((excerpt ?? "").split("\n")[0] ?? "");
  // Too short to place on one row with confidence ("Rider", "10,000"): no status.
  if (want.length < 8) return null;
  const lines = (pageText ?? "").split("\n").filter((l) => squash(l).includes(want));
  if (!lines.length) return null;
  const found = lines.map((l) => notInForceStatus(l));
  return found.every((f) => f != null && f.toLowerCase() === found[0]!.toLowerCase()) ? found[0] : null;
}

/** What Coverage and the chat say of a cover whose own schedule row prints such a status, in the schedule's words. */
export const notInForceNote = (status: string) => `The schedule shows this cover as \u201c${status}\u201d, so it may no longer be in force.`;
