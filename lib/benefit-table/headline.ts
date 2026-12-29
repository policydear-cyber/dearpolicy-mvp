/** Coverage's summary of one cover: which few rows lead its card, the short text of each amount, and the full list grouped
 * by section. Pure, and used in the browser, so it takes only the fields the page receives. Nothing here changes an
 * amount: it chooses which rows to show first and how to word them, never a figure. */
import { isNotTaken } from "./row-status";
import type { Figure, TableRow } from "./assemble";
import { isPeopleUnit } from "./per-unit";
import { namesWaiverRider } from "@/lib/documents/waiver-rider";

/** A qualifier as words to print beside a figure: "for child", "per family", "per insured person" (never "for per insured";
 * per-person-shared gate round 4). */
export const qualifierText = (qualifier: string | null) => qualifier ? qualifier.split(", ").map((q) => /^per\b/.test(q) ? q.replace(/^per insured$/, "per insured person") : `for ${q}`).join(", ") : null;

/** "a month" for a period the reading names ("half_year": "a half year"); "for every three-hour delay" for a block a plan
 * table prints in words (lib/benefit-table/chat planTableRows). Here, not in assemble.ts: this file runs in the browser,
 * and assemble.ts imports the database, so a value import from it breaks the build (main 999048d). */
export function periodWords(period: string | null | undefined): string {
  const p = period ?? "period";
  return /\s/.test(p) ? `for every ${p}` : `a ${p.replace("_", " ")}`;
}

export type SummaryRow = Pick<TableRow, "benefit" | "section" | "pays" | "figure" | "qualifier" | "fromDay" | "maxDays" | "conditions"> & Partial<Pick<TableRow, "valueAt" | "perUnit" | "besideAmount" | "youPay" | "quoted">> &
  Partial<Pick<TableRow, "eachPerson" | "thing" | "percent" | "base" | "combinedLimit" | "coverEnded" | "notInForce">>;

