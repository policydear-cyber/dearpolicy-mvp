/**
 * A status the schedule prints on a cover's own row.
 *
 * Fresh review, 13 Dec 2026 (live, read-only): a schedule listed a plan and its riders with a status column. Two riders
 * were printed "Manual Lapse", the plan "In Force". Nothing read that column, so the two riders showed as ordinary cover
 * (S$10,000 and S$1,000) with premiums, and the word "lapse" appeared nowhere in the app.
 *
 * Only a status the document prints for THIS cover counts: one whole cell of the cover's own row (cells are split by tabs
 * or by runs of two or more spaces) that says the cover is not in force; or, where the page shows it prints a status for
 * each row, the plainest of those words straight before the row's figure. A word inside a sentence, a benefit's name or a
 * policy feature ("No Lapse Privilege", "Trip Cancellation", "Surrender value", "Premium waived on termination") is never
 * a status. A printed end date, period or expiry is a date, never a status: every policy on file is treated as in force
 * whatever dates it prints (DC, 31 Oct), and that rule is untouched here.
 *
 * Pure: no imports.
 */

/** A line with every run of whitespace removed, lower-cased: how a located excerpt is matched to the page's own line. */
const squash = (t: string) => t.replace(/\s+/g, "").toLowerCase();

/** The words insurers print in a status column for a cover that is not in force. */
const STATUS_WORDS = [
  String.raw`(?:(?:fully|manual|auto(?:matic)?|policy|rider|premium)\s+)?laps(?:e|ed)`,
  String.raw`(?:fully\s+|policy\s+|rider\s+)?(?:terminated|cancell?ed|surrendered|rescinded|ceased|void(?:ed)?|forfeited|discontinued)`,
  String.raw`not\s+in\s*-?\s*force|no\s+longer\s+in\s+force|out\s+of\s+force`,
].join("|");
/** A whole cell that says so. After the status only a date, a bracket or a dash and its reason may follow ("Lapsed
 * 01/03/2025", "Terminated (death)", "Lapsed - non payment"): never more words ("Cancelled flights", "Lapse benefit"). */
const NOT_IN_FORCE_CELL = new RegExp("^(" + STATUS_WORDS + ")(?:\\s*(?:[-–—/(].*|\\d[\\d/.\\-]*))?$", "i");
/** The same status in a row whose cells are one space apart (how many PDFs give a table row as text): only the plainest
 * words, after the cover's name and straight before a figure ("Accident Rider Manual Lapse 10,000.00 1.53"). */
const SPACED_STATUS = /\S\s+((?:(?:manual|auto(?:matic)?)\s+)?laps(?:e|ed)|terminated|surrendered|not\s+in\s+force|no\s+longer\s+in\s+force)\s+(?=\S)/i;
/** A printed money figure at the start of what follows a status: a known currency code or sign and a number, or a number
 * with thousands commas or cents; never followed by a unit ("1,000 days"). A bare whole number is not one ("Lapsed 12
 * months of premiums", "Terminated at 65": Critic, PR 725), and neither are capital letters that are not a currency
 * ("TERMINATED AT 65", "FY 2025", "Q3 2025": TE pr725 F4). */
