/**
 * Whether a document prints that the policy itself lapsed, with no later reinstatement and no word that it is still in
 * force (TE2 round 37 #1 and #3). One rule for Premiums (the premium is left out of the total) and Coverage (the cover's
 * card says it may no longer be in force):
 * - printedStatus finds a lapse the document states ("This policy lapsed on 1 March 2026 due to non-payment");
 * - the sentence must say this/the/your policy lapsed on the date found, as a fact, not a condition ("If the policy
 *   lapsed…"), and its subject is the policy, plan, contract or cover, never a rider, benefit, supplementary or add-on ("Rider lapsed on 1 May 2026. The basic plan remains in force." is not the policy lapsing);
 * - no page may say the policy remains in force, and a reinstatement printed on or after the lapse date overrides it;
 * - in a file of several policies, the lapse is only the one lapseIsFor can tell it is, and no other.
 * Pure; no I/O.
 */
import { printedReinstatement, printedStatus } from "@/lib/chat/policy-status";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { printedDay } from "@/lib/benefit-table/dates";
import { printedDateMatches } from "@/lib/documents/evidence";

const POLICY_LAPSED = /\b(?:this|the|your)\s+(?:policy|plan|contract|cover(?:age)?)\s+(?:has\s+)?lapsed\b/i;
/** A schedule's status field for the policy itself: "Policy status: Lapsed", "Status of policy - Lapsed", "Plan status Lapsed"
 * (TE2 round 46: a junior plan printing "Policy status: Lapsed on 1 March 2026 for non-payment of premium." was counted on
 * Premiums and shown as live cover). Only the policy's, plan's, contract's or cover's own status; a rider's or benefit's
 * status field is not the policy lapsing. */
const STATUS_LAPSED = /(?:^|[\n.;]\s*)(?:(?:policy|plan|contract|cover(?:age)?)\s+status|status\s+of\s+(?:the\s+)?(?:policy|plan|contract|cover(?:age)?))\s*[:\-–]?\s*lapsed\b/i;
/** A form's bare "Status: Lapsed on <date>" (TE2 round 68 #1), with no word of whose status it is. It is the policy's only
 * when it starts its own line, it is the only bare status line the document prints (a list of riders each with a status
 * line is not the policy lapsing), and neither it nor any line above it on its page names a rider, benefit, supplementary
 * or add-on (Critic on PR 1139; a plan whose name ends "Benefit" fails closed). */