/** How a row with no amount pays, in the document's own words: "market value at the time of loss", "reinstatement cost". */
const BASIS = /\b(?:(?:current\s+|prevailing\s+)?market\s+value|agreed\s+value|reinstatement(?:\s+(?:value|cost|basis))?|new\s+for\s+old|replacement\s+(?:value|cost)|(?:reasonable\s+)?cost\s+of\s+repairs?|indemnity\s+value)(?:\s+(?:at|as\s+at)\s+the\s+(?:time|date)\s+of\s+(?:the\s+)?(?:loss|damage|accident|claim))?/i;
/** The printed basis of a row that prints no amount, or null. Never an amount: only the words. */
export function printedBasis(r: Pick<SummaryRow, "figure"> & { benefit?: string; section?: string | null }): string | null {
  if (r.figure.kind !== "none" || r.figure.why !== "no figure printed") return null;
  // The row's own printed line, when the caller has it (a table row does; a row built for a tile may not).
  const line = (r as { source?: { excerpt?: string } | null }).source?.excerpt ?? "";
  // A line that also limits, excludes or takes something off is said by the page alone (fails safe).
  if (/\b(?:not|no|nil|exclud\w*|except\w*|less|minus|deduct\w*|up\s+to|maximum|limit\w*)\b|[$€£¥]|\b(?:RM|SGD|MYR|USD|HKD|AUD|EUR|GBP|S\$)\s?\d|\d\s*%/i.test(line)) return null;
  const m = BASIS.exec(line);
  if (!m) return null;
  // Said only when the line holds nothing else: past the row's own label and the basis, only filler words may remain. A
  // qualifier ("whichever is lower", "subject to depreciation", "if you rebuild within 12 months", "for items under 5
  // years") must stay beside what it conditions, so the page alone says it (Critic on PR 1014).
  const label = new Set(`${r.benefit ?? ""} ${r.section ?? ""}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  // A tail that only says whose it is ("for vehicle SBA1234X driven by <name>", "in respect of <address>") is no qualifier
  // (TE2 on PR 1014); one with a condition word ("for items under 5 years") still is.
  let after = line.slice(m.index + m[0].length);
  const tail = /^\s*,?\s*(for|in\s+respect\s+of)\s+(.+)$/is.exec(after);
  if (tail && namesOnly(tail[2].match(/[\p{L}\p{N}]+/gu) ?? [], !/^for$/i.test(tail[1]))) after = "";
  const rest = (line.slice(0, m.index) + " " + after).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  if (rest.some((w) => !label.has(w) && !BASIS_FILLER.has(w) && !/^\d+$/.test(w))) return null;
  return m[0].replace(/\s+/g, " ").toLowerCase();
}
/** The plain words a "for ..." tail may hold besides numbers, registrations and printed names: one that only says whose it
 * is ("for vehicle SBA1234X driven by <name>"). Any other word may be a condition ("for private use", "for named
 * drivers"), so the page alone says it (Critic on PR 1014: an allow-list, never a deny-list). */
const TAIL_PLAIN = new Set(["vehicle", "car", "motorcycle", "registration", "reg", "no", "number", "driven", "by", "the", "policy", "holder", "policyholder",
  "address", "at", "of", "and", "insured", "property", "premises", "registered", "to"]);
/** Whether a tail's words only say whose it is: digit-bearing words (a registration, a street number), TAIL_PLAIN words,
 * and capitalised names only right after an anchor ("driven by Ngozi Okoro", "registered to", "at", a street number, the
 * start of "in respect of ...") — never a bare capitalised word, as a Title Case row ("for Named Drivers", "for Private
 * Use Only", "for Malaysia") may be a condition (Critic on PR 1014). */
function namesOnly(words: string[], anchoredStart: boolean): boolean {
  // A condition word anywhere vetoes the tail, whatever its case (Critic on PR 1014: the allow-list alone leaked).
  if (words.some((w) => TAIL_VETO.has(w.toLowerCase()))) return false;
  let run = anchoredStart ? 3 : 0;
  for (const w of words) {
    const low = w.toLowerCase();
    if (/\d/.test(w)) { run = 3; continue; }
    // A name is at most three capitalised words after its anchor ("Ngozi Okoro", "Example Road").
    if (/^\p{Lu}/u.test(w) && run > 0 && !TAIL_PLAIN.has(low)) { run--; continue; }
    if (!TAIL_PLAIN.has(low)) return false;
    run = TAIL_ANCHOR.has(low) ? 3 : 0;
  }
  return true;
}
/** Words that make a tail a condition, in any case. */
const TAIL_VETO = new Set(["subject", "depreciation", "whichever", "if", "unless", "provided", "within", "under", "over", "outside", "less", "lesser",
  "lower", "higher", "greater", "excluding", "except", "only", "where", "when", "pro", "rata", "limit", "limited", "maximum", "up", "cap", "capped",
  "after", "before", "upon", "until", "items", "years", "months", "days", "age", "aged", "older", "rebuild", "rebuilt", "repair", "not", "nil",
  "use", "private", "business", "drivers", "driver", "named", "hire", "total", "loss", "damage", "theft", "claim", "claims", "each", "per"]);
const TAIL_ANCHOR = new Set(["by", "to", "at"]);
const PERIOD_ROW = /\b(?:waiting|survival|deferment|deferred|qualifying|elimination|cooling[\s-]?off|free[\s-]?look)\s+period\b/i;
const LENGTH = /\b\d{1,4}\s*(?:calendar\s+|working\s+|business\s+|consecutive\s+)?(?:days?|weeks?|months?|years?)\b/i;
/** The printed length of a period row ("Waiting period: 90 days from the rider start date" -> "90 days from the rider start
 * date"), as printed after its label, or null: only a row named as such a period, only when what follows the label holds a
 * length, no amount and is short enough to read on a card. */
const periodKind = (label: string) => label.toLowerCase().replace(/\s*period$/, "").replace(/^deferred$/, "deferment").replace(/[\s-]+/g, "");
export function printedLength(r: Pick<SummaryRow, "figure" | "benefit">): string | null {
  if (r.figure.kind !== "none" || r.figure.why !== "no figure printed" || !PERIOD_ROW.test(r.benefit ?? "")) return null;
  const line = ((r as { source?: { excerpt?: string } | null }).source?.excerpt ?? "").replace(/\s+/g, " ").trim();
  const at = PERIOD_ROW.exec(line);
  // The printed label must be the row's own kind of period: a survival row never takes a waiting period's length (TE2 on
  // PR 1021).
  if (!at || periodKind(at[0]) !== periodKind(PERIOD_ROW.exec(r.benefit ?? "")![0])) return null;
  // The value must START with the length (Critic on PR 1021: an allow-list), cut at the next cell or sentence: only what
  // directly follows the length is kept, as its condition ("from the rider start date"). Any other digit group left (an
  // amount, a second length, another person's) and nothing is said.
  // The row's own words after its period label ("Waiting period for crowns and bridges: 6 months") are part of the label,
  // not the value (TE2 round 48 #2); only those exact words, never others.
  const ownWords = (r.benefit ?? "").slice(PERIOD_ROW.exec(r.benefit ?? "")!.index + PERIOD_ROW.exec(r.benefit ?? "")![0].length).replace(/\s+/g, " ").trim();
  let after = line.slice(at.index + at[0].length);
  if (ownWords && after.trimStart().toLowerCase().startsWith(ownWords.toLowerCase()) && /^\s*[:|\-\u2013\u2014]/.test(after.trimStart().slice(ownWords.length))) after = after.trimStart().slice(ownWords.length);
  const rest = after.replace(/^\s*(?:[:|\-\u2013\u2014]\s*)?(?:(?:is|of)\s+)?/i, "");
  // A table cell ends at "|"; a sentence or clause that follows in the same cell may be an exception ("90 days from issue.
  // Accident: none"), so then nothing is said (Critic LOW on PR 1021).
  const own = rest.split(/\s*\|\s*/)[0];
  const parts = own.split(/\s*;\s*|(?<=[a-z0-9)])\.\s+/i);
  if (parts.slice(1).some((x) => x.replace(/[.\s]+/g, ""))) return null;
  const cell = parts[0].replace(/[.\s,]+$/, "");
  const len = /^\d{1,4}\s*(?:calendar\s+|working\s+|business\s+|consecutive\s+)?(?:days?|weeks?|months?|years?)\b/i.exec(cell);
  if (!len || cell.length > 80) return null;
  const tail = cell.slice(len[0].length);
  if (/\d/.test(tail) || PERIOD_ROW.test(tail) || !/^(?:\s+(?:from|after|following|of|since|before)\b[^,]*)?$/i.test(tail)) return null;
  return cell;
}
/** A row that is the longest a trip may last: "Each trip", "Maximum trip duration", "Duration of each journey". */
const TRIP_ROW = /\b(?:(?:each|per|any|one|maximum|max\.?)\s+(?:trip|journey)|(?:trip|journey|travel)\s+(?:duration|length)|duration\s+of\s+(?:each\s+|any\s+|one\s+|a\s+)?(?:trip|journey))\b/i;
const TRIP_WORDS = new Set(["each", "per", "any", "one", "a", "maximum", "max", "trip", "journey", "travel", "duration", "length", "of", "the", "insured"]);
/** The printed longest trip of a trip-length row ("Each trip up to 90 days" -> "up to 90 days"), or null: one short line,
 * a label of trip words only, then one length in days and nothing after it (TE2 round 48 #5). */
export function printedTripLength(r: Pick<SummaryRow, "figure" | "benefit">): string | null {
  if (r.figure.kind !== "none" || r.figure.why !== "no figure printed" || !TRIP_ROW.test(r.benefit ?? "")) return null;
  const line = ((r as { source?: { excerpt?: string } | null }).source?.excerpt ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  if (!line || line.length > 80 || /[;|]|\.\s/.test(line)) return null;
  const m = /^([^\d:]*?)\s*(?:[:\-\u2013\u2014]\s*)?(?:(?:is|of)\s+)?((?:up\s+to|not\s+exceeding|a\s+maximum\s+of|maximum(?:\s+of)?)\s+)?(\d{1,3}\s+(?:consecutive\s+)?days?)$/i.exec(line);
  if (!m || !TRIP_ROW.test(m[1])) return null;
  if (!m[1].toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ").every((w) => TRIP_WORDS.has(w))) return null;
  return `${m[2] ? m[2].trim().toLowerCase() + " " : ""}${m[3]}`;
}
/** Why a row says nothing more than that it pays a share printed in its words (assemble.ts baseFigure). */
export const WORDS_SHARE_WHY = "paid as a share printed in the row's words, with no amount worked out: see the document";
/** Words that make a printed share conditional or limited: such a line is said by the page alone (fails safe). */
const SHARE_VETO = /\b(?:not|no|nil|unless|except\w*|exclud\w*|subject|whichever|if|provided|only|up\s+to|maximum|max|minimum|min|limit\w*|cap\w*|after|before|until|within|over|under|above|below|first|less|plus|and|or|but|then|reduc\w*|increas\w*)\b|[$\u20ac\u00a3\u00a5]|\b(?:RM|SGD|MYR|USD|HKD|AUD|EUR|GBP|S\$)/i;
const LABEL_FILLER = new Set(["the", "a", "an", "of", "for", "on", "and", "your", "you", "benefit", "benefits", "cover", "section", "part", "item"]);
const labelWords = (t: string) => t.toLowerCase().replace(/\bco-?\s?(payment|pay|insurance)\b/g, "co$1").replace(/[^a-z]+/g, " ").trim().split(" ").filter((w) => w && !LABEL_FILLER.has(w));
/** The share a row prints in its own words ("Co-payment: you pay 20% of each bill" -> "You pay 20% of each bill"), or null:
 * only one short clause, one figure (the percentage, with what it is a share of), no amount, currency or condition, and a
 * printed label that is the row's own (TE2 round 48 #3). */
export function printedShare(r: Pick<SummaryRow, "figure" | "benefit">): string | null {
  if (r.figure.kind !== "none") return null;
  // A percentage read with no base it names (assemble.ts baseFigure: "20% of a base the page does not state") is said as
  // printed too, when the printed line carries that same percentage (TE2 on PR 1025).
  const unstated = /^(\d+(?:\.\d+)?)% of a base the page does not state$/.exec(r.figure.why);
  if (r.figure.why !== WORDS_SHARE_WHY && !unstated) return null;
  const line = ((r as { source?: { excerpt?: string } | null }).source?.excerpt ?? "").replace(/\s+/g, " ").trim();
  const m = /^([^:|\d]{1,60}?)\s*[:|]\s*(.+)$/.exec(line);
  if (m) {
    const own = new Set(labelWords(r.benefit ?? ""));
    const printed = labelWords(m[1]);
    if (!printed.length || !printed.every((w) => own.has(w))) return null;
  }
  const cell = (m ? m[2] : line).replace(/[.\s]+$/, "");
  if (!cell || cell.length > 80 || /[.;:|]/.test(cell.replace(/\d\.\d/g, "0"))) return null;
  const figures = cell.match(/\d+(?:\.\d+)?/g) ?? [];
  if (figures.length !== 1 || !/\d\s*%\s+of\s+\p{L}/u.test(cell) || SHARE_VETO.test(cell)) return null;
  if (unstated && Number(figures[0]) !== Number(unstated[1])) return null;
  return cell[0].toUpperCase() + cell.slice(1);
}
const TIMES_PAY = /^(?:up\s+to\s+)?(?:\d{1,3}|one|two|three|four|five|six|ten|twelve|twenty[\s-]four|thirty[\s-]six)\s*(?:times|x|\u00d7)\s+(?:(?:your|the|of|insured|member|employee|person)(?:['\u2019]s)?\s+){0,3}(?:(?:basic|gross|last|drawn|current|fixed|monthly|annual|yearly)\s+){0,4}(?:salary|pay|wages|earnings)$/iu;
/** A cover that pays a number of times the person's pay, with no amount printed ("Group life cover: 24 times your monthly salary"):
 * its own words, since the page said "no figure printed" (TE2 round 188 #3). Only when the row's cell says nothing else, under the
 * row's own label; no amount is worked out. */
export function printedTimesPay(r: Pick<SummaryRow, "figure" | "benefit">): string | null {
  if (r.figure.kind !== "none" || r.figure.why !== "no figure printed" || (r as { moreBelow?: true }).moreBelow) return null;
  const line = ((r as { source?: { excerpt?: string } | null }).source?.excerpt ?? "").trim(), m = /^([^:|\t\d]{1,60}?)\s*[:|\t]\s*(.+)$/su.exec(line);
  const own = new Set(labelWords(r.benefit ?? "")), printed = m ? labelWords(m[1]) : [], cell = m?.[2].replace(/\s+/g, " ").replace(/[.\s]+$/, "") ?? "";
  return printed.length && printed.every((w) => own.has(w)) && TIMES_PAY.test(cell) ? cell[0].toUpperCase() + cell.slice(1) : null;
}
/** Words that add nothing to a basis line ("Own damage: paid on the market value basis"). */
const BASIS_FILLER = new Set(["the", "a", "an", "as", "at", "of", "on", "basis", "pays", "paid", "payable", "is", "will", "be", "benefit", "cover", "section", "part", "item"]);
/** "pays the market value at the time of loss, as printed"; "pays on a new for old basis, as printed". */
export function basisNote(basis: string) {
  const on = /^(new for old|reinstatement)(?: basis)?$/.exec(basis);
  return on ? `pays on a ${on[1]} basis, as printed` : `pays the ${basis}, as printed`;
}

/** Coverage shows this many benefits per cover before "All N benefits" (DC 15 Dec: the page was cluttered; it was 8). */
export const MAX_KEY = 4;
/** A cover most of whose rows pay "as charged" (a hospital plan) shows fewer: they all look alike. */
export const MAX_KEY_AS_CHARGED = 3;

/** A share's base that is clearly not the sum (premiums paid, a fund or surrender value). Any other base keeps the line. */
const NOT_SUM_BASE = /\b(?:premiums?|contributions?)\b|\b(?:account|fund|surrender|policy|cash)\s+values?\b/i;
const LIFE = /\b(?:death|dies|tpd|total\s+(?:and|&)\s+permanent|permanent\s+total|terminal(?:ly)?\s+ill(?:ness)?|critical\s+illness|dread\s+disease|(?:late|early|intermediate)[\s-]stage)\b/i;
const HOSPITAL = /\b(?:ward|room\s+(?:and|&)\s+board|hospital\s+(?:stay|charges|expenses|benefit)|in-?\s?patient|intensive\s+care|icu|surg(?:ery|ical|eon))\b/i;
const OWN_SHARE = /\b(?:deductible|co-?\s?insurance|co-?\s?payment|excess)\b/i;
/** The only other words an own-share limit's name may carry ("Hospital deductible", "Co-payment cap", "Annual deductible
 * per policy year"). Any other word ("Rental vehicle excess", "Deductible reimbursement", "Excess protection benefit")
 * may name a benefit the insurer pays, so its limit keeps "Up to" (Critic + TE2 #955). */
const OWN_SHARE_WORDS = new Set(["deductible", "deductibles", "coinsurance", "copayment", "excess",
  "hospital", "hospitalisation", "hospitalization", "inpatient", "outpatient", "annual", "yearly", "policy", "year", "per", "claim",
  "admission", "each", "cap", "capped", "limit", "maximum", "max", "amount", "the", "a", "of", "on", "for", "your", "you", "plan", "ward"]);
const PAYOUT_PREFIX = /\b(?:(?<!\bco-?\s?)pay(?:s|ing|able)?|paid|reimburs\w*|waive[ds]?|waiver|refund\w*|benefits?|cover(?:s|ed|age)?|claims?|protect\w*|allowance)\b/i;
export function ownShareName(benefit: string): boolean {
  // A label "Product rider: co-payment cap per policy year" is judged on its last part, the limit itself (TE2 #955).
  const limit = benefit.slice(benefit.lastIndexOf(":") + 1);
  // ...unless the part before the colon says the row pays ("Rider pays: Deductible", "Co-payment Waiver Rider: Co-payment",
  // "Benefit: Co-payment"): then the limit is a payout and keeps "Up to" (Critic #955).
  if (PAYOUT_PREFIX.test(benefit.slice(0, Math.max(0, benefit.lastIndexOf(":"))))) return false;
  if (!OWN_SHARE.test(limit) && !/\bco-?\s?pay\b/i.test(limit)) return false;
  const words = limit.toLowerCase().replace(/\bco-?\s?(insurance|payment|pay)\b/g, (_, w: string) => w === "insurance" ? "coinsurance" : "copayment").replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
  // A bare "Excess" says nothing of whose it is: it keeps "Up to".
  if (words.length === 1 && words[0] === "excess") return false;
  return words.every((w) => OWN_SHARE_WORDS.has(w));
}

/** "Sum insured not printed" adds nothing beside rows that print their own limits (a hospital plan). On a card with a
 * death, disability or critical-illness row that shows an amount it stays: without it a row's figure could read as the cover's sum (TE2 #955). */
export function hidesNoSumLine(rows: SummaryRow[]): boolean {
  // Only a life row that shows an amount could read as the sum: one that shows a share or "See the page" cannot (TE2 round 45
  // #8: a savings plan's "Death: 101% of total premiums paid" kept the line above its maturity figure).
  // A share of the sum, however worded ("100% of the amount of cover"), still needs the line: without it the sum looks
  // known (Critic on PR 1016). Only a share of something that is clearly not the sum (premiums paid) lets it go.
  const sumWords = (of: string) => /\b(?:sum|insured|assured|cover(?:age)?|benefit|amount)\b/i.test(of);
  const keeps = (r: SummaryRow) => r.figure.kind !== "none" || (!!r.figure.share && !(NOT_SUM_BASE.test(r.figure.share.of) && !/\b(?:sum|insured|assured|cover(?:age)?|benefit)\b/i.test(r.figure.share.of)));
  // A share with its printed maximum ("80% of charges", up to S$1,000 a year) prints its own limit too (TE2 round 48 #4),
  // only when what it is a share of is not the sum: "50% of Sum Insured, up to S$10,000" leaves the sum unknown, so the
  // line stays (TE2 on PR 1025).
  const ownLimit = (r: SummaryRow) => r.figure.kind !== "none" || (!!r.figure.share?.capWords && !r.figure.share.capMissing && !sumWords(r.figure.share.of));
  return rows.some(ownLimit) && !rows.some((r) => keeps(r) && LIFE.test(`${r.benefit} ${r.section ?? ""}`));
}

/** What a row pays in a few words: "As charged", "Up to S$5,000", "S$150 a day", "S$125,000". Never a figure the row does
 * not carry; a row with no amount says why in `note`. */
export function shortFigure(r: SummaryRow): { text: string; note: string | null } {
  // An optional cover the schedule prints as not taken: its words, never its amount.
  if (isNotTaken(r.notInForce)) return { text: r.notInForce!.charAt(0).toUpperCase() + r.notInForce!.slice(1), note: null };
  const f = r.figure;
  const m = (x: { amount: number; currency: string | null }) => money(x.amount, x.currency) + (x.currency ? "" : " (currency not stated)");
  if (f.kind === "none") {
    if (r.pays === "as_charged") return { text: "As charged", note: null };
    if (r.pays === "not_covered") return { text: "Not covered", note: null };
    // The share it pays, in the row's own words, never an amount: "10% of Prevailing Insured Amount".
    if (f.share) return { text: `${f.share.percent}% of ${f.share.of}`,
      note: f.share.held ? `no amount is worked out yet: ${f.share.held.what === "cap" ? "its maximum" : "the sum insured"} is ${f.share.held.status === "checking" ? "still being checked" : "not confirmed"} against the document's page${f.share.held.what === "sum_insured" && f.share.capWords ? `; ${f.share.capWords} (printed with it on p${f.share.capPage})` : ""}`
        : f.share.capMissing ? "a maximum applies, but it was not captured from the page: see the document"
        : f.share.capWords ? `${f.share.capWords} (printed with it on p${f.share.capPage})`
        : "no amount is worked out: the amount it is a share of is not stated with it" };
    // A row that pays on a printed basis, not an amount, says that basis (TE2 round 45 #4: "market value at the time of loss"
    // was hidden behind "no figure printed").
    const basis = printedBasis(r);
    // A waiting, survival or deferment period prints a length, not an amount: its own words are the note, whole, so any
    // condition stays with it ("90 days from the rider start date"; TE2 round 47 #2). The text stays "See the page", as
    // the chat and Home read it.
    const length = printedLength(r);
    // A share printed in the row's words is said as printed, not explained (TE2 round 48 #3).
    const share = printedShare(r);
    const trip = printedTripLength(r), pay = printedTimesPay(r);
    return { text: "See the page", note: length ? `${length}, as printed` : trip ? `${trip}, as printed` : pay ? `${pay}, as printed` : share ? `${share}, as printed` : basis ? basisNote(basis) : f.why };
  }
  if (f.kind === "value") return { text: `${m(f)} value`, note: f.asOf ? `as of ${f.asOf}` : "date not stated" };
  if (f.kind === "projected") return { text: `${m(f)} projected`, note: `${f.basis === "non_guaranteed" ? "not guaranteed" : "an illustration"}: not an amount held or payable` };
  // The short form of how it was worked out ("50% of S$250,000"); the full wording, with where the base is printed, is in
  // the chat and on the page.
  if (f.kind === "worked_out") return { text: f.capped ? `Up to ${m(f)}` : m(f),
    note: r.percent != null && r.base != null ? `${r.percent}% of ${money(r.base, f.currency)}${f.capped ? ", capped at the most it pays" : ""}` : f.how };
  // A deductible, co-payment or excess limit is what the household pays, not what the policy pays: never "Up to" as if a
  // payout (TE2 round 36 #5). The figure is shown as printed beside its own label.
  const ownShare = ownShareName(r.benefit) || !!r.youPay;
  const most = f.most && !ownShare ? "Up to " : "";
  // Its period stays with it ("HK$2,000 a year"): a deductible a year is not one per claim (TE2 round 42 #2).
  const t = f.unit === "up_to" && !ownShare ? `Up to ${m(f)}${f.period ? " " + periodWords(f.period) : ""}` : ownShare && f.period && f.unit !== "per_day" ? `${m(f)} ${periodWords(f.period)}` : f.unit === "per_day" ? `${most}${m(f)} a day` : f.unit === "per_period" ? `${most}${m(f)} ${periodWords(f.period)}` : m(f);
  // "Up to S$25,000 per disability": the unit printed after the figure says what the limit is for (TE2 on PR 983).
  const unit = r.perUnit && !(r.qualifier && isPeopleUnit(r.perUnit)) ? r.perUnit : null;
  const text = unit && (f.unit === "up_to" || f.unit === "lump_sum") ? `${t} ${unit}` : t;
  // The household's own part of the bill, by its printed words (you-pay.ts): never read as what the policy pays.
  return { text: r.youPay ? `You pay ${f.unit === "up_to" ? "up to " : ""}${text}` : text, note: null };
}