const CURRENCY_BEFORE = String.raw`(?:(?:SGD|MYR|USD|HKD|AUD|NZD|CAD|GBP|EUR|IDR|THB|PHP|CNY|RMB|JPY|INR|CHF|RM|S\$|US\$|HK\$|A\$|NZ\$|C\$|\$|£|€)\s?)`;
/** After a currency: three or more digits, thousands commas, or cents ("S$10000", "SGD 10,000", "$50.00"; never "CAD 5"). */
const AMOUNT = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{3,}(?:\.\d+)?|\d+\.\d{2})`;
const FIGURE_NEXT = new RegExp(`^(?:${CURRENCY_BEFORE}${AMOUNT}|\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+\\.\\d{2})(?!\\S)`);
/** A unit after the number makes it a count, not money, in any case ("5,000 DAYS", "S$ 500 years" is not a row's figure). */
const UNIT_NEXT = /^\s*(?:%|(?:days?|weeks?|months?|years?|yrs?|times|units?|per\s?cent)\b)/i;
/** What shows that such a page prints a status for each row: another row says "In Force" (or "Inforce", "Active") straight
 * before a figure, or a heading names a "Status" column. Without it a lone word before a figure is not read as a status. */
const SPACED_IN_FORCE = /\S\s+(?:in\s?-?\s?force|active)\s+(?=\S)/i;
/** Whether the line prints such a word straight before a money figure. */
const beforeFigure = (line: string, word: RegExp) => {
  const m = word.exec(line);
  if (!m) return null;
  const rest = line.slice(m.index + m[0].length), figure = FIGURE_NEXT.exec(rest);
  return figure && !UNIT_NEXT.test(rest.slice(figure[0].length)) ? m : null;
};
const STATUS_HEADING = /^\D*\bstatus\b\D*$/i;
/** Whether the page prints a status column whose cells are one space apart. */
export const hasStatusColumn = (pageText: string | null | undefined) => (pageText ?? "").split("\n").some((l) => !!beforeFigure(l.trim(), SPACED_IN_FORCE) || STATUS_HEADING.test(l));

/** Whether the page prints, on another row, that a cover is in force ("Lantern Plan  In Force  13,500.00"): the sign that
 * its rows carry a status of their own. A "Status" heading alone is not enough for a benefit row (Critic on PR 1247): a
 * wording's table can print "Lapsed (within 12 months)" or "Cancelled (within 14 days)" as a condition of a benefit. */
export const printsInForceRow = (pageText: string | null | undefined) => {
  const lines = (pageText ?? "").split("\n");
  // A whole cell "In Force" / "Active" on a row of three or more cells; or, where the page heads a "Status" column, the
  // spaced form. Words in prose ("while the policy is in force 5,000.00", "Policy in force") never open it (Critic LOW).
  return lines.some((l) => { const cells = cellsOf(l); return cells.length >= 3 && cells.slice(1).some((c) => /^(?:in\s?-?\s?force|active)$/i.test(c)); })
    || (lines.some((l) => STATUS_HEADING.test(l)) && lines.some((l) => !!beforeFigure(l.trim(), SPACED_IN_FORCE_CELL)));
};
/** The spaced form, only as the plain status word itself: "in force" with nothing but the cover's name before it on the
 * line's run of words is not checked here; prose words ("policy is in force", "if in force") are refused. */
const SPACED_IN_FORCE_CELL = /\S(?<!\b(?:is|if|while|remains?|policy|be|stays?|still|are|was|were))\s+(?:in\s?-?\s?force|active)\s+(?=\S)/i;
/** The cells of one printed row: split by tabs, or by runs of two or more spaces when the row has no tab. Letters of
 * another script printed beside the English status ("失效 Lapsed") are set aside: documents are read in English. */
const cellsOf = (line: string) => (line.includes("\t") ? line.split("\t") : line.split(/\s{2,}/)).map((c) => c.replace(/[^\x00-\x7F]+/g, " ").trim()).filter(Boolean);

/**
 * The words a cover's own row prints to say it is not in force ("Manual Lapse", "Terminated"), or null.
 * `row` is the cover's line(s) from the document. A row with at least three cells is read as a table row (a name, a
 * status and a figure): a lone word on a line of its own is not a status column. A row with its cells one space apart is
 * read only when `statusColumn` says the page prints a status for each row (hasStatusColumn) and the status comes straight
 * after one of the cover's own `names`.
 */
export function notInForceStatus(row: string | null | undefined, statusColumn = false, names: string[] = []): string | null {
  for (const line of (row ?? "").split("\n")) {
    const cells = cellsOf(line);
    if (cells.length >= 3) {
      // Never the first cell: that is the cover's own name ("Lapsed Premium Protector" is a product, not a status).
      const status = cells.slice(1).find((c) => NOT_IN_FORCE_CELL.test(c));
      if (status) return status.replace(/\s+/g, " ").replace(/[\s/\-–—]+$/, "");
      continue;
    }
    if (!statusColumn || !names.length) continue;
    const spaced = beforeFigure(line.trim(), SPACED_STATUS);
    if (!spaced) continue;
    // The status must come straight after the cover's own name: a word of a sentence or of a benefit's name before a figure
    // ("Reinstated after lapse 10,000", "Benefit if terminated 5,000") is not a status.
    const before = squash(line.trim().slice(0, spaced.index + 1));
    if (names.some((n) => squash(n).length >= 4 && before.endsWith(squash(n)))) return spaced[1].replace(/\s+/g, " ");
  }
  return null;
}


/**
 * The same, read from the page itself. A located excerpt has its tabs and spacing collapsed, so it no longer shows where
 * one cell ends; and the cells must be the page's, never the reader's quote's (a quote could put a word of a sentence in
 * a cell of its own). The page lines that hold the excerpt's first line are found by their letters and digits alone, and
 * the status is the one those lines print. When two such lines disagree (the same row printed twice, once in force),
 * which one is this cover's is not known: no status.
 */
export function notInForceOnPage(pageText: string | null | undefined, excerpt: string | null | undefined, names: (string | null | undefined)[] = []): string | null {
  const want = squash((excerpt ?? "").split("\n")[0] ?? "");
  // Too short to place on one row with confidence ("Rider", "10,000"): no status.
  if (want.length < 8) return null;
  const lines = (pageText ?? "").split("\n").filter((l) => squash(l).includes(want));
  if (!lines.length) return null;
  const column = hasStatusColumn(pageText);
  const own = names.filter((n): n is string => !!n?.trim());
  const found = lines.map((l) => notInForceStatus(l, column, own));
  return found.every((f) => f != null && f.toLowerCase() === found[0]!.toLowerCase()) ? found[0] : null;
}

/** What a schedule prints of an optional cover the household did not take: "Dental: S$500 (not taken up)", "Critical illness
 * rider: S$100,000 - declined" stood as cover (wording probe, 26 Dec). Only words that say a choice was made: "not covered", "not
 * included" and "not required" beside a figure usually speak of something else (another plan, GST, a referral; Critic and TE2). */
const NOT_TAKEN = String.raw`(?:(?:cover\s+|benefit\s+|rider\s+|option\s+)?not\s+(?:taken(?:[\s-]+up)?|selected|chosen|purchased|bought|opted\s+for|elected)|(?:cover\s+)?declined|opted\s+out|unselected)(?:\s+by\s+(?:you|the\s+(?:policy\s*holder|insured|proposer)))?`;
const FIGURE = String.raw`(?:${CURRENCY_BEFORE}\d[\d,]*(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)`;
const EVERY = String.raw`(?:\s*(?:\/|(?:a|an|per|each|every)\s+)\s*(?:policy\s+)?(?:day|night|week|month|year|visit|claim|event|tooth|trip|stay|admission|delivery|session|treatment|person|child|surgery|injury|illness|item))?`;
const SHARE = String.raw`\d{1,3}(?:\.\d+)?\s?%(?:\s+of\s+(?:the\s+|your\s+|each\s+)?(?:bill|cost|costs|fees?|charges?|sum\s+insured|(?:monthly\s+)?(?:salary|income)))?`;
/** A row's one amount, however it is printed: "S$500", "S$500 - S$5,000 per visit", "between S$50 and S$400", "80% of the bill, up to
 * S$500 a year". A second amount only as the end of a range or a most, never another benefit's own. */
const ROW_AMOUNT = String.raw`(?:(?:up\s+to\s+)?${FIGURE}${EVERY}(?:\s*(?:-|\u2013|\u2014|\bto\b)\s*${FIGURE}${EVERY})?|(?:from\s+${FIGURE}\s+to|between\s+${FIGURE}\s+and)\s+${FIGURE}${EVERY}|(?:up\s+to\s+)?${SHARE})(?:\s*,?\s+(?:up\s+to|max(?:imum|\.)?(?:\s+of)?)\s+${FIGURE}${EVERY})?(?:\s*,?\s+(?:up\s+to|until|to)\s+age\s+\d{2})?`;
/** Or that it has stopped: "Critical illness: S$50,000 (cancelled)". Only the bare word, straight after the amount; a benefit about a cancelled
 * trip or event names it. */
const STOPPED = String.raw`(?:(?:cover|benefit|rider)\s+)?(?:cancell?ed|lapsed|terminated|suspended|withdrawn|removed|discontinued|no\s+longer\s+(?:in\s+force|covered|provided|included)|not\s+in\s+force)`;
const CANCELLED_THING = /\b(?:flights?|trips?|travel|journeys?|holidays?|events?|tickets?|bookings?|tours?|class(?:es)?|appointments?|fares?|deposits?|cancel\p{L}*|licen[cs]es?)\b/iu;
/** The bare word is the cover's own only on a row that names a cover or an insured risk: "Wisdom teeth: S$300 (removed)", "Lost card: S$500
 * (cancelled)" and "Loss of job: S$900 a month (terminated)" say what is paid for, and "Annual limit: S$100,000 (removed)" is good news (Critic). */
const NAMES_COVER = /\b(?:riders?|cover(?:age)?|benefits?|plans?|insurance|protection|death|life|illness(?:es)?|cancer|disabilit(?:y|ies)|disablement|dental|maternity|outpatient|inpatient|medical|hospitali[sz]ation|(?:hospital|daily)\s+(?:cash|income|benefit)|personal\s+accident|accidental|long[\s-]term\s+care|funeral|physiotherapy)\b/iu;
const LIMIT_ROW = /\b(?:limits?|deductible|excess|co-?pay(?:ment)?|co-?insurance|cap|exclusions?|waiting|loading|loss\s+of|lost)\b/iu;
const coverStopped = (name: string, word: string) => !CANCELLED_THING.test(name) && !LIMIT_ROW.test(name) && (NAMES_COVER.test(name) || /^(?:(?:cover|benefit|rider)\s|no\s+longer|not\s+in\s+force)/iu.test(word));
/** The words straight after the row's one amount, or after its name where it prints no figure. */
const NOT_TAKEN_END = new RegExp(String.raw`^([^\d,;]{3,90}?)(?:[:\s\-\u2013\u2014]\s*${ROW_AMOUNT})?\s*(?:[([]\s*(${NOT_TAKEN})\s*[)\]]|(?:[\t:,;]|\s[-\u2013\u2014]|\s{2})\s*(${NOT_TAKEN}))\s*[.*\u2020]?\s*$`, "i");
const STOPPED_END = new RegExp(String.raw`^([^\d,;]{3,90}?)[:\s\-\u2013\u2014]\s*${ROW_AMOUNT}\s*(?:[([]\s*(${STOPPED})\s*[)\]]|(?:[\t:,;]|\s[-\u2013\u2014]|\s{2})\s*(${STOPPED}))\s*[.*\u2020]?\s*$`, "i");
/** Or in a bracket after its name: "Dental (not taken up): S$500". */
const NOT_TAKEN_NAME = new RegExp(String.raw`^([^\d,;:([]{3,90}?)\s*[([]\s*(${NOT_TAKEN})\s*[)\]]\s*[:\s]\s*${ROW_AMOUNT}\s*[.]?\s*$`, "i");
const ONE_FIGURE = new RegExp(FIGURE);
export const isNotTaken = (status: string | null | undefined) => !!status && new RegExp(`^${NOT_TAKEN}$`, "i").test(status.trim());
/** Whether a row prints such words at all, before its page is fetched. */
export const mayBeNotTaken = (quote: string | null | undefined) => new RegExp(`${NOT_TAKEN}|${STOPPED}`, "i").test(quote ?? "");
/** A heading's cell that says whether a cover was chosen, whole: never "Spouse's choice" or "Plan B selected". */
const CHOICE_HEADING = /^(?:(?:cover|benefit|your)\s+)?(?:status|select(?:ed|ion)|taken(?:\s+up)?|chosen|choice|opted(?:\s+for)?|elected|purchased)\s*\??(?:\s*\((?:yes|y)\s*\/\s*(?:no|n)\))?$/i;
/** Whether the last cell of row `at` can be the row's own status: no heading stands above it, or that heading is about a choice.
 * Under "Plan A | Plan B" or "You | Your spouse" it is another column's answer, also where the heading prints figures or came
 * out as text one space apart or one heading to a line ("Benefit You Spouse"), where its columns are not known. */
function ownStatusCell(lines: string[], at: number): boolean {
  if (cellsOf(lines[at]).length < 2) return true;
  for (let i = at - 1, joined = true; i >= 0; i--) {
    const cells = cellsOf(lines[i]), head = /^(?:benefits?|cover(?:age)?s?|items?|descriptions?|types?\s+of\s+(?:cover|benefit))\b(?!\s*:)/i.test(cells[0] ?? "");
    if (cells.length < 2) {
      if (head && (/\s/.test(cells[0]) ? cells[0].split(/\s+/).length <= 7 : /[a-z]*[^s]$/i.test(cells[0]))) return false;
      joined = false; continue;
    }
    if (isNotTaken(cells.at(-1)) || (!(head && cells.length > 2) && (ONE_FIGURE.test(lines[i]) || (cells.length === 2 && !joined)))) continue;
    return CHOICE_HEADING.test(cells.at(-1)!);
  }
  return true;
}
/** The words the page's own row prints to say the household did not take this cover, or null. One row, printed once or each time
 * the same, that the next line doesn't carry on ("- not taken" + "in the first year"). A claim, a request or leave that was
 * declined or not taken is no cover. */
export function notTakenOnPage(pageText: string | null | undefined, excerpt: string | null | undefined): string | null {
  const want = squash((excerpt ?? "").split("\n")[0] ?? "");
  if (want.length < 8) return null;
  const lines = (pageText ?? "").split("\n"), rows = lines.flatMap((l, i) => (squash(l).includes(want) ? [i] : []));
  const found = rows.map((i) => {
    const line = lines[i].trim(), stopped = STOPPED_END.exec(line), end = NOT_TAKEN_END.exec(line) ?? (stopped && coverStopped(stopped[1], stopped[2] ?? stopped[3]) ? stopped : null), name = end ? null : NOT_TAKEN_NAME.exec(line), said = end ? end[2] ?? end[3] : name?.[2];
    if (!said || /\b(?:claims?|applications?|requests?|leave|refunds?|proposals?|offers?|appeals?|loans?)\b/i.test((end ?? name)![1])) return null;
    if (/^\s*(?:\p{Ll}|[([]|[Ff]or\b)/u.test(lines[i + 1] ?? "") || (/^\s*[-\u2013\u2014]/.test(lines[i + 1] ?? "") && !/^[-\u2013\u2014]/.test(line)) || (end && !ownStatusCell(lines, i))) return null;
    return said.replace(/\s+/g, " ");
  });
  return found.length && found.every((f) => f != null && f.toLowerCase() === found[0]!.toLowerCase()) ? found[0] : null;
}

/** What Coverage and the chat say of a cover whose own schedule row prints such a status, in the schedule's words. */
export const notInForceNote = (status: string) => isNotTaken(status) ? `The schedule shows this cover as \u201c${status}\u201d, so it isn\u2019t part of the policy.`
  : `The schedule shows this cover as \u201c${status}\u201d, so it may no longer be in force.`;