const BARE_STATUS = /^[ \t]*status\s*[:\-–]?\s*lapsed\b/i;
const BARE_STATUS_ANY = /^[ \t]*status\b\s*[:\-–]/gim;
const STILL_IN_FORCE = /\b(?:remains?|continues?|stays?|is\s+still)\s+in\s+force\b/i;
// Groups: 1 the policy number the sentence names, 2 the date it is in force from.
const IN_FORCE_AGAIN = /^(?:dear\s+[^,.:;!?\n]{1,60},\s*)?(?:we\s+have\s+received\s+your\s+(?:payment|premium)\s+and\s+)?(?:we(?:\s+are|['’]re)\s+(?:pleased|happy|glad|delighted|writing)\s+to\s+(?:confirm|advise|inform\s+you|let\s+you\s+know|tell\s+you)\s+(?:that\s+)?)?(?:cover\s+under\s+)?(?:this|the|your)\s+(?:policy|plan|contract)(?:\s+(?:(?:number|no\.?)\s*)?((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}))?\s+(?:is|has\s+been\s+put|was\s+put)\s+(?:(?:now|once\s+again|again)\s+(?:back\s+)?in\s+force|back\s+in\s+force|in\s+force\s+(?:again|once\s+more))(?:\s+(?:again|once\s+more))?(?:\s+(?:with\s+effect\s+)?from\s+(\d{1,2}[\s/.-]+[A-Za-z0-9]+[\s/.,-]+\d{2,4}))?(?:\s+and\s+(?:(?:your\s+)?cover\s+continues|all\s+(?:your\s+)?benefits\s+apply))?\s*\.?$/i;
/** A line that breaks off mid-sentence: what follows it on the next line is its clause, not a statement of its own. It ends
 * in a joining word, or ends with no stop after a word that denies or limits ("We cannot confirm", "This applies only where"). */
const BROKEN_OFF = /\b(?:that|if|when|once|until|unless|whether|where|before|after|and|or|to)\s*$|\b(?:cannot|can['’]t|unable|not|only|never|unless|if|where)\b[^.!?:]*$/i;
const LABELLED_NUMBER = /\b(?:policy|plan|contract)\s+(?:number|no\b\.?)\s*[:\-–]?\s*((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,})/gi;
/** "policy no. EX-1301", "Dear Mr. Tan": the stop after "no" or a title ends no sentence. */
const joinNo = (t: string) => t.replace(/\b(Mrs?|Ms|Mdm|Dr)\.\s+(?=[A-Z])/g, "$1 ").replace(/\b(policy|plan|contract)\s+no\.\s+(?=[A-Z0-9])/gi, "$1 no ");
/** The policy numbers a text labels, never by a sentence that says a policy is in force again (Critic on #1430). */
const numbersIn = (t: string) => [...t.split("\n").flatMap((l) => joinNo(l).split(/(?<=[.!?])\s+(?!\d)/)).filter((x) => !IN_FORCE_AGAIN.test(x.trim())).join("\n").matchAll(LABELLED_NUMBER)].map((m) => normalizedIdentifier(m[1]));
const OTHER_POLICY_ON = /^(?:(?:cover|benefits?|insurance|protection)\s+under\s+)?(?:(?:your|the|any|all|all\s+your)\s+other|another)\s+(?:policy|policies|plans?|contracts?)\b([^.;:!?]*?)\b(?:remains?|continues?|stays?|(?:is|are)\s+still)\s+in\s+force\.?$/i;
const OTHER_ON_MORE = /\b(?:this|your|the|its?|and|both|but|as|like|unlike|while|whereas|replac\w*|which|that)\b/i;
const IN_FORCE_STATUS = /(?:(?:policy|plan|contract|cover(?:age)?)\s+status\s*[:\-–]?\s*(?:in[\s-]?force|active|current)\b)|\(\s*in[\s-]?force\s*\)/i;
const RIDER_PART = /\b(?:riders?|supplementary|add-?on)\b/i;
const PART_OF_POLICY = /\b(?:riders?|benefits?|supplementary|add-?on)\b/i;
const PART_AFTER = /\b(?:in\s+respect\s+of|for|as\s+(?:regards|to)|only|in\s+relation\s+to)\s+(?:(?:the|its|your|this|any|each)\s+)?(?:(?!and\b)[\w'-]+\s+){0,3}?(?:riders?|benefits?|supplementary|add-?on)\b/i;
const CONDITIONAL = /\b(?:if|when|whenever|once|should|unless|in\s+the\s+event)\b/i;

/** The status a cover of such a document carries (TableRow.notInForce), as a schedule's status column would print it. */
export const LAPSED_STATUS = "Lapsed";

/** `page` and `pageText`: the page that prints the lapse sentence, for telling whose it is in a file of several policies
 * (lapseIsFor). */
/** The status a cover of such a document carries (TableRow.notInForce): the words its document prints, "lapsed on
 * 1 March 2026", so the card quotes what is printed. */
export const lapsedStatus = (lapse: PrintedLapse) => lapse.printed ? `lapsed on ${lapse.printed}` : "lapsed";

export type PrintedLapse = { date: string | null; printed: string | null; page: number | null; pageText: string };

/** A premium record or cover of the document: its policy number, the page it was read from and its product name. */
export type LapseItem = { number?: string | null; page?: number | null; product?: string | null };

/** Whether a number or name is printed on the page as a whole run, not inside a longer one ("EX-1" is not in "EX-10"). */
const printedOn = (text: string, value: string) => {
  const chars = normalizedIdentifier(value).split("");
  if (chars.length < 3) return false;
  return new RegExp(`(?<![A-Za-z0-9])${chars.map((c) => c.replace(/[^A-Z0-9]/gi, "")).join("[^A-Za-z0-9]*")}(?![A-Za-z0-9])`, "i").test(text);
};
const squash = (v: string | null | undefined) => (v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Whether a lapse found by printedPolicyLapse is this record's or cover's, among `all` of the document's own (TE2 #965,
 * whatever label a file prints its numbers under):
 * - one policy (every record or cover carries the same number, or one product with no number): it is;
 * - several numbers: only the one whose number, and no other of them, is printed on the lapse's page;
 * - several products and the numbers can't tell them apart: only the one read from the lapse's page (or whose product is
 *   printed there) when no other product is;
 * - otherwise whose it is is not known: nothing is said to have lapsed. */
export function lapseIsFor(lapse: PrintedLapse | null, item: LapseItem, all: LapseItem[] = []): boolean {
  if (!lapse) return false;
  const items = [item, ...all];
  const numbers = [...new Set(items.map((i) => normalizedIdentifier(i.number ?? "")).filter((n) => n.length >= 3))];
  const own = normalizedIdentifier(item.number ?? "");
  if (numbers.length >= 2) {
    const printed = numbers.filter((n) => printedOn(lapse.pageText, n));
    return !!own && printed.length === 1 && printed[0] === own;
  }
  if (numbers.length === 1 && items.every((i) => normalizedIdentifier(i.number ?? "") === numbers[0])) return true;
  const products = [...new Set(items.map((i) => squash(i.product)).filter(Boolean))];
  if (products.length <= 1) return true;
  const here = (i: LapseItem) => (lapse.page != null && i.page === lapse.page) || (!!i.product && squash(lapse.pageText).includes(squash(i.product)));
  const ownProduct = squash(item.product);
  return !!ownProduct && here(item) && !items.some((i) => squash(i.product) !== ownProduct && !!squash(i.product) && here(i));
}

/** A page's lines with a mid-sentence wrap joined (the next line starts in lower case), and a status label printed alone on its
 * line ("Policy Status" over "Lapsed on 1 March 2026", a form's label column) joined to the value on the next line. */
const STATUS_LABEL_LINE = /(^|\n)([ \t]*(?:(?:policy|plan|contract|cover(?:age)?)\s+status|status\s+of\s+(?:the\s+)?(?:policy|plan|contract|cover(?:age)?))[ \t]*[:\-–]?)[ \t]*\n(?=[ \t]*lapsed\b)/gi;
const joined = (text: string) => text.replace(STATUS_LABEL_LINE, "$1$2 ").replace(/\n(?=[ \t]*[a-z])/g, " ");

export function printedPolicyLapse(pages: { page: number; text: string }[]): PrintedLapse | null {
  if (!pages.length) return null;
  const status = printedStatus(pages, null, "9999-12-31");
  if (status.state !== "lapsed") return null;
  // The sentence that says the policy itself lapsed on the date printedStatus found ("This policy lapsed on 1 March
  // 2026"): its subject is this/the/your policy, plan, contract or cover, never a rider, benefit, supplementary or add-on,
  // and it is no condition of the terms ("If the policy lapsed on ... you must reapply"; Critic #965/#969). Lines are cut
  // apart, except a line wrapped mid-sentence (the next line starts in lower case), so a heading or benefit row above it
  // ("Inpatient Hospital Benefit") is never part of it.
  if (!status.printed) return null;
  const on = String.raw`\s+on\s+` + status.printed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, String.raw`\s+`);
  const said = new RegExp(`(?:${POLICY_LAPSED.source}|${STATUS_LAPSED.source})` + on, "i");
  const sentences = pages.flatMap((p) => joined(p.text).split(/\n|(?<=[.!?])\s+/));
  const bare = new RegExp(BARE_STATUS.source + on, "i");
  const stated = sentences.find((x) => said.test(x)) ?? bareStatusLine(pages, bare);
  // What lapsed is said before "lapsed", or after it as "in respect of / for / only" a rider or benefit; "...and all
  // benefits ceased" after it is the lapse's effect, not what lapsed (TE2 #965).
  if (!stated) return null;
  const which = said.test(stated) ? said : bare;
  const at = stated.search(which), before = stated.slice(0, at), after = stated.slice(at + stated.match(which)![0].length);
  if (PART_OF_POLICY.test(before) || PART_AFTER.test(after) || CONDITIONAL.test(before)) return null;
  // "Cover under your other policy HM-9900001 continues in force." is about another policy: it never takes this one's
  // lapse back (TE2 on #1403: a real lapse went unsaid). Only a whole sentence whose subject is the other policy and
  // that names nothing else; every other "in force" on the page counts as on main, wrapped lines included (Critic #1416).
  // The number the lapse is about: the one labelled nearest above its sentence, else the only one labelled. The sentence
  // that says it is in force again never vouches for its own number (Critic on #1430).
  const lapsePage = pages.map((p) => joined(p.text)).find((t) => t.includes(stated)), above = lapsePage ? numbersIn(lapsePage.slice(0, lapsePage.indexOf(stated))) : [];
  const all = [...new Set(pages.flatMap((p) => numbersIn(joined(p.text))))];
  const lapsedNumber = above.at(-1) ?? (all.length === 1 ? all[0] : null);
  const lapsedOnPage = pages.findIndex((p) => which.test(joined(p.text)));
  const stillOn = (text: string, page: number) => {
    const kept = joinNo(text.replace(/\n(?=[ \t]*[a-z])/g, " ")).split(/(?<=[.!?])[ \t]+|\n+/).filter((x) => { const m = x.trim().match(OTHER_POLICY_ON); return !(m && !OTHER_ON_MORE.test(m[1])); });
    // "This policy is in force again." / "Your policy is back in force." / "The policy is now in force." after the lapse
    // sentence takes it back too (TE2 on #1416). Only that whole sentence, about this policy, with nothing else in it: a
    // negative subject, another person's policy, a limit, a condition or an old fact all leave the lapse (Critic on #1426).
    // A date it is in force from must be read and not before the lapse, a policy number it names must not differ from the
    // ones the document labels, and a line that finishes the one above it is no sentence of its own (Critic LOWs on #1426).
    return STILL_IN_FORCE.test(kept.join("\n")) || kept.some((x, i) => {
      const m = x.trim().match(IN_FORCE_AGAIN);
      if (!m || (i > 0 && (BROKEN_OFF.test(kept[i - 1]) || /[:,]\s*$/.test(kept[i - 1])))) return false;
      // A welcome letter's undated "Your policy is now in force." before the lapse is an old fact (Critic on #1446); "back" or
      // "again" in force says there was a lapse, wherever it stands.
      if (!m[2] && !/\b(?:back|again|once\s+more)\b/i.test(x) && lapsedOnPage >= 0 && (page < lapsedOnPage || (page === lapsedOnPage && i < kept.findIndex((k) => which.test(k))))) return false;
      if (m[2]) { const from = printedDay(m[2].replace(/\s+/g, " ")), lapsed = printedDay(status.date); if (from == null || lapsed == null || from < lapsed) return false; }
      return !m[1] || !all.length || normalizedIdentifier(m[1]) === lapsedNumber;
    });
  };
  if (pages.some((p, i) => stillOn(p.text, i))) return null;
  const back = printedReinstatement(pages);
  if (back && status.date && back.iso >= status.date) return null;
  const home = pages.find((p) => said.test(joined(p.text))) ?? pages.find((p) => joined(p.text).split("\n").some((l) => which.test(l)));
  return { date: status.date, printed: status.printed, page: home?.page ?? status.page, pageText: home?.text ?? "" };
}

/** The document's one bare "Status: Lapsed on <date>" line, when it is the policy's (BARE_STATUS); otherwise null. */
function bareStatusLine(pages: { page: number; text: string }[], bare: RegExp): string | undefined {
  const all = pages.flatMap((p) => joined(p.text).match(BARE_STATUS_ANY) ?? []);
  if (all.length !== 1) return undefined;
  // The document also prints the policy's own status as in force ("Policy status: In force", "Basic plan: X (in force)"):
  // the bare status line is a part's (Critic on PR 1146).
  if (pages.some((p) => IN_FORCE_STATUS.test(p.text))) return undefined;
  for (const p of pages) {
    const lines = joined(p.text).split("\n");
    const i = lines.findIndex((l) => bare.test(l));
    if (i < 0) continue;
    // Every line above it on its page, blank lines included (a rider's heading over a blank line is still its heading),
    // and the status line's own words ("(rider premium not paid)"): any rider, benefit, supplementary or add-on refuses it.
    // The policy's own benefit rows above it ("Benefit limit: RM 50,000", "Sum assured (death benefit): RM 200,000") are
    // its schedule, not a part's status (TE2 on PR 1139). "Benefit" still refuses it in its own block (back to the blank line
    // above), unless that line is a "label: figure" row, and as the nearest heading above it past any figure rows
    // ("Hospital Income Benefit" over "Daily benefit RM200"; Critic on PR 1146). A rider, supplementary or add-on anywhere
    // above refuses it.
    const above = lines.slice(0, i);
    const blockStart = above.map((l) => !l.trim()).lastIndexOf(true) + 1;
    // Excused: a "label: figure" row, the policy's own name under its label ("Plan: Family Benefit Plan"), and the
    // policy's own benefits table heading ("Benefits", "Schedule of benefits"; TE2 on PR 1146).
    const labelFigure = (l: string) => /:[^:]*\d/.test(l) || /^\s*(?:plan|product|policy|contract)(?:\s+name)?\s*[:\-–]/i.test(l)
      || /^\s*(?:(?:schedule|table|summary)\s+of\s+)?benefits?(?:\s+(?:schedule|table|summary))?\s*:?\s*$/i.test(l);
    // Figure rows are passed over; the policy's own number line ("Policy no. SH-7781") is a heading of the policy's.
    const heading = [...above].reverse().find((l) => l.trim() && (!/\d/.test(l) || /\b(?:policy|plan|contract|certificate)\s+(?:no|number)\b/i.test(l)));
    if (PART_OF_POLICY.test(lines[i]) || above.some((l) => RIDER_PART.test(l))
      || above.slice(blockStart).some((l) => PART_OF_POLICY.test(l) && !labelFigure(l))
      || (!!heading && PART_OF_POLICY.test(heading) && !labelFigure(heading))) return undefined;
    return lines[i];
  }
  return undefined;
}


/** A policy whose own document prints that its premiums have ended now: "Policy is now fully paid-up", "Status: Paid-up",
 * "no further premiums are due", "premium-paying term ended 3rd March 2014" (TE2 round 89 #1: a 1976 whole-life policy
 * printing that it is fully paid-up still counted S$186.50 a year). A sentence of the terms ("Once premiums are completed,
 * no further premiums are payable", "if the policy becomes paid-up") is no such fact, and nor is a rider's or a benefit's
 * premium ending; a page printing a premium still due ("next premium due") takes it back. Returns the page that says it,
 * for telling whose it is in a file of several policies (lapseIsFor). Pure. */
// "Paid up" is also "paid up to" a limit ("a non-panel specialist is paid up to the MOH fee benchmark"): never followed by
// such a word or a figure.
const NOT_PAID_UP_TAIL = String.raw`(?!\s*(?:(?:to|until|till|for|by|in|at|on|with|within|as|from|under)(?![\w-])|[$\d]|S\$))`;
// Each form, and whether the policy must be its subject: "is paid up" of a payment, an account or an instalment is that
// payment made ("Thank you. Your premium is paid up.", "Instalment 3 of 12 is now fully paid up"; Critic, PR 1230).
const PAID_UP_FORMS: { re: RegExp; policySubject?: boolean; noAmount?: boolean }[] = [
  { re: new RegExp(String.raw`\b(?:is|now|has\s+become|became)\s+(?:now\s+)?(?:a\s+)?(?:fully\s+)?paid[- ]up` + NOT_PAID_UP_TAIL, "i"), policySubject: true },
  { re: new RegExp(String.raw`\bstatus\s*:?\s*(?:fully\s+paid(?:[- ]up)?|paid[- ]up)` + NOT_PAID_UP_TAIL, "i") },
  { re: new RegExp(String.raw`\bpremiums?\s+(?:have\s+been|were|has\s+been|was)\s+(?:fully\s+)?paid[- ]up` + NOT_PAID_UP_TAIL, "i") },
  { re: new RegExp(String.raw`\bpaid[- ]up\s+since\b`, "i") },
  { re: /\bno\s+(?:further\s+)?premiums?\s+(?:is|are)\s+(?:now\s+)?(?:due|payable|required)\b/i },
  { re: /\bpremiums?\s*:\s*nil\b/i },
  { re: /\bpremium[- ](?:paying\s+)?(?:term|period)\s+(?:has\s+)?ended\b/i },
  // A whole line or sentence, of all its premiums: "Premiums: fully paid", "All premiums are fully paid." (TE2 round 165 #5),
  // "Premiums: fully paid since 1 June 2009" (round 191 #3).
  // It may be only this year's that is paid (maybeOnePeriodPaid): then the premium stays counted.
  { re: /^\s*(?:all\s+)?(?:(?:the|your)\s+)?premiums\s*(?::|are|have\s+(?:now\s+)?(?:all\s+)?been|were)?\s*(?:now\s+|all\s+)?(?:fully\s+paid(?:[- ]up)?|paid\s+in\s+full)(?:\s+since\s+(?:(?:\d{1,2}(?:st|nd|rd|th)?[ /.-]+)?(?:\d{1,2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\.?)[ ,/.-]+(?:\d{1,2},?\s+)?)?(?<since>(?:19|20)\d{2}))?\s*\.?\s*$/i, noAmount: true },
  { re: /\bpremium(?:s|\s+payments)\s+(?:were\s+|have\s+)?(?:ceased|ended|stopped)\b/i },
];
const PAYING = /\b(?:premiums?|contributions?|instal(?:l)?ments?|payments?|(?:amount|total)\s+(?:paid|due|payable|received))\b/i;
const PERIOD_PAPER = /\b(?:receipts?|statement|tax\s+year|policy\s+year|period\s+of\s+(?:insurance|cover)|(?:insurance|cover|policy|billing)\s+period|premium\s+(?:frequency|mode)|(?:payment|billing)\s+(?:mode|frequency|method)|for\s+your\s+payment|renewal\s+(?:date|notice)|renew(?:s|able|ed))\b|^\s*period\b/im;
const EVERY_SO_OFTEN = /\d\s*(?:(?:\/|per|a|each|every)\s*(?:year|annum|month|quarter|half[- ]year)|yearly|annually|monthly|quarterly|half[- ]yearly)\b/i;
/** Whether "Premiums: fully paid" may be only this year's or month's: a figure stands with a premium or a payment, on its
 * line or in the rows under its heading ("Premium (S$)	420", "Benefit	Premium" over "Death	S$420"), a figure is paid every
 * so often and is no benefit, the paper is about one period, or the words stand under a rider. */
function maybeOnePeriodPaid(pages: { text: string }[], form: RegExp): boolean {
  return pages.some(({ text }) => {
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    // A term or an age is no figure of a premium ("Premium term: 20 years").
    const figure = (l: string) => /\d/.test(withoutDates(l).replace(/\b\d+[\s-]*(?:years?|yrs?)\b|\bage\s*:?\s*\d+/gi, " "));
    return PERIOD_PAPER.test(text) || lines.some((l, i) => {
      if (l.split(/(?<=[.!?;])\s+/).some((x) => form.test(x))) return lines.slice(Math.max(0, i - 2), i).some((x) => /\b(?:riders?|supplementary|add-?on|waiver)\b/i.test(x));
      if (EVERY_SO_OFTEN.test(l) && !/\b(?:benefits?|income|payouts?|pays?|cash|allowance|assured|insured)\b/i.test(l)) return true;
      return PAYING.test(l) && ((/\bdue\b/i.test(l) && /\d/.test(l)) || figure(l) || (!/\d/.test(l) && lines.slice(i + 1, i + 4).some(figure)));
    });
  });
}
const POLICY_SUBJECT = /\b(?:policy|plan|contract|cover(?:age)?|assurance|insurance|it|this)\b/i;
const PAYMENT_SUBJECT = /\b(?:payments?|accounts?|instal(?:l)?ments?|amounts?|bills?|fees?|invoices?|balances?|receipts?|loans?|arrears)\b/i;
const NOT_A_FACT = /\b(?:if|when|whenever|once|after|upon|until|unless|provided|will|would|may|can|could|should|option|request|elect\w*|during|while|whilst)\b/i;
// A premium still to pay takes it back: one due ("Next premium due", "Amount due: S$96.00", never "Amount due: S$0.00"), or
// one that goes on for a rider or a benefit ("Rider premium of S$120 a year continues", "Rider ADB premium: S$96.00 a year";
// Critic, PR 1230: the whole document's premiums, the rider's too, were left out).
const STILL_DUE = new RegExp([
  String.raw`\bnext\s+premium\s+(?:is\s+)?due\b`, String.raw`\bpremium\s+due\s+(?:date|on)\b`,
  String.raw`\bamount\s+due\b(?!\s*:?\s*(?:S\$|\$|SGD)?\s*0(?:\.0+)?(?![\d.,]))`,
  String.raw`\bpremiums?\b[^\n.]{0,40}\b(?:continues?|remains?)\b`, String.raw`\bcontinues?\s+to\s+be\s+(?:payable|due|paid)\b`,
  String.raw`\b(?:riders?|supplementary|add-?on)\b[^\n.]{0,60}\bpremium\b[^\n.]{0,30}(?:S\$|\$|\b\d[\d,]*\.\d{2}\b)`,
].join("|"), "i");
// A premium end printed with its date (TE2 round 95 #1: "Premiums payable until 15 June 2021 (age 60)", "Paid-up date: 15
// June 2021", "Premiums payable until the policy anniversary on 1 May 2025"): once that day is past, no premium is due now.
// The date is the first one printed within 60 characters after the words; a premium term with no date says nothing here.
// Only "payable until" says when premiums stop: "paid until" / "paid up to" / "due until" is a paid-to date, after which a
// premium is due again (Critic on PR 1230: a premium still owed was hidden). Two premium ends in one sentence ("payable
// until 15/06/2021 : ... payable until age 65") say nothing.
const PREMIUM_END_DATED = /\b(?:premiums?(?:\s+(?:payments?|term|paying\s+term|payment\s+term))?\s*:?\s*(?:is\s+|are\s+)?payable\s+(?:until|till|up\s+to)|premiums?(?:\s+(?:payments?|term|paying\s+term|payment\s+term))?\s+(?:ends?|ended|stops?|stopped|ceases?|ceased)(?:\s+on)?|(?:premium\s+)?paid[- ]up\s+date\s*:?|premium\s+(?:end|cessation|expiry)\s+date\s*:?)/i;
function premiumEndedOn(sentence: string, today: number): boolean {
  const m = PREMIUM_END_DATED.exec(sentence);
  if (!m) return false;
  const rest = sentence.slice(m.index + m[0].length);
  if (PREMIUM_END_DATED.test(rest) || /\bpayable\s+(?:until|till|up\s+to|to\s+age)\b/i.test(rest)) return false;
  const after = sentence.slice(m.index + m[0].length, m.index + m[0].length + 60);
  const first = printedDateMatches(after)[0];
  if (!first) return false;
  const day = Date.parse(first.iso + "T00:00:00Z");
  return Number.isFinite(day) && day < today;
}
const withoutDates = (text: string) => { let out = text; for (const d of printedDateMatches(text).reverse()) out = out.slice(0, d.index) + " " + out.slice(d.index + d.length); return out; };
const DATED_NOT_A_FACT = /\b(?:if|when|whenever|once|unless|provided|will|would|may|can|could|should|option|request|elect\w*|during|while|whilst)\b/i;
export function printedPaidUp(pages: { page: number; text: string }[], today: number = Date.now()): PrintedLapse | null {
  if (pages.some((p) => STILL_DUE.test(p.text))) return null;
  for (const p of pages) {
    for (const sentence of p.text.replace(/[^\S\n]+/g, " ").split(/\n|(?<=[.!?;])\s+/)) {
      // A printed date's month is never a word of the sentence ("1 May 2025" is no "may").
      const words = withoutDates(sentence);
      const dated = PREMIUM_END_DATED.exec(sentence);
      if (dated && premiumEndedOn(sentence, today) && !DATED_NOT_A_FACT.test(words) && !PART_OF_POLICY.test(sentence.slice(0, dated.index))
        && !PART_AFTER.test(sentence.slice(dated.index)) && !PAYMENT_SUBJECT.test(sentence.slice(0, dated.index).trim().split(/\s+/).slice(-4).join(" ")))
        return { date: null, printed: null, page: p.page, pageText: p.text };
      for (const form of PAID_UP_FORMS) {
        const m = form.re.exec(sentence);
        // Since this year or last: it may be only the latest yearly premium that is paid, so it stays counted (Critic).
        if (m?.groups?.since && Number(m.groups.since) >= new Date().getFullYear() - 1) continue;
        if (!m || (form.noAmount && maybeOnePeriodPaid(pages, form.re))) continue;
        const before = sentence.slice(0, m.index), near = before.trim().split(/\s+/).slice(-4).join(" ");
        if (NOT_A_FACT.test(words) || PART_OF_POLICY.test(before) || PART_AFTER.test(sentence.slice(m.index + m[0].length))) continue;
        if (PAYMENT_SUBJECT.test(near) || (form.policySubject && !POLICY_SUBJECT.test(near))) continue;
        // One year's or month's premium paid ("Your policy premium for 2026 is now fully paid-up") is a payment, not a paid-up policy.
        if (/\bpremiums?\s+for\s+(?:\d{4}\b|the\s+(?:current\s+)?(?:year|month|quarter|period))/i.test(before)) continue;
        return { date: null, printed: null, page: p.page, pageText: p.text };
      }
    }
  }
  return null;
}

/** The age the policy's own premiums stop at, as printed ("PREMIUMS PAYABLE TO AGE 65", "Premium term: to age 65",
 * "Premiums cease at age 65"; TE2 round 120 #2: a 1977 whole life policy of a 90-year-old still counted S$286.50 a year).
 * Only one age, printed for the policy itself: a rider's or a benefit's premium age, a conditional sentence ("if you elect
 * premiums payable to age 65"), a premium still due, or two different ages say nothing. Whose age it is, and whether it has
 * passed, is the caller's to tell from the people the document covers. Pure. */
// The age may be said by the policy anniversary after it or by the birthday ("payable until the policy anniversary after
// age 67", "...following your 67th birthday", "Premium payment ends when the life assured reaches age 67"; TE2 round 149: a
// 78-year-old's stopped premium was still counted). The caller counts it passed only once the person is older than that age,
// by when that anniversary has come.
// The premium's own figure and how often may stand between ("Premium: S$38.20 per month, payable until age 67"; TE2 round
// 147 #1): one money figure with at most a frequency, nothing else.
const PREMIUM_AGE_END = /\bpremiums?(?:\s+(?:payments?|term|paying\s+term|payment\s+term|period))?\s*:?\s*(?:(?:of\s+)?(?:[A-Z]{0,3}\$|RM|SGD|MYR|USD|GBP|EUR|AUD|HKD|\u00a3|\u20ac)\s?\d[\d,]*(?:\.\d{1,2})?(?:\s*(?:\/|per|a|each|every)\s*(?:month|year|annum|quarter|half[- ]year)|\s+(?:monthly|yearly|annually|quarterly|half[- ]yearly))?\s*[,;(\-\u2013]?\s*)?(?:(?:are|is)\s+)?(?:(?:payable|paid|due)\s+)?(?:(?:up\s+)?to|until|till|up\s+to|ceas(?:e|es|ing)\s+at|end(?:s|ing)?\s+at|stop(?:s|ping)?\s+at|(?:ceas(?:e|es)|ends?|stops?)\s+when\s+(?:the\s+)?(?:life\s+assured|insured(?:\s+person)?|you)\s+(?:reach(?:es)?|attains?|turns?))\s+(?:the\s+)?(?:policy\s+anniversary\s+(?:immediately\s+|next\s+)?(?:on\s+or\s+)?(?:after|following|nearest(?:\s+to)?)\s+)?(?:the\s+)?(?:(?:life\s+assured|insured)['’]s\s+|your\s+)?(?:age\s+(\d{2,3})\b|(\d{2,3})(?:st|nd|rd|th)\s+birthday\b)/i;
const GOES_ON = /\b(?:then|thereafter|after\s+(?:which|that)|afterwards|from\s+then|reduc\w*|increas\w*|ris(?:e|es|ing)|renew\w*|revis\w*|review\w*|new\s+(?:premium|rate)|rate)\b|(?:[A-Z]{0,3}\$|RM|\u00a3|\u20ac)\s?\d/i;
const PREMIUM_AFTER = /\b(?:from\s+then|thereafter|after\s+(?:which|that)|afterwards|from\s+that\s+(?:date|age|anniversary|birthday))\b/i;
const AGE_BY_EVENT = /\banniversary\b|\bbirthday\b|\bwhen\b/i;
const AGE_TAIL = /^\s*(?:\(?inclusive\)?)?\s*(?:,?\s*or\s+(?:dies|(?:on|upon|until)\s+(?:earlier\s+)?death)(?:\s*,?\s*whichever\s+(?:is|comes|occurs|happens)\s+(?:the\s+)?(?:earlier|first|sooner))?)?\s*[.;]?\s*$/i;
const STAGED_PREMIUM = /\b(?:guaranteed|level|initial|first|introductory|starting|early|reduced|discounted|step\w*)\b/i;
const PREMIUM_DUE = /\bpremiums?\s+(?:is\s+|are\s+)?due\b(?!\s+(?:until|till|up\s+to|to\s+age))/i;
const ANY_AGE = /\bage\s+(\d{2,3})\b|\b(\d{2,3})(?:st|nd|rd|th)\s+birthday\b/gi;
// The same fact in plain words, as a whole line or sentence of its own: "You stop paying premiums when you turn 67.", "No
// premiums are payable after age 67.", "Premium cessation age: 67". Read as "Premiums stop at age 67"; anything more in the
// sentence ("... if you are disabled", "... of the rider") leaves it unread.
const PLAIN_AGE_END = new RegExp(String.raw`^(?:` + [
  String.raw`(?:your\s+)?premiums?(?:\s+payments?)?\s+(?:stops?|ends?|ceases?)\s+when\s+you\s+(?:turn|reach)`,
  String.raw`you\s+(?:will\s+)?(?:stop\s+paying\s+(?:your\s+)?premiums\s+(?:when\s+you\s+(?:turn|reach)|at)|pay\s+(?:your\s+)?premiums\s+(?:until|till|up\s+to)(?:\s+you\s+(?:turn|reach))?)`,
  String.raw`no\s+(?:more\s+|further\s+)?premiums?\s+(?:(?:is|are)\s+)?(?:(?:payable|due|required)\s+)?(?:after|from)`,
  String.raw`premiums?\s+(?:(?:is|are)\s+)?payable\s+up\s+to\s+and\s+including`,
  String.raw`premium\s+cessation\s+age\s*:?`, String.raw`premiums?\s+payable\s+(?:up\s+)?to\s+age\s*:`,
].join("|") + String.raw`)(?:\s+age|(?<=turn|reach|age|:))\s+(\d{2,3})\s*\.?$`, "i");
const PART_HEADING = /\b(?:riders?|supplement(?:ary)?s?|add-?ons?|waiver\s+of\s+premium|child(?:ren)?|spouse|dependa?nts?|optional|example)\b/i;
/** The nearest heading above names a rider, a supplement or another life: a short line with no figure and no full stop, a
 * "label: value" row passed over unless it names the part or the plan. */
function partHeadingAbove(above: string[]): boolean {
  const heading = [...above].reverse().map((l) => l.trim()).find((l) => l && l.length <= 60 && !/\d/.test(l) && !/[.,;]$/.test(l) && (!/:\s*\S/.test(l) || PART_HEADING.test(l) || /^(?:plan|product|policy|contract)\b/i.test(l)));
  return !!heading && PART_HEADING.test(heading);
}
const CONDITION_ABOVE = /^\s*(?:for|if|when|once|unless|where|should|provided)\b[^.!?]*$|[,:]\s*$/i; // "For Plan B," opens the sentence below it too
const SAID_OF_IT = /^(?:this|these|it)\b/i;
// For every wording: a rider's own section ("Critical Illness Rider" alone on a line that opens a section) and a condition
// opened on the line above ("If you become totally disabled,") say whose or when; that age is passed over, and the policy's
// own line elsewhere still counts (TE2 and Critic on #1446: a premium still due left the total). Only what is unmistakable:
// "Riders: None", a rider named in a list under the plan, or a plan "with Critical Illness Rider" is no such heading.
const RIDER_HEADING = /^(?!.*\b(?:plan|policy|with|including|and|no|nil|none|without|excluding)\b)[A-Za-z][A-Za-z\s'\u2019()/&-]{0,50}\b(?:rider|supplement)\s*:?$/i;
const CONDITION_OPENED = /^\s*if\s+you\s+(?:become|choose|elect|opt|select|are\s+(?:totally|permanently|disabled))\b[^.!?]*,\s*$/i;
/** A blank line, or a row naming the plan, the policy, its main benefit or a total, closes the rider's section. */
const CLOSES_SECTION = /^$|\b(?:plan|policy|product|contract|basic|base|all|main\s+benefit|total|life\s+(?:assured|insured)|policyholder)\b/i;
function underRiderHeading(above: string[]): boolean {
  for (let i = above.length - 1; i >= 0; i--) {
    const line = above[i].trim();
    if (CLOSES_SECTION.test(line)) return false;
    if (/\d/.test(line) || /:\s*\S/.test(line)) continue; // the section's own rows ("Sum assured: S$50,000")
    // It opens a section only at the top of the page or after a blank line: else it may be named in a list.
    return RIDER_HEADING.test(line) && !(above[i - 1] ?? "").trim();
  }
  return false;
}
// Under a rider's or a child's heading, finishing a condition on the line above, or with a next sentence about it ("This
// applies only to the rider."), the age may not be the policy's own: left unread, as before (Critic on #1446). The older
// wordings below are read as they were.
const plainAgeEnds = (text: string) => { const lines = text.split("\n"); return lines.map((line, at) => {
  const parts = line.split(/(?<=[.!?;])\s+/).map((x) => x.trim()), above = lines.slice(0, at);
  if (partHeadingAbove(above) || CONDITION_ABOVE.test(above.filter((l) => l.trim()).at(-1) ?? "")) return line;
  return parts.map((x, i) => SAID_OF_IT.test(parts[i + 1] ?? (lines[at + 1] ?? "").trim()) ? x : x.replace(PLAIN_AGE_END, "Premiums stop at age $1.")).join(" ");
}).join("\n"); };
/** How many years the policy's own premiums are paid for, as printed: "Premiums are payable for 30 years.", "Premium payment term: 10
 * years" (TE2 round 201 #1: a 1988 policy's premiums, over since 2018, still counted S$620 a year). A whole sentence of its own,
 * one number on the document, no rider's, no condition, no renewal (a renewable term is paid again) and no premium still due.
 * Whether they are over is the caller's to tell from the policy's start. Pure. */
const PREMIUM_YEARS = /^(?:your\s+|the\s+|all\s+)?(?:(?:regular|annual|yearly|monthly|level)\s+)?premiums?\s*(?:(?:is\s+|are\s+)?(?:only\s+)?(?:payable|to\s+be\s+paid|are\s+paid)\s+(?:only\s+)?(?:for|over)\s+(?:a\s+(?:period|term)\s+of\s+)?|(?:pay(?:ing|ment)\s+)?(?:term|period)\s*:?\s*|payable\s*:\s*)(?:the\s+first\s+)?(\d{1,2})\s+(?:policy\s+)?years?(?:\s+from\s+the\s+(?:policy\s+)?(?:start|commencement|inception)(?:\s+date)?)?\s*\.?$|^you\s+pay\s+(?:your\s+|the\s+)?premiums?\s+for\s+(?:the\s+first\s+)?(\d{1,2})\s+years?\s*\.?$/i;
const OTHER_PREMIUM_YEARS = /\bpremiums?\b[^.\n]{0,60}?\b(\d{1,2})\s+(?:policy\s+)?years?\b/gi;
/** Another premium that goes on, for life, until a year or an age, or for a rider or an increase: which premium the total counts is
 * then not known (TE2 on round 201). */
const PREMIUM_GOES_ON = /\b(?:for\s+(?:life|the\s+(?:whole|rest)|as\s+long)|(?:life|whole)[\s-]?(?:time|long)|throughout|until|till|up\s+to|to\s+age|ages?\s+\d|while|as\s+long\s+as|continu\w*|still|remain\w*|increase\w*|riders?|supplementary|add-?\s?ons?|(?:in|from|since|after)\s+(?:\d{1,2}\s+\p{L}+\s+)?\d{4})\b/iu;
/** The paper shows a premium that is still being paid or owed, though it prints no "next premium due": it stays counted. */
const STILL_PAID = /\bnext\s+(?:payment|deduction|instal(?:l)?ment|collection|premium)\b|\bpremium\s+(?:notice|reminder)\b|\bpremiums?\b[^.\n]{0,40}\b(?:collected|deducted|outstanding|unpaid|overdue|owing|owed|arrears|paid\s+(?:up\s+)?to(?!\s+date\b))\b|\b(?:outstanding|unpaid|overdue|missed)\s+premiums?\b|\bpremium[\s-]+paying\b(?!\s+(?:period|term))|\bpremium\s+status\s*:?\s*(?:paying|active|current)\b/i;
/** More than one premium figure ("Critical Illness premium S$200" beside the policy's own): whose years are over is not known. */
function severalPremiums(pages: { text: string }[]): boolean {
  const sums = new Set(pages.flatMap((p) => p.text.split(/\n|(?<=[.!?;])\s+/)).filter((l) => /\bpremiums?\b/i.test(l)).flatMap((l) => [...l.matchAll(/(?:\p{Sc}|\b(?:RM|[A-Z]{3}))\s?(\d[\d,]*(?:\.\d{1,2})?)/gu)].map((m) => Number(m[1].replace(/,/g, "")))));
  return sums.size > 1;
}
export function premiumYears(pages: { page: number; text: string }[]): number | null {
  if (pages.some((p) => STILL_PAID.test(p.text)) || severalPremiums(pages)) return null;
  if (pages.some((p) => STILL_DUE.test(p.text) || PREMIUM_DUE.test(p.text) || /\brenew(?:able|ed|al|s)?\b/i.test(p.text))) return null;
  const years = new Set<number>(), said = new Set<number>();
  // A sentence that wraps is read whole; the one that gives the years is not another premium.
  if (pages.some((p) => p.text.replace(/\s*\n\s*(?=[\p{Ll}\d(])/gu, " ").split(/\n|(?<=[.!?;])\s+/).some((s) => /\bpremiums?\b/i.test(s) && !PREMIUM_YEARS.test(s.replace(/\s+/g, " ").trim()) && PREMIUM_GOES_ON.test(s)))) return null;
  for (const p of pages) {
    const lines = p.text.replace(/[^\S\n]+/g, " ").split("\n").map((l) => l.trim());
    for (const [at, line] of lines.entries()) for (const [k, sentence] of line.split(/(?<=[.!?;])\s+/).entries()) {
      for (const m of sentence.matchAll(OTHER_PREMIUM_YEARS)) said.add(Number(m[1]));
      const m = PREMIUM_YEARS.exec(sentence), next = line.split(/(?<=[.!?;])\s+/)[k + 1] ?? lines[at + 1] ?? "", above = lines.slice(0, at);
      if (!m) continue;
      if (partHeadingAbove(above) || underRiderHeading(above) || CONDITION_ABOVE.test(above.filter(Boolean).at(-1) ?? "") || SAID_OF_IT.test(next) || /^(?:however|then|after|thereafter|but|or|unless|if|and)\b/i.test(next)) return null;
      const n = Number(m[1] ?? m[2]);
      // "Premium term: 1 year" is a yearly plan's own period, paid again each year.
      if (n >= 2 && n <= 60) years.add(n);
    }
  }
  return years.size === 1 && [...said].every((n) => years.has(n)) ? [...years][0] : null;
}
/** Those years are over: a month past the last of them, counted from the policy's printed start (ISO). Pure. */
export function premiumYearsOver(years: number | null, start: string | null, today: number): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(start ?? "");
  return years != null && !!m && Date.UTC(Number(m[1]) + years, Number(m[2]), Number(m[3])) / 86_400_000 <= today;
}
export function premiumAgeEnd(printed: { page: number; text: string }[]): number | null {
  const pages = printed.map((p) => ({ page: p.page, text: plainAgeEnds(p.text) }));
  if (pages.some((p) => STILL_DUE.test(p.text))) return null;
  const ages = new Set<number>();
  for (const p of pages) {
    const lines = p.text.replace(/[^\S\n]+/g, " ").split("\n");
    for (const [at, line] of lines.entries()) for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
      const m = PREMIUM_AGE_END.exec(sentence);
      if (!m) continue;
      if ((underRiderHeading(lines.slice(0, at)) && !/\b(?:policy|plan|all)\b/i.test(sentence)) || CONDITION_OPENED.test(lines.slice(0, at).filter((l) => l.trim()).at(-1) ?? "")) continue;
      // With the premium's figure in between, only the explicit "payable/paid/due until age N" is an end: a bare "S$X per
      // month until age 40" is a rate band of a premium that goes on ("then S$60.00", "to age 55", "(age band 26-30)").
      // Nothing may follow on its line that continues it: another figure or age, "then", "thereafter", "and", a band, a
      // rise or a renewal; and it is no spouse's, child's or dependant's premium (Critic on #1364).
      if (/\d/.test(m[0].replace(/\d{2,3}(?:(?:st|nd|rd|th)\s+birthday)?$/i, ""))) {
        const rest = line.slice(line.indexOf(sentence) + m.index + m[0].length);
        if (!/\b(?:payable|paid|due)\s+(?:(?:up\s+)?to|until|till)\b/i.test(m[0])) continue;
        if (/\d|\b(?:then|thereafter|after\s+which|afterwards|from\s+age|and|band|next|increas\w*|ris(?:e|es|ing)|renew\w*|step\w*)\b/i.test(rest)) return null;
        if (/\b(?:spouse|wife|husband|partner|child(?:ren)?|dependa?nts?|son|daughter)(?:'s|’s)?\b/i.test(line)) return null;
      }
      // Said by an anniversary, a birthday or "ends when ... reaches": the age must end the sentence, bar "or dies / on death,
      // whichever is earlier" or "inclusive". Anything else after it may say a premium goes on ("then at the renewal rate",
      // "after which a higher premium applies", "or for 20 years, whichever is later"), and so may "level / initial / first"
      // premiums before it (Critic on #1419).
      // On any wording, what follows the age in its sentence may say the premium carries on at another amount ("until age
      // 67, then S$20.00 a month", "and reduce to S$20.00 a month thereafter"; TE2 on #1419): that is no end.
      // Read up to the next full stop, through any semicolon, colon or dash: more words after one of those say something
      // else about the premium ("until age 67; a renewal premium then applies"; Critic on #1419).
      const toStop = line.slice(line.indexOf(sentence) + m.index + m[0].length).split(/[.!?](?:\s|$)/)[0];
      if (GOES_ON.test(toStop) || /(?:[;:]|\s[-\u2013\u2014])\s*\w/.test(toStop) || STAGED_PREMIUM.test(sentence.slice(0, m.index))) return null;
      if (AGE_BY_EVENT.test(m[0]) && !AGE_TAIL.test(sentence.slice(m.index + m[0].length))) return null;
      if (DATED_NOT_A_FACT.test(sentence.slice(0, m.index) + " " + sentence.slice(m.index + m[0].length)) || PART_OF_POLICY.test(sentence.slice(0, m.index)) || PART_AFTER.test(sentence.slice(m.index))) return null;
      const n = Number(m[1] ?? m[2]);
      if (n >= 18 && n <= 120) ages.add(n);
    }
  }
  if (ages.size !== 1) return null;
  const [age] = ages;
  // Any other age printed for a premium ("Premium for the Policyholder payable until age 70", "then S$900 until age 99"), or
  // a premium printed as due ("Premium due: S$300 on 01/05/2026"), says the premiums may not have stopped (Critic on PR 1300).
  for (const p of pages) {
    if (PREMIUM_DUE.test(p.text)) return null;
    for (const sentence of p.text.split(/\n|(?<=[.!?;])\s+/)) if (/\bpremiums?\b/i.test(sentence)) { if (PREMIUM_AFTER.test(sentence) && (!/\bno\s+(?:further\s+|more\s+)?premiums?\b/i.test(sentence) || /\b(?:unless|if|provided|but|except|until)\b/i.test(sentence))) return null; for (const m of sentence.matchAll(ANY_AGE)) if (Number(m[1] ?? m[2]) !== age) return null; }
  }
  return age!;
}

/** A whole sentence that says only that another policy is in force ("Your other policies remain in force."). */
export function onlyOtherPolicyOn(sentence: string): boolean {
  const m = sentence.trim().match(OTHER_POLICY_ON);
  return !!m && !OTHER_ON_MORE.test(m[1]);
}

/** Whether a sentence after the printed end (`ended`, its sentences; `endedOn`, their dates' days) says, whole and as a
 * fact, that this policy is in force again ("Your policy is back in force.") or matches `renewed`. A welcome letter's "Your
 * policy is now in force." before the end never does. Its own number must be the only one the pages label, its "from" date
 * not before the end, and "It" is this policy only straight after the end's own sentence (Critic on #1446). Pure. */
export function takenBack(pages: { text: string }[], ended: Set<string>, endedOn: number[], renewed: RegExp): boolean {
  const labelled = [...new Set(pages.flatMap((p) => numbersIn(p.text)))];
  const all = pages.flatMap((p) => joinNo(p.text.replace(/\n(?=[ \t]*[a-z])/g, " ")).split(/(?<=[.!?])\s+|\n+/)).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const ends = new Set([...ended].map((x) => joinNo(x)));
  const last = all.reduce((at, x, i) => ends.has(x) ? i : at, -1);
  return last >= 0 && all.some((x, i) => {
    if (i <= last || BROKEN_OFF.test(all[i - 1]) || /[:,]$/.test(all[i - 1])) return false;
    if (/^it\b|\brenewed\s+it\b/i.test(x) && i !== last + 1) return false;
    if (renewed.test(x)) return true;
    const m = x.replace(/^it\s+(?=is\b)/i, "this policy ").match(IN_FORCE_AGAIN);
    if (!m) return false;
    if (m[2]) { const from = printedDay(m[2].replace(/\s+/g, " ")); if (from == null || endedOn.some((d) => from < d)) return false; }
    return !m[1] || !labelled.length || (labelled.length === 1 && labelled[0] === normalizedIdentifier(m[1]));
  });
}