/** The small line under a benefit: who the figure is for, its days, and every condition ("Only 1 claim", "max 6 claims"),
 * on key rows and in the full list alike (Critic R116-1, TE #99). */
export function rowDetail(r: SummaryRow): string {
  return [qualifierText(r.qualifier), r.fromDay != null ? `from day ${r.fromDay}` : null, r.maxDays != null ? `up to ${r.maxDays} days` : null, ...r.conditions, r.besideAmount]
    .filter(Boolean).join(" · ");
}

/** rowDetail with the long clauses taken out of the line: a policy's own sentences ("the Company may at its sole discretion pay an
 * advance payment ... provided no other Benefit has been paid ...") run to several lines and bury the short facts. The short
 * ones stay in the line; each long one is returned whole, never cut or dropped, for the page to show behind a control. */
export const LONG_CONDITION = 100;
export function splitRowDetail(r: SummaryRow): { line: string; long: string[] } {
  const all = ([...r.conditions, r.besideAmount] as unknown[]).filter((c): c is string => typeof c === "string").map((c) => c.trim()).filter(Boolean);
  const isLong = (c: string) => [...c].length > LONG_CONDITION;
  return { line: rowDetail({ ...r, besideAmount: undefined, conditions: all.filter((c) => !isLong(c)) }), long: all.filter(isLong) };
}

/** A benefit's name without the row letter or number its table prints before it ("J, ", "D. ", "(a) "): that is the
 * document's layout, not the benefit's name. A letter followed by a comma is a row letter only when a word follows it,
 * not another single letter ("D, E and F Benefit" is a list, TE #101). Use benefitNames for a set of rows. */
export const benefitName = (benefit: string) =>
  benefit.replace(/^\s*(?:(?:[A-Z]|\d{1,2})\s*[.):]|[A-Z],(?!\s*[A-Z](?:\s|,|$))|\(?(?:[a-z]|[ivx]{1,4})\))\s+(?=[A-Z])/, "").trim() || benefit;

/** Each row's benefit name for display, without row letters, except where stripping them would make two different
 * benefits of one cover read the same: two different row letters before one name ("A. Death" and "B. Death") stay as
 * printed (TE #101). The same benefit printed with and without its letter in two documents ("J, Accidental Hospital
 * Recuperation Benefit" in one, "Accidental Hospital Recuperation Benefit" in the other) is one benefit, shown without it. */
export function benefitNames<T extends { benefit: string; coverKey?: string }>(rows: T[]): (row: T) => string {
  const key = (r: T) => `${r.coverKey ?? ""}\u0000${benefitName(r.benefit).toLowerCase()}`;
  const letter = (b: string) => b.trim().slice(0, b.trim().length - benefitName(b).length).replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  const letters = new Map<string, Set<string>>();
  for (const r of rows) if (letter(r.benefit)) letters.set(key(r), (letters.get(key(r)) ?? new Set()).add(letter(r.benefit)));
  return (r) => ((letters.get(key(r))?.size ?? 0) > 1 ? r.benefit : benefitName(r.benefit));
}

const amountOf = (f: Figure) => (f.kind === "printed" || f.kind === "worked_out" ? f.amount : 0);

/** The rows that lead a cover's card, as indexes into `rows`, in the order shown: death, disability and critical illness;
 * then ward and surgery; then what the person pays themselves (deductible, co-insurance); then the largest fixed amounts.
 * A projection, a "not covered" row, a row with no amount that is not "as charged", and a second row with the same
 * benefit name are never chosen. */
export function keyBenefits(rows: SummaryRow[]): number[] {
  const usable = rows.map((r, i) => ({ r, i })).filter(({ r }) =>
    r.figure.kind !== "projected" && !r.valueAt && r.pays !== "not_covered" && !isNotTaken(r.notInForce) && (r.figure.kind !== "none" || r.pays === "as_charged"));
  const tier = (r: SummaryRow) => (r.youPay ? 2 : LIFE.test(r.benefit) ? 0 : HOSPITAL.test(r.benefit) ? 1 : OWN_SHARE.test(r.benefit) ? 2 : 3);
  const ordered = usable.sort((a, b) => tier(a.r) - tier(b.r) || (tier(a.r) === 3 ? amountOf(b.r.figure) - amountOf(a.r.figure) : 0) || a.i - b.i);
  const asCharged = rows.filter((r) => r.pays === "as_charged").length * 2 > rows.length;
  const max = asCharged ? MAX_KEY_AS_CHARGED : MAX_KEY;
  const seen = new Set<string>(), out: number[] = [];
  for (const { r, i } of ordered) {
    const name = r.benefit.trim().toLowerCase().replace(/\s+/g, " ");
    if (seen.has(name)) continue;
    // A row with no fixed amount only leads when it is one of the named kinds above.
    if (tier(r) === 3 && amountOf(r.figure) === 0) continue;
    seen.add(name); out.push(i);
    if (out.length === max) break;
  }
  return out;
}

/** Every row of a cover, grouped by its section in the order the sections first appear; rows with no section last. */
export function bySection<T extends { section: string | null }>(rows: T[]): { section: string; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = r.section?.trim() || "";
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const named = [...groups].filter(([k]) => k).map(([section, rs]) => ({ section, rows: rs }));
  const rest = groups.get("");
  return rest ? [...named, { section: named.length ? "Other" : "Benefits", rows: rest }] : named;
}

/** The dollar signs Home and Premiums write for these (lib/format/currency.ts), so one amount never reads two ways (TE2 round 170). */
const DOLLARS: Record<string, string> = { SGD: "S$", USD: "US$", HKD: "HK$", AUD: "A$" };
/** As lib/benefit-table/assemble.ts writes an amount, with those signs (not imported from there: this module runs in the browser). */
export function money(n: number, currency: string | null): string {
  return `${currency ? DOLLARS[currency] ?? currency + " " : "$"}${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** What a cover card says in place of a sum it does not show, true to why: a line whose figures the page check could not
 * confirm prints a sum that is not checked (live 13 Nov: two riders said "Sum insured not printed" while the page prints
 * their sums); a premium-waiver rider prints the premium it waives, not a sum of its own; otherwise no sum is printed.
 * "[amount not checked]" is lib/documents/layout-check NOT_CHECKED, written out as this module runs in the browser. */
export function noSumText(cover: { cover: string; notionalSum?: number | null; currency?: string | null; inThousands?: true; fallingWords?: string | null; agedWords?: string | null; ageStep?: { age: number; percent: number } | null; paidPart?: { remaining: number; currency: string | null; other?: true } | null; source?: { excerpt?: string | null } | null }): string {
  const line = cover.source?.excerpt ?? "";
  if (line.includes("[amount not checked]")) return "Sum insured not checked against the page";
  if (cover.inThousands) return "Printed in thousands or millions: see the page";
  if (cover.fallingWords && cover.notionalSum != null) return `${money(cover.notionalSum, cover.currency ?? null)} printed, but it falls over time`;
  if (cover.agedWords && cover.ageStep && cover.notionalSum != null) return `${money(cover.notionalSum, cover.currency ?? null)} printed, but it pays ${cover.ageStep.percent}% from age ${cover.ageStep.age}`;
  if (cover.paidPart && cover.notionalSum != null) return `${money(cover.notionalSum, cover.currency ?? null)} printed, but ${cover.paidPart.other ? "part of it has been paid on a claim" : `${money(cover.paidPart.remaining, cover.paidPart.currency)} is left after a paid claim`}`;
  if (namesWaiverRider(cover.cover)) return "Waives premiums: no sum of its own";
  return "Sum insured not printed";
}
