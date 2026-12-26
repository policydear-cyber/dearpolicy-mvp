/**
 * Round 5: what a household member's policies cost, from their premium
 * evidence.
 *
 * One Integrated Shield policy number carries two premiums -- the plan and
 * its rider -- and a renewal notice prints the plan's cash portion after a
 * MediSave deduction. Keeping only the latest record per policy number
 * showed the rider alone (S$758/year) as the whole cost. Each premium
 * component (plan, rider) is its own line; a MediSave portion printed beside
 * a cash amount is added back, so the total is the premium, with the cash
 * and MediSave split shown; and a policy with no premium evidence is named
 * as missing rather than silently counted as zero.
 */
import { documentsSaying, widened } from "@/lib/db/page-search";
import { upcomingKinds } from "@/lib/policies/upcoming-replaces";
import { employerPlanIds } from "./employer-plan-load";
import { uploadCanHelp } from "./left-out-upload";
/** Papers whose whole purpose is the premium: one on file means another upload of the same kind adds nothing. */
const PREMIUM_PAPER_ROLES = new Set(["premium_receipt", "renewal_notice", "renewal_statement"]);
import { OF_SEP, PAGE_END, PAGE_WORD } from "@/lib/documents/page-of";
import { missingPageParts, partialCopy, partialCopyParts, premiumOnMissingPage } from "@/lib/policies/premium-page-missing";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { oneTrip } from "@/lib/coverage/trip-ended";
import { SHORT_TERM_DAYS, samePolicyNumber, type PersonCover } from "@/lib/benefit-table/assemble";
import { isRiderOwnPremium, sameRiderName } from "@/lib/policies/rider-premium";
import { printedDay, singaporeDay } from "@/lib/benefit-table/dates";
import { longDate, printedStatus } from "@/lib/chat/policy-status";
import { lapseIsFor, premiumAgeEnd, premiumYears, premiumYearsOver, printedPaidUp, printedPolicyLapse, type PrintedLapse } from "@/lib/policies/printed-lapse";
import { ageOn } from "@/lib/policies/life-stages";
import { dayOf } from "@/lib/policies/policy-dates";
import { canonicalDeathInsurer } from "@/lib/claims/death-evidence";
import { formatMoney, normalizeCurrencyCode, statedCurrencyCode } from "@/lib/format/currency";
import { blockMoney, upcomingFigure } from "@/lib/format/premium-medisave";
import { loadPolicyInventory, normalizedIdentifier } from "@/lib/policies/inventory";
import { householdCurrencyOf } from "@/lib/household/currency";
import { HOUSEHOLD_CURRENCY_NOTE, currenciesNamed, householdCurrencyPages } from "@/lib/documents/household-currency";
import type { ClaimPerson } from "@/lib/claims/person";
import { rolePremiumPayer } from "@/lib/policies/role-premium-payer";
import { isPaymentRecord, receiptsOfSchedulePremiums, type ReceiptRecord } from "@/lib/policies/receipt-premium";

export type PremiumRecordRow = { id: string; policy_id: string | null; family_member_id: string | null; insurer: string | null; product_name: string | null; policy_number: string | null;
  amount: string; currency: string | null; frequency: string | null; payment_date: string | null; period_start: string | null; period_end?: string | null; created_at: string; notes?: string | null;
  /** The document_role of the current document the record was read from (null: unknown, or that document is no longer current). */
  source_role?: string | null;
  /** A line shown on the premium's own row (a currency taken from account settings). */
  detail?: string | null;
  /** For a premium filed under no one on a shared policy: the one member it is counted under (TE #560 N1). */
  payer_id?: string | null; payer_name?: string | null;
  /** The cover period its own document prints (policies.effective_date and renewal_or_expiry_date), for a record that
   * prints no period of its own: a trip's premium read from its schedule (5 Nov). */
  document_start?: string | null; document_end?: string | null;
  /** The document the record was read from (its source document, else its policy), for the lapse check below. */
  record_doc_id?: string | null;
  /** The page of that document the premium was read from. */
  source_page?: number | null;
  /** Another family member the document prints as its policy owner (premium-owner.ts): "Paid by X" under the row. */
  /** Under the row: "Policy owner: X", or "Paid by X" where the document labels X the payer (lib/policies/premium-owner.ts). */
  paidBy?: string | null;
  /** That owner or payer is nobody in the family: "held by X" or "paid by X", the total says so too (TE2 round 205 #2). */
  heldOutside?: string;
  /** Under the row: "Deducted from salary. The employer pays the rest.", as the premium's own document prints it
   * (lib/policies/premium-salary-share.ts). */
  salaryShare?: string | null };
export type PremiumItem = Omit<PremiumRecordRow, "amount" | "currency"> & { amount: number; currency: string; shared: boolean;
  /** Round 16: the record states its currency (false: `currency` is only this summary's display default, never a fact to total or show). */
  currencyStated: boolean;
  /** What the record's amount is: the whole premium, or only the cash paid after MediSave. */
  cash: number | null; medisave: number | null; total: number; annual: number; monthly: number; cashAnnual: number | null; medisaveAnnual: number | null;
  /** The record says the premium is paid once (single, one-off, for the period): never annualised or totalled. */
  oneOff: boolean;
  /** The record prints no payment frequency, only a short cover period: it may be a trip's one-off premium or one month of a
   * monthly plan, so it is never annualised or totalled, and the total says it leaves it out (Critic R264). */
  shortPeriod: boolean;
  /** The record prints a frequency that names neither a recurring period nor a one-off: never totalled (isUnclearFrequency). */
  unclearFrequency?: boolean;
  /** Read from the premium line the policy's own document prints (its benefit table), not from a premium record. */
  fromTable?: boolean;
  /** Said with the premium: a first-year premium, and the premium from the next policy year. */
  detail?: string | null };
export type PremiumSummary = { monthly: number; annual: number; cashAnnual: number | null; medisaveAnnual: number | null; items: PremiumItem[];
  /** Each of this person's premium records whose currency is known (its own, or the household's filled in), counted or
   * left out, so Payment records never shows "(currency unknown)" for one the summary resolved (TE2 on PR 1300). */
  recordCurrencies?: Record<string, string>;
  /** How many of this person's policies are left out because every document of theirs is still being read. */
  reading?: number;
  /** This person's policies whose premium is on file under another family member (a family plan's one premium, printed
   * under the policyholder): never "no premium is printed", and never counted twice. `owner` is that member's name. */
  countedElsewhere?: { name: string; owner: string }[];
  /** The sentence of `note` that says where those premiums are counted (Payments leaves it out when its headline already says it). */
  elsewhereNote?: string;
  /** Premiums the record says are one-off (PremiumItem.oneOff): listed, never in the totals or treated as missing. */
  oneOff: PremiumItem[];
  /** Premiums whose document starts after today (a renewal notice's next premium, a policy not yet started): never in
   * today's totals; the note names each with its start (TE2 round 47 #1). */
  upcoming?: PremiumItem[];
  /** Every premium of theirs on file starts after today: nothing counted, paid once, missing, short, unclear, lapsed,
   * counted elsewhere, still reading or left out for another reason. Premiums says no current one was found (TE2 r138 #1). */
  laterOnly?: true;
  /** Premiums read from a document that prints the policy lapsed (printedPolicyLapse): never in the totals; listed so a
   * premium answer can say why each is left out (TE2 on #1017). */
  lapsed?: PremiumItem[];
  /** Premiums with no frequency for a period that is not about a year, short or 13 months to 6 years (PremiumItem.shortPeriod): left out of the totals, and named in the note. */
  shortPeriod: PremiumItem[];
  /** Premiums whose printed frequency names neither a recurring period nor a one-off (PremiumItem.unclearFrequency): left
   * out of the totals, and named in the note. */
  unclear: PremiumItem[];
  /** Policies on file with no premium evidence: the total leaves them out. */
  missing: string[]; complete: boolean; note: string | null;
  /** True when uploading a document could get a left-out premium counted (lib/policies/left-out-upload.ts). */
  uploadCanHelp?: boolean;
  /** Every premium left out is one its document says the employer pays, and nothing else is missing: no upload is asked for. */
  employerPaidOnly?: boolean;
  /** With employerPaidOnly and nothing else to say: the one line Premiums shows in place of "no total yet" and the folded
   * note (TE2 round 40 #5). */
  employerPaidLine?: string;
  /** Beside premiums of their own: "The employer pays the premium for X, as its document prints." (paidByOthersLine), said
   * once and left out of `note` (TE2 round 73 #4). */
  paidByOthersLine?: string };

// "S$1,050.00 is payable from MediSave" (amount first) or "MediSave
// deduction S$1,050" (amount after). The amount-first form is tried first so
// "... from MediSave and S$234.00 in cash" never reads the cash as MediSave.
const MEDISAVE_BEFORE = /(?:S\$|SGD)\s?(\d[\d,]*(?:\.\d+)?)[^0-9$]{0,40}?\b(?:from|by|via|through|using)\s+medisave/i;
const MEDISAVE = /medisave[^0-9]{0,60}?(?:S\$|SGD)\s?(\d[\d,]*(?:\.\d+)?)/i;
/** Reads the MediSave split a premium record's evidence prints. */
export function premiumSplit(amount: number, notes: string | null | undefined): { total: number; cash: number | null; medisave: number | null } {
  let text = notes ?? "";
  // A renewal notice prints ONE MediSave split for the plan ("MediSave pays
  // S$1,050.00; cash payable S$362.00") and ingestion copies that line onto
  // every premium it read from the notice, the rider included. The split
  // belongs only to the premium whose amount is that cash figure; on any
  // other line (a cash-only rider) it is not this premium's MediSave.
  const printed = text.match(/As printed:\s*([^·]*)/i)?.[1] ?? "";
  const printedCash = printed.match(/cash payable (?:S\$|SGD)\s?(\d[\d,]*(?:\.\d+)?)/i)?.[1];
  if (printedCash != null && Math.abs(Number(printedCash.replace(/,/g, "")) - amount) > 0.005) text = text.replace(/As printed:[^·]*/i, "");
  const m = text.match(MEDISAVE_BEFORE) ?? text.match(MEDISAVE);
  let medisave = m ? Number(m[1].replace(/,/g, "")) : null;
  // A MediSave part larger than this premium is another premium's (a renewal's plan figure copied onto a rider): no split.
  if (medisave != null && medisave > amount + 0.005 && !/\bcash\b|after medisave|less[: ]+medisave/i.test(text)) medisave = null;
  if (medisave == null) return { total: amount, cash: /\bcash\b/i.test(text) ? amount : null, medisave: null };
  // "cash portion after MediSave S$1,050": the recorded amount is the cash.
  if (/\bcash\b|after medisave|less[: ]+medisave/i.test(text) && !/of which/i.test(text)) return { total: amount + medisave, cash: amount, medisave };
  // "S$1,284, of which S$1,050 is payable from MediSave": the amount is the total.
  return { total: amount, cash: Math.max(0, Math.round((amount - medisave) * 100) / 100), medisave };
}
function component(row: PremiumRecordRow) {
  const product = (row.product_name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return (normalizedIdentifier(row.policy_number) || row.policy_id || (row.insurer ?? "")) + "|" + product;
}
const RECURRING = /month|quarter|semi|half.?year|6 month|week|fortnight|year|annum|annual|\bp\.?\s*a\b\.?|bulanan|tahunan/i;
/** Words that a premium is paid once ("Single premium", "one-off", "one-time", "once", "lump sum", "per trip", "for the
 * period") (5 Nov: a trip schedule's "one-time" S$73.17 was counted as S$6.10 a month). */
const ONE_OFF_STRONG = /one[- ]?(?:off|time)|once[- ]?off|lump[- ]?sum|non[- ]?recurring|for the (?:period|trip|journey)|per (?:trip|journey)|\bsingle\s+(?:premium|payment|trip)\b/i;
/** Weaker words: a one-off on their own ("Single", "Once", "Paid once"); beside a period, the premium is unclear unless the
 * whole frequency is a payment period PAYMENTS_PER_YEAR lists ("once a month", "single life, yearly"). */
const ONE_OFF_WEAK = /\bsingle\b|\bonce\b|\bonly\b/i;
/** How many payments a year each printed payment period means: a closed list, matched whole (TE pr370: "Every 3 months"
 * was read as monthly, S$100 as S$1,200 a year; "Twice a year" as yearly; and a cover's length, "For a 12-month term" or
 * "Prepaid for 2 weeks", as a payment period). Anything not listed is not a payment period. */
const PAYMENTS_PER_YEAR: [number, string[]][] = [
  [12, ["monthly", "per month", "a month", "every month", "each month", "once a month", "once monthly", "once every month", "once per month", "bulanan"]],
  [6, ["every 2 months", "every two months", "bi monthly", "bimonthly", "once every 2 months", "once every two months"]],
  [4, ["quarterly", "per quarter", "a quarter", "every quarter", "each quarter", "once a quarter", "every 3 months", "every three months", "once every 3 months", "3 monthly", "three monthly"]],
  [2, ["half yearly", "halfyearly", "semi annual", "semi annually", "semiannual", "semiannually", "every 6 months", "every six months", "once every 6 months", "twice a year", "twice yearly", "twice per year", "6 monthly", "six monthly"]],
  [1, ["yearly", "year", "annual", "annually", "per annum", "pa", "p a", "a year", "per year", "every year", "each year", "once a year", "once yearly", "once annually", "once every year", "once per year", "one annual", "one yearly", "annual 12 months", "yearly 12 months", "annually 12 months", "tahunan"]],
  [52, ["weekly", "per week", "a week", "every week", "each week", "once a week"]],
  [26, ["fortnightly", "every 2 weeks", "every two weeks", "once a fortnight", "once every 2 weeks", "per fortnight"]],
];
const PERIOD_OF = new Map(PAYMENTS_PER_YEAR.flatMap(([n, names]) => names.map((name) => [name, n] as const)));
/** Words around a payment period that do not change it ("Annual premium", "Payable monthly by GIRO", "Yearly (single
 * life)", "Per policy year"): removed before the period is matched. A closed list too: any other word leaves the
 * frequency unclear. */
const PERIOD_NOISE = new RegExp(String.raw`\b(?:per policy(?! year)|single life|joint life|multi trip|in advance|in arrears|standing order|bank transfer|`
  // how it is paid
  + String.raw`credit|debit|card|direct|auto|giro|paynow|cheque|check|cash|cpf(?: oa| ordinary account)?|medisave|by|via|through|from|using|`
  // what the amount includes, and what it is for
  + String.raw`gst|tax|incl|inclusive|including|included|with|of|and|renewal|renewable|renew|level|riders?|basic|plan|`
  // its currency
  + String.raw`sgd|usd|myr|aud|gbp|eur|hkd|s|`
  + String.raw`premiums?|paid|payable|payments?|pay|mode|frequency|policy|basis|the)\b`, "g");
/** A count of payments printed beside the period ("Monthly, 12 instalments"). It must be the period's own count a year:
 * "Annual, 12 instalments" says two things, so it is not a payment period. */
const PAYMENT_COUNT = /\b(\d{1,2}|two|four|six|twelve)\s+(?:instalments?|installments?|payments?)\b/;
const COUNT_WORDS: Record<string, number> = { two: 2, four: 4, six: 6, twelve: 12 };
/** Two listed periods with the same count printed side by side ("Annual/Yearly"): that count; otherwise null. */
function samePeriodTwice(f: string): number | null {
  const words = f.split(" ");
  for (let i = 1; i < words.length; i++) {
    const a = PERIOD_OF.get(words.slice(0, i).join(" ")), b = PERIOD_OF.get(words.slice(i).join(" "));
    if (a != null && a === b) return a;
  }
  return null;
}
/** Payments a year for a printed payment period (PAYMENTS_PER_YEAR), or null when the frequency is not one of them. */
export function paymentsPerYear(frequency: string | null | undefined): number | null {
  let f = (frequency ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const count = f.match(PAYMENT_COUNT);
  if (count) f = f.replace(PAYMENT_COUNT, " ");
  f = f.replace(/\b(?:instalments?|installments?)\b/g, " ").replace(PERIOD_NOISE, " ").replace(/\s+/g, " ").trim();
  const n = f ? PERIOD_OF.get(f) ?? samePeriodTwice(f) : null;
  if (n == null || !count) return n;
  return (COUNT_WORDS[count[1]] ?? Number(count[1])) === n ? n : null;
}
type FrequencyReading = "recurring" | "one_off" | "unclear" | "none";
const LENGTH_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, eighteen: 18, twenty: 20 };
/** A cover's length printed with its count ("for 26 months", "for the 26-month period", "covering 2 years"). */
const COVER_LENGTH = new RegExp(String.raw`\b(?:(?:for|covering|covers?|over)\s+(?:the\s+|a\s+|an\s+)?)?(\d{1,3}|${Object.keys(LENGTH_WORDS).join("|")})[- ]?(weeks?|months?|years?)\b(?:\s+(?:period|term|cover(?:age)?|policy|duration|contract))?`, "gi");
/** Lengths that are themselves one payment period (PAYMENTS_PER_YEAR), by unit: a single payment for one of them may be one
 * instalment of a recurring premium, so it stays unclear ("Single payment, 1 year cover", "Once-off for a 2 week trip"). */
const PERIOD_LENGTHS: Record<string, number[]> = { week: [1, 2, 4, 8, 13, 26, 52], month: [1, 2, 3, 6, 12], year: [1] };
/** The only words that may stand beside the one-off word and the cover length: a closed list, so an instalment count,
 * "payments", a balance, a renewal or "limited pay" leaves it unclear (Critic on #1325). */
const ONE_OFF_LENGTH_NOISE = /\b(?:premium|paid|payable|payment|for|the|a|an|of|cover|covering|covers|period|term|policy|plan|insurance|gst|incl|inclusive|including|tax|sgd|s)\b/g;
/** A plain one-off word whose only other words are the cover's length, and that length is no payment period: "One-time
 * premium for the 26-month period", "Single premium for 26 months" (a domestic helper's plan for 14 or 26 months; TE2 round
 * 133 #1), "S$5.68 for the 5-year period, paid once" (round 134). Paid once. The length must be introduced by for/covering/over,
 * named as a period or term, or stand alone in brackets ("Single premium (14 months)"). */
function oneOffForCoverLength(f: string, oneOffWord: RegExp = ONE_OFF_STRONG): boolean {
  let introduced = true, periodLength = false, lengths = 0;
  const rest = f.replace(COVER_LENGTH, (whole: string, n: string, unit: string, at: number) => {
    const bracketed = /\(\s*$/.test(f.slice(0, at)) && /^\s*\)/.test(f.slice(at + whole.length));
    if (!bracketed && !/^(?:for|covering|covers?|over)\b/i.test(whole) && !/(?:period|term|cover(?:age)?|policy|duration|contract)$/i.test(whole)) introduced = false;
    const count = /^\d/.test(n) ? Number(n) : LENGTH_WORDS[n.toLowerCase()];
    if (!(count > 0) || PERIOD_LENGTHS[unit.toLowerCase().replace(/s$/, "")].includes(count)) periodLength = true;
    lengths++;
    return " ";
  });
  if (lengths !== 1 || !introduced || periodLength) return false;
  // The premium's own figure may be printed with it ("S$5.68 for the 5-year period, paid once"): one figure at most.
  if ((rest.match(/(?:S\$|SGD|US\$|\$)\s?\d/gi) ?? []).length > 1) return false;
  return !rest.replace(/(?:S\$|SGD|US\$|\$)\s?\d[\d,]*(?:\.\d+)?/i, " ").replace(new RegExp(oneOffWord.source, "gi"), " ").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(ONE_OFF_LENGTH_NOISE, " ").trim();
}
/** A printed frequency read against closed lists, failing closed:
 * - none printed: "none" (yearly, unless its cover period is short: isShortPeriodPremium);
 * - a plain one-off word ("one-time", "lump sum", "per trip"): one-off, or unclear beside a recurring word;
 * - exactly a payment period PAYMENTS_PER_YEAR lists, with only PERIOD_NOISE around it: recurring;
 * - a weak one-off word ("Single", "Once") with no period word: one-off;
 * - anything else (a cover's length, "Regular", "As agreed", "Single, covers 12 months"): unclear, named, never totalled. */
function readFrequency(frequency: string | null | undefined): FrequencyReading {
  const f = (frequency ?? "").trim();
  if (!f) return "none";
  const recurring = RECURRING.test(f);
  if (ONE_OFF_STRONG.test(f)) return !recurring ? "one_off" : oneOffForCoverLength(f) ? "one_off" : "unclear";
  if (paymentsPerYear(f) != null) return "recurring";
  // "Paid once" beside a cover length that is no payment period, and nothing else.
  if (recurring && /\bonce\b/i.test(f) && oneOffForCoverLength(f, /\b(?:paid\s+)?once\b/i)) return "one_off";
  return !recurring && ONE_OFF_WEAK.test(f) ? "one_off" : "unclear";
}
export function isOneOffPremium(row: Pick<PremiumRecordRow, "frequency">) {
  return readFrequency(row.frequency) === "one_off";
}
/** A printed frequency whose payment period is not plain: it names neither a recurring period nor a one-off ("Regular",
 * "As agreed"), or it mixes the two outside the closed shapes above ("Single premium, yearly", "Single, covers 12
 * months"). It is never totalled, never taken for a one-off, and named in the note. */
export function isUnclearFrequency(row: Pick<PremiumRecordRow, "frequency">) {
  return readFrequency(row.frequency) === "unclear";
}
/** A premium with no payment frequency whose record prints a cover period of at most SHORT_TERM_DAYS (29 Sep to 4 Oct) is
 * not known to be yearly: S$73.17 for a six-day trip is not S$73.17 a year (Home tile showed "S$6.10/month", 27 Oct), and
 * a monthly plan's statement for October is not a year's premium either (Critic R264). A year's renewal (1 Jan to 31 Dec)
 * or an end date alone stays yearly, as before (Critic R263). Nor is one whose printed cover runs well over a year and up
 * to six (a helper's policy for 26 months, home fire cover for 5 years): that figure is most often paid once for the whole
 * period, and counting it every year overstated the total. A longer term (a 25-year life policy) stays yearly, as before. */
const OVER_A_YEAR_DAYS = 400, SIX_YEARS_DAYS = 6 * 366;
/** No frequency is printed because there is nothing to repeat: one trip's cover ("Premium paid: S$46.00" on a 12-day trip). The
 * page asked for a renewal notice that will never exist (TE2 round 200 #1). */
function isTripPremium(row: Pick<PremiumRecordRow, "frequency" | "product_name" | "period_start" | "period_end" | "document_start" | "document_end">): boolean {
  const [start, end] = coverPeriod(row);
  return !row.frequency?.trim() && oneTrip(row.product_name, printedDay(start), printedDay(end));
}
export function isShortPeriodPremium(row: Pick<PremiumRecordRow, "frequency" | "period_start" | "period_end" | "document_start" | "document_end">) {
  if (isOneOffPremium(row) || isUnclearFrequency(row) || RECURRING.test(row.frequency ?? "")) return false;
  const [start, end] = coverPeriod(row);
  if (!start || !end) return false;
  const days = (Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86_400_000;
  return Number.isFinite(days) && days >= 0 && (days <= SHORT_TERM_DAYS || (days > OVER_A_YEAR_DAYS && days <= SIX_YEARS_DAYS));
}
/** The record's own period, else the one its document prints (both ends from one source, never mixed). */
function coverPeriod(row: Pick<PremiumRecordRow, "period_start" | "period_end" | "document_start" | "document_end">): [string | null, string | null] {
  if (row.period_start && row.period_end) return [row.period_start, row.period_end];
  if (!row.period_start && !row.period_end && row.document_start && row.document_end) return [row.document_start, row.document_end];
  return [null, null];
}
/** How often a premium is paid, said after its amount: "a month", "a year", else the record's own word ("quarterly"). */
export function paidEvery(frequency: string | null | undefined): string {
  const n = paymentsPerYear(frequency);
  return n === 12 ? " a month" : n === 1 ? " a year" : frequency?.trim() ? " " + frequency.trim().toLowerCase() : "";
}
/** When a premium record's premium starts: its own period's start, else its document's printed start (a renewal notice's
 * "from 1 February 2027"). ISO date or null. */
function startOfRecord(row: Pick<PremiumRecordRow, "period_start" | "document_start">): string | null {
  const iso = (x: string | null | undefined) => (x && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
  return iso(row.period_start) ?? iso(row.document_start);
}
/** A premium that starts after today (an ISO date, Singapore): the next premium, not today's cost. A payment already made
 * (a receipt's payment date on or before today) is never one. */
export function startsAfter(row: Pick<PremiumRecordRow, "period_start" | "document_start" | "payment_date">, todayIso: string): boolean {
  if (row.payment_date && row.payment_date.slice(0, 10) <= todayIso) return false;
  const start = startOfRecord(row);
  return !!start && start > todayIso;
}
export function summariseRecords(rows: PremiumRecordRow[]): PremiumItem[] {
  // rows arrive newest first: the latest record of each premium component.
  const latest = new Map<string, PremiumRecordRow>();
  for (const row of rows) if (!latest.has(component(row))) latest.set(component(row), row);
  // One policy filed in two documents under two product names with the same policy number, amount, currency and frequency
  // is one premium, counted once (27 Nov trace: such a policy's premium was shown twice). Only when it is certain: each of
  // the documents carries exactly ONE row of that figure (a plan and a rider that cost the same are two premiums, and a
  // re-issue showing only the plan must not swallow the older document's rider), all the rows are for the same member and
  // payer (two people paying the same amount on one number are two premiums), and the documents differ. The newest is kept;
  // anything else is counted as before (Critic #628 M1, M2).
  const figureOf = (row: PremiumRecordRow) => {
    // A real policy number (six or more letters and digits, at least one digit: never "N/A", "TBA", "1") and the insurer
    // that issued it: the same number at two insurers is two policies (TE #628 V10, V11, V6d).
    const number = normalizedIdentifier(row.policy_number), insurer = (row.insurer ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return number && number.length >= 6 && /\d/.test(number) && insurer ? [insurer, number, Number(row.amount), (row.currency ?? "").toUpperCase(), (row.frequency ?? "").toLowerCase()].join("|") : null;
  };
  const groups = new Map<string, PremiumRecordRow[]>();
  for (const row of latest.values()) { const k = figureOf(row); if (k && row.policy_id) groups.set(k, [...(groups.get(k) ?? []), row]); }
  const dropped = new Set<PremiumRecordRow>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const documents = new Set(group.map((r) => r.policy_id));
    const sameOwner = group.every((r) => r.family_member_id != null && r.family_member_id === group[0].family_member_id && (r.payer_id ?? null) === (group[0].payer_id ?? null));
    if (documents.size !== group.length || !sameOwner) continue;
    // A rider's own record (RIDER_OWN_PREMIUM_NOTE) is one premium with another row only when both name that rider: a basic
    // plan and its rider that cost the same are two premiums (TE2 #954: BasicCare S$310 + BasicCare Ward Rider S$310).
    const riders = group.filter((r) => isRiderOwnPremium(r.notes));
    if (riders.length && group.some((r) => riders.some((x) => x !== r && !sameRiderName(x.product_name, r.product_name)))) continue;
    for (const row of group.slice(1)) dropped.add(row);
  }
  // The same premium printed once with its policy number (a receipt, a schedule) and once without (an annual statement that
  // lists each policy by name only) is one premium, counted once (TE2 PR 1245: a statement's S$1,060.80 a year beside the
  // receipt's S$88.40 a month for the same plan doubled the total). Only when it is certain: the same member and payer, the
  // same insurer and plan name, exactly one of the two numbered, two documents each carrying one row of that plan for the
  // person, neither a rider's own record, the same currency, and the same yearly cost from a payment period both print.
  // Two numbered rows are never folded here, and two different amounts stay two premiums. The numbered row is kept.
  const plainName = (v: string | null | undefined) => (v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const realNumber = (row: PremiumRecordRow) => { const n = normalizedIdentifier(row.policy_number); return !!n && n.length >= 6 && /\d/.test(n); };
  const yearly = (row: PremiumRecordRow) => { const per = paymentsPerYear(row.frequency); return per == null ? null : Math.round(Number(row.amount) * per * 100); };
  const kept = [...latest.values()].filter((row) => !dropped.has(row));
  const samePlan = (a: PremiumRecordRow, b: PremiumRecordRow) => a.family_member_id != null && a.family_member_id === b.family_member_id && (a.payer_id ?? null) === (b.payer_id ?? null)
    && !!plainName(a.insurer) && plainName(a.insurer) === plainName(b.insurer) && !!plainName(a.product_name) && plainName(a.product_name) === plainName(b.product_name);
  for (const unnumbered of kept) {
    if (realNumber(unnumbered) || !unnumbered.policy_id || isRiderOwnPremium(unnumbered.notes) || yearly(unnumbered) == null) continue;
    const twins = kept.filter((r) => r !== unnumbered && samePlan(r, unnumbered));
    const sameDoc = twins.filter((r) => r.policy_id === unnumbered.policy_id);
    const numbered = twins.filter((r) => realNumber(r) && r.policy_id && r.policy_id !== unnumbered.policy_id);
    if (sameDoc.length || numbered.length !== 1 || twins.length !== 1) continue;
    const other = numbered[0];
    if (isRiderOwnPremium(other.notes) || (other.currency ?? "").toUpperCase() !== (unnumbered.currency ?? "").toUpperCase() || yearly(other) !== yearly(unnumbered)) continue;
    dropped.add(unnumbered);
  }
  const once = [...latest.values()].filter((row) => !dropped.has(row));
  return once.map((row) => {
    const amount = Number(row.amount), split = premiumSplit(amount, row.notes);
    // A frequency no closed list reads is never multiplied: its item is left out of the totals (readFrequency).
    const perYear = paymentsPerYear(row.frequency) ?? 1;
    const annual = split.total * perYear;
    return { ...row, amount, currency: normalizeCurrencyCode(row.currency, "SGD"), currencyStated: !!statedCurrencyCode(row.currency), shared: row.family_member_id == null, cash: split.cash, medisave: split.medisave, total: split.total,
      oneOff: isOneOffPremium(row) || isTripPremium(row), shortPeriod: isShortPeriodPremium(row) && !isTripPremium(row), unclearFrequency: isUnclearFrequency(row), annual, monthly: annual / 12, cashAnnual: split.cash == null ? null : split.cash * perYear, medisaveAnnual: split.medisave == null ? null : split.medisave * perYear };
  });
}
/** The parts of a benefit-table cover its printed premium needs (lib/benefit-table/check.ts). */
export type TablePremiumCover = Pick<PersonCover, "product" | "cover" | "plan" | "policyNumber" | "premium" | "premiumFrequency" | "currency" | "premiumCurrency" |
  "premiumNote" | "firstYearPremium" | "firstYearFrom" | "startDate" | "endDate" | "documentPeriodFrom" | "documentPeriodTo" | "documentKind" | "source" | "premiumSource" | "ended"> & { notInForce?: string | null };
/** A cover that is no longer counted: its one short term is over (`ended`), or the schedule prints a status on its own row
 * that says it is not in force ("Manual Lapse", lib/benefit-table/row-status.ts). */
const gone = (c: TablePremiumCover) => !!c.ended || !!c.notInForce;
/** What the summary knows of a premium's document beyond the table: the insurer and policy number it was filed under (a
 * cover the reading gave no number still has its document's), and whether its pages
 * say the policy lapsed or ended (lib/chat/policy-status.ts printedStatus). */
export type TablePremiumDocument = { insurer: string | null; policyNumber?: string | null; lapsedOrEnded: boolean;
  /** Its stored role ("certificate", "personal_schedule"), so a premium says which paper it was read from (TE2 r56 #4). */
  role?: string | null;
  /** Its pages print, plainly, that the employer pays the premium (employerPaysPremium). */
  employerPaid?: boolean;
  /** Who it prints pays the premium, with employerPaid ("employer", "school": premiumPayer). */
  payer?: string;
  /** Its pages print that the policy is paid up now, with no further premiums due (printedPaidUp). */
  paidUp?: boolean;
  /** Paid up only because the printed years of premiums are over (printed-lapse.ts premiumYears). */
  premiumYears?: boolean;
  /** Paid up because its printed premium age has passed for everyone it covers (premiumAgePassed). */
  premiumAge?: boolean;
  /** Pages that say the policy ended (ENDED_WORDS): a premium printed on one is not a current cost. */
  endedPages?: number[] };
/** A sentence that says, plainly and of the premium itself, that the employer pays it ("Premium is paid by the employer",
 * "Premiums are fully borne by your employer"), or as a label right after the word premium ("Premium: paid in full by the
 * employer.", TE2 round 50 #2), with nothing before it on its line ("Dependant premium:", "Rider premium:" are not; Critic PR 1041). Never one that hedges, shares or denies it ("not paid by", "unless", "if",
 * "part of", "employee contribution"): when unsure, nothing is said and the usual line stays (TE2 round 36 #2). */
/** Who, other than the household, a document may say pays the premium, closing its clause ("paid by the school on behalf of
 * parents", "by the association members through their dues" are not; Critic #1131): an employer, or a school, college, university,
 * scheme sponsor, union, association or club (TE2 round 66 #1: "Premium: paid by the school."). A closed list: any other
 * payer keeps the usual line. */
const PAYER_NAME = String.raw`(?:the\s+|your\s+)?((?:scheme\s+|plan\s+)?sponsor|employer|school|college|university|(?:trade\s+)?union|association|club)\b`;
const PAYER = String.raw`${PAYER_NAME}\s*(?=[.;\n]|$)`;
const EMPLOYER_PAYS = new RegExp(String.raw`(?:\bpremiums?\b[^.;\n]{0,40}?\b(?:is|are)\s+|(?:^|\n)\s*premiums?\s*[:\-\u2013]\s*)(?:(?:fully|entirely|wholly)\s+)?(?:paid|borne|funded)\s+(?:in\s+full\s+|fully\s+|entirely\s+|wholly\s+)?by\s+${PAYER}`, "i");
/** The same statement inside a run of joined text, where a table's lines run together: only to skip it in the payer vetoes,
 * never to decide that the employer pays. */
// The joined run keeps a line break as U+2028, so a payer at the end of its own line ("Premium: paid by the school" over
// "Claims: within 30 days") still closes its clause (TE2 round 84 #1: table-style certificates print no full stop).
const EMPLOYER_PAYS_IN_RUN = new RegExp(String.raw`(?:\bpremiums?\b[^.;\n\u2028]{0,40}?\b(?:is|are)\s+|\bpremiums?\s*[:\-\u2013]\s*)(?:(?:fully|entirely|wholly)\s+)?(?:paid|borne|funded)\s+(?:in\s+full\s+|fully\s+|entirely\s+|wholly\s+)?by\s+${PAYER.replace("(?=[.;\\n]|$)", "(?=\\s*[.;\\n\\u2028]|$)")}`, "i");
const EMPLOYER_HEDGE = /\b(?:not|no|unless|if|except|partly|partially|part|portion|share|shared|contribut\w*|co-?pay\w*|until|when|whether|may|might|only|first|years?|staff|grades?|employees?|dependan?ts?|dependents?|additional|optional|riders?|extra|top-?up|spouse|child(?:ren)?|family|eligible|category|class|level|above|below)\b/i;
/** Any sentence that puts a premium or its cost on someone other than the employer ("premium for dependants is paid by the
 * employee", "deducted from your salary", "optional at your own cost") means the document does not say the employer pays
 * for everyone on it: no employer-paid reason at all (TE2 #956). */
const SELF_PAYS_PARTY = /\b(?:members?|member's|insured|life\s+assured|participants?|employees?|dependa?ents?|spouses?|child(?:ren)?|family|salary|payroll|insured\s+person|policyholder|you|your)\b/i;
const PREMIUM_WORD = /\b(?:premiums?|costs?|contributions?|charges?)\b/i;
const SELF_PAYS_ANY = /\b(?:own\s+(?:cost|expense|account)|your\s+(?:cost|expense)|deducted\s+from|payroll\s+deduction|salary\s+deduction|self-?funded|employee-?paid|voluntary)\b/i;
/** Words that say a premium another party pays is passed back to the household: through fees, dues or subscriptions, billed
 * or charged to parents, students or members, recovered, reimbursed ("paid by the school, which recovers it from parents";
 * Critics #1131). Read only in a sentence about the premium or its cost, or one naming the payer, never document-wide:
 * "Surgical fees up to S$5,000" says nothing about who pays the premium. */
const PASSED_ON = /\b(?:reimburs\w*|refund\w*|recharg\w*|recover\w*|recoup\w*|dues|levy|levies|subscriptions?|bill\w*|charged\s+to|passed\s+on|on\s+behalf|included\s+in|parents?|students?|members')(?![\w'])/i;
/** Fees, tuition and charges pass the premium on only in a sentence about the premium itself or naming the payer: "The cost
 * of hospital fees is covered" and "Lost school fees: up to £500 a term" are benefits (Critic, TE2 #1131). */
const PASSED_ON_FEES = /\b(?:fees?|tuition|charge[sd]?)\b/i;
/** "The cost is added to your term fees." right after "paid for by the school" (Critic). */
const ADDED_TO_FEES = /\b(?:(?:the|its|this|their)\s+(?:cost|charge)|it|this|premiums?|which)\s+(?:(?:is|are|will\s+be|has\s+been)\s+)?(?:then\s+|already\s+)?(?:added\s+to|(?:a\s+)?part\s+of|included\s+(?:in|within)|within|covered\s+by|(?:collected|paid|billed|charged)\s+(?:through|with|in|to))\s+(?:(?:your|the|each|every|their|our|all)\s+)?(?:[\p{L}'\u2019-]+\s+){0,2}?(?:(?:school|term|tuition|course|annual|membership|club|student|programme|program)\s+(?:fees?|bills?|dues|invoices?|account)|fees|tuition|dues)\b/iu;
const PREMIUM_WORDS = /\b(?:premiums?|contributions?)\b/i;
/** A sentence about paying for the cover itself, not a benefit: "this cover", "this policy", "the cover's cost" ("The school
 * charges each family for this cover"). "The policy covers hospital fees" is a benefit and is not one. */
/** Fees or charges the cover pays ("This policy pays hospital charges", "covers school fees", "up to S$200 a day for
 * hospital charges"): the object of a paying verb within five words is a benefit, not the cover's price. Only that phrase
 * is set aside; the rest of the sentence is still read (second Critic #1131). */
const BENEFIT_FEES = /\b(?:pays|paid\s+out|covers|reimburs\w*|up\s+to|limit\w*)\b(?:\W+(?!(?:fees?|tuition|charge[sd]?)\b)\w+){0,5}?\W+(?:fees?|tuition|charge[sd]?)\b/gi;
const THIS_COVER = /\bthis\s+(?:cover|coverage|insurance|policy|plan|scheme)\b|\b(?:cover|policy|plan|insurance)'s\b/i;
const PREMIUM_OR_COST = /\b(?:premiums?|contributions?)\b|\b(?:the|this|its)\s+cost\b/i; // never "up to cost", "at cost"
/** A premium amount anywhere else in the document (PDF tables split label and figure across lines): "Premium for dependants:
 * S$420 a year", "Dependant cover: S$35 per month", "Top-up premium S$200 is deducted via GIRO" (TE2 #956). */
// Any lettered or symbol currency, not only Singapore's: a UK school's "Dependant cover: £35 per month" vetoes too (TE2 round 66).
const MONEY = String.raw`(?:[A-Z]{0,2}\$|RM|Rp|MYR|SGD|USD|GBP|EUR|AUD|NZD|HKD|CAD|INR|PHP|IDR|CHF|JPY|SEK|NOK|DKK|ZAR|KRW|THB|\u00a3|\u20ac|\u20b9|\u20b1|\u00a5)\s?\d`;
const PREMIUM_AMOUNT = new RegExp(String.raw`\b(?:premiums?|contributions?|giro|deducted|payable|instal(?:l)?ments?)\b[^.;]{0,60}?${MONEY}`, "i");
/** A figure followed by a premium word on its own line ("S$200 premium deducted"): never across lines, where the next
 * line's heading is a different thing. */
const AMOUNT_THEN_PREMIUM = new RegExp(String.raw`${MONEY}[\d,.]*[^.;\n]{0,40}?\b(?:premiums?|contributions?|giro|deducted|payable)\b`, "i");
const RECURRING_AMOUNT = new RegExp(String.raw`${MONEY}[\d,.]*\s*(?:(?:per|a|an|each|\/)\s*(?:month|year|annum|quarter|mth|yr)\b|(?:monthly|annually|yearly|quarterly|p\.?\s?a\.?)(?![a-z]))`, "i");
/** A line that is a benefit's limit, told by its limit word (Critic #1006: "Dental: S$12 a month" is a price, not a limit). */
const BENEFIT_LIMIT_LINE = /\b(?:up\s+to|limits?|sub-?limits?|maximum|max\.?|reimburs\w*)\b/i;
/** ...unless it also names a cost or how one is bought: "Top-up plan up to S$200 a year, deducted from salary". Whose limit it
 * is ("for Ana Reed (employee)", "per insured member", "per family member") is not a payer (TE2 #1006). */
const COST_LINE = /\b(?:premiums?|contributions?|costs?|charge[sd]?|charging|fees?|rates?|price|payable|pay|paid|billed|levied|giro|deduct\w*|salary|payroll|optional|voluntary|additional|top-?up|buy|purchase\w*|plans?)\b/i;
/** "Group hospital plan: up to S$80,000 each year": the kind of cover, not a plan for sale (TE2 round 165 #3). "Top-up plan"
 * and "Plan B" stay a price's words. */
const KIND_PLAN = /^(\s*(?:(?:group|basic|your)\s+)*(?:(?:hospital(?:i[sz]ation)?|surgical|medical|health|dental|outpatient|clinical|specialist|accident|(?:and|&))\s+)*(?:hospital(?:i[sz]ation)?|surgical|medical|health|dental|outpatient|clinical|specialist|accident))\s+plan(?=\s*:)/i;
/** Two recurring figures on one line: a limit and a price ("Up to S$20,000 a year for Cal (child) at S$8 a month"; TE2 + Critic #1006). */
const TWO_RECURRING = new RegExp(`${RECURRING_AMOUNT.source}[\\s\\S]*?${RECURRING_AMOUNT.source}`, "i");
/** Anything paid by or from someone the line does not show is the employer ("payable by the member", "borne by Mr Tan",
 * "deducted from your pay"); the insurer paying benefits ("payable by the insurer", "by the Company", "by us") is not a
 * payer of premium (Critic #956). */
const OTHER_PAYER = /\b(?:paid|payable|borne|funded|deducted|recovered|collected|charged)\s+(?:for\s+)?(?:in\s+full\s+|fully\s+)?(?:by|from)\s+(?!(?:the\s+|your\s+)?(?:(?:scheme\s+|plan\s+)?sponsor|employer|school|college|university|(?:trade\s+)?union|association|club|insurer|company|insurance\s+company)\b|us\b|we\b)\S/i;
/** Extra cover the household can add or buy: "Additional cover", "Dependant cover can be added", "optional top-up plan". */
const EXTRA_COVER = /\b(?:additional|dependa?ants?|spouse|child(?:ren)?|top-?up|optional|voluntary)\b[^.;]{0,40}\b(?:cover|coverage|plan|benefits?)\b[^.;]{0,80}\b(?:pay\w*|paid|cost\w*|rates?|premiums?|charges?|added|buy|purchase\w*)\b/i;
/** Any other line about a premium or what the household might pay or buy. The employer-paid reason is given only when the
 * employer line is the document's only word on premiums: wordings name other payers too many ways to list ("charged to
 * you", "billed to employee", "Optional dependant cover available"), so anything more keeps the upload ask (TE2 #956). */
const OTHER_PREMIUM_TALK = /\b(?:premiums?|contributions?|charge[sd]?\s+to|billed|billing|costs?\s+(?:of|for)\s+(?:the\s+)?(?:dependa|spouse|child|family|cover|additional|extra)\w*|buy|purchase\w*|optional|extra|additional|top-?up|voluntary|giro|deducted|deductions?|instal(?:l)?ments?|(?:own|member's|employee's|their|your|his|her)\s+expense|settles?|at\s+(?:the\s+)?(?:member|employee)'s)\b/i;
/** A document's employerPaid and payer fields from premiumPayer. */
const payerOf = (payer: string | null): { employerPaid: boolean; payer?: string } => payer ? { employerPaid: true, payer } : { employerPaid: false };
export function employerPaysPremium(text: string): boolean {
  return premiumPayer(text) !== null;
}
/** "The school pays the premium.", a whole sentence with nothing else in it, is the same statement the other way round (TE2
 * round 161 #3): read as "The premium is paid by the school.", so every rule here meets one form of it. "The school pays the
 * premium for the first year", "pays half the premium" and "Your employer pays the premium and deducts it" stay as printed. */
const PAYS_IT = new RegExp(String.raw`(?<=^|(?<!,)\n|[.;])([ \t]*)(${PAYER_NAME})[ \t]+(?:pays|(?:has|have)[ \t]+paid|is[ \t]+paying)[ \t]+(?:for[ \t]+)?(?:all[ \t]+(?:of[ \t]+)?|the[ \t]+(?:full|whole|entire)[ \t]+)?(?:the[ \t]+|your[ \t]+|this[ \t]+)?(?:policy[ \t]+)?premiums?(?:[ \t]+in[ \t]+full)?(?:[ \t]+for[ \t]+(?:(?:all|each|every)[ \t]+)?(?:(?:of[ \t]+)?(?:its|the|our|their)[ \t]+)?(?:members?|pupils?|students?|players?))?[ \t]*(?=[.;\n]|$)`, "gi");
/** A line that runs on in lower case is not the whole sentence ("The school pays the premium / for the first year"). */
/** "Members repay it in their dues.", "Parents reimburse the school." (Critic on #1623): the household pays after all. Never a
 * claim paid by mistake ("You must repay any claim paid in error"), nor "Members contribute nothing". */
const PAID_BACK = /\b(?:you|members?|parents?|guardians?|pupils?|students?|players?|families|employees|staff)\s+(?:(?:must|will|should|then|each|have\s+to|need\s+to|are\s+(?:asked|required)\s+to)\s+){0,2}(?:repay|reimburse|refund|pay\s+(?:(?:it|this|the\s+\p{L}+)\s+)?back|contribute)\b(?![^.;\n]{0,80}\b(?:claims?|claimed|benefits?|overpa\w+|error|mistake|fraud\w*|expenses|treatment|nothing|no|not)\b)/iu;
/** "This plan is paid for by the school.", also a whole sentence (TE2 round 203 #4). */
const PLAN_PAID = new RegExp(String.raw`(?<=^|(?<!,)\n|[.;])([ \t]*)(?:this|the|your)[ \t]+(?:(?:group|school|student|insurance|accident)[ \t]+){0,2}(?:plan|policy|cover(?:age)?|insurance|scheme)[ \t]+(?:is|has[ \t]+been)[ \t]+(?:(?:fully|entirely|wholly)[ \t]+)?paid[ \t]+for[ \t]+(?:in[ \t]+full[ \t]+)?by[ \t]+(${PAYER_NAME})[ \t]*(?=[.;\n]|$)`, "gi");
/** A line that runs on in lower case is not the whole sentence. */
const wholeSaid = (text: string, sentence: RegExp) => text.replace(sentence, (whole: string, before: string, payer: string, _name: string, at: number) => (/^\n[ \t]*\p{Ll}/u.test(text.slice(at + whole.length)) ? whole : `${before}The premium is paid by ${payer.toLowerCase()}`));
const paidByForm = (text: string) => wholeSaid(wholeSaid(text, PLAN_PAID), PAYS_IT);
/** Who the document says pays the premium ("employer", "school", "scheme sponsor"), by the rules above; null when it does
 * not say so plainly, or names two different payers. */
export function premiumPayer(printed: string): string | null {
  const text = paidByForm(printed);
  // A cost printed in points alone (pointsOnlyCost) still meets every money veto below, read without its points lines
  // (pointsOnlyCost found them money-free, "deducted from your flex allowance" included): a priced plan beside it ("Plan B: S$40 a month") is money
  // (Critic, PR 1216).
  if (pointsOnlyCost(text)) return moneyVetoes(text.split("\n").filter((l) => !POINTS_COST.test(l.trim())).join("\n")) ? null : POINTS_PAYER;
  // Veto checks read the document as one run of text, so a label and its figure on separate lines are seen together.
  const joined = joinedRun(text);
  const runs = joined.split(/(?<=[.;])\s+/);
  if (moneyVetoes(text)) return null;
  if (runs.some((s) => PREMIUM_WORD.test(s) && !EMPLOYER_PAYS_IN_RUN.test(s) && /\b(?:paid|payable|borne|funded|deducted)\b/i.test(s) && SELF_PAYS_PARTY.test(s))) return null;
  // Any premium said to be paid by or from someone who is not the employer ("payable by the member", "borne by Mr Tan").
  if (runs.some((s) => OTHER_PAYER.test(s) || EXTRA_COVER.test(s))) return null;
  const lines = text.split(/(?<=[.;])\s+|\n+/);
  if (lines.some((s) => !EMPLOYER_PAYS.test(s) && OTHER_PREMIUM_TALK.test(s))) return null;
  if (!lines.some((s) => EMPLOYER_PAYS.test(s) && !EMPLOYER_HEDGE.test(s))) return null;
  // The premium passed back to the household, in a sentence about the premium or its cost, or one naming a payer.
  const payerWords = new Set(lines.map((s) => EMPLOYER_PAYS.exec(s)?.[1]?.toLowerCase().split(/\s+/).pop()).filter((x): x is string => !!x));
  const namesPayer = (s: string) => [...payerWords].some((w) => new RegExp(`\\b${w}\\b`, "i").test(s));
  const passedOn = (s: string) => ADDED_TO_FEES.test(s) || PAID_BACK.test(s) || ((PREMIUM_OR_COST.test(s) || namesPayer(s)) && PASSED_ON.test(s)) || (PREMIUM_WORDS.test(s) && PASSED_ON_FEES.test(s))
    || (THIS_COVER.test(s) && (PASSED_ON.test(s) || PASSED_ON_FEES.test(s.replace(BENEFIT_FEES, ""))));
  if (lines.some(passedOn)) return null;
  // Every line that names a payer names the same one: two payers on one document is not said plainly.
  const payers = new Set(lines.map((s) => EMPLOYER_PAYS.exec(s)?.[1]).filter((x): x is string => !!x).map((x) => x.toLowerCase().replace(/\s+/g, " ").replace(/^(?:plan|scheme) sponsor$/, "scheme sponsor").replace(/^sponsor$/, "scheme sponsor").replace(/^trade union$/, "union")));
  return payers.size === 1 ? [...payers][0] : null;
}
const joinedRun = (text: string) => text.replace(/[^\S\n]*\n\s*/g, " \u2028 ").replace(/[^\S\u2028]+/g, " ");
/** premiumPayer's money vetoes: a member pays, a premium with a money figure, or a recurring figure that is not a benefit
 * limit. A recurring figure vetoes unless its line is a benefit limit ("Hospital: up to S$20,000 a year for Ana Reed
 * (employee)") naming no cost (TE2 #1006: group certificates print yearly limits). A line with no limit word ("Outpatient:
 * S$500 per year", "Dental: S$12 a month") still vetoes: it may be a price (Critic #1006). */
function moneyVetoes(text: string): boolean {
  const joined = joinedRun(text);
  const recurring = text.split(/\n+/).some((l) => RECURRING_AMOUNT.test(l) && !(BENEFIT_LIMIT_LINE.test(l) && !COST_LINE.test(l.replace(KIND_PLAN, "$1")) && !TWO_RECURRING.test(l)));
  return SELF_PAYS_ANY.test(joined) || PREMIUM_AMOUNT.test(joined) || AMOUNT_THEN_PREMIUM.test(text) || recurring;
}
/** premiumPayer's answer for a cost printed only in points or credits. */
export const POINTS_PAYER = "points";
const POINTS_COST = /^[^\S\n]*(?:[A-Za-z][A-Za-z ]{0,30}?[^\S\n])?(?:costs?|premiums?|prices?|contributions?)\b[^\S\n]*(?:\((?:yearly|annual|monthly|per\s+\w+)\)[^\S\n]*)?[:\-\u2013][^\S\n]*\d[\d,]*(?:\.\d+)?[^\S\n]+(?:(?:flex(?:ible)?|benefits?|wellness)[^\S\n]+)?(?:points|credits)\b/i;
/** "(deducted from your flex allowance)", ", from your flex points": where the points come from, never money. */
const POINTS_SOURCE = /[,(]?\s*(?:deducted\s+|taken\s+|paid\s+)?from\s+(?:your\s+|the\s+)?(?:flex(?:ible)?\s+)?(?:benefits?\s+)?(?:points|credits|allowance|wallet|account)(?:\s+(?:balance|allowance|wallet))?\s*\)?\s*\.?$/i;
/** A line about what is paid for the cover: a cost, premium, price, contribution, charge, deduction or payer word, but not
 * a benefit that is payable ("Death benefit payable: …"). */
const COST_LINE_WORD = /\b(?:costs?|premiums?|prices?|contributions?|charge[sd]?|charging|deduct\w*|borne|billed|fees?)\b/i;
const PAY_WORD = /\bpa(?:y|ys|id|yable|yment|ying)\b/i;
const BENEFIT_PAYABLE = /\b(?:benefits?|sum\s+(?:insured|assured)|limits?|claims?)\b/i;
const REWARDS = /\b(?:earn\w*|redeem\w*|redemption|loyalty|rewards?|miles)\b/i;
/** Whether every line that says what is paid for the cover prints a cost in points or credits only ("Cost: 120 flex points
 * (deducted from your flex allowance)"), with nothing else on it: no money, no other figure, no payer, charge or top-up
 * (Critic, PR 1216: "Dependants: premium payable by the employee", "Total premium: 1,200", "Excess points are charged at 1
 * point = 1 dollar" beside a points line are money the household may pay). Never on a rewards page, and never where the
 * document says the employer pays the premium (that line is said instead). Pure. */
export function pointsOnlyCost(text: string): boolean {
  if (EMPLOYER_PAYS.test(text) || REWARDS.test(text)) return false;
  const lines = text.split(/\n+|;\s*/).map((l) => l.trim()).filter(Boolean);
  const costLines = lines.filter((l) => COST_LINE_WORD.test(l) || (PAY_WORD.test(l) && !BENEFIT_PAYABLE.test(l)));
  const pointsLine = (l: string) => {
    const m = POINTS_COST.exec(l);
    if (!m) return false;
    const rest = l.slice(m[0].length).replace(POINTS_SOURCE, "");
    return !/\d|[$\u00a3\u20ac\u00a5\u20b9]/.test(rest) && !/\b(?:cash|salary|payroll|top-?up|card|giro|out[- ]of[- ]pocket|balance|shortfall|excess|beyond|above|charge\w*|payable|pays?|paid|borne|member|employee|spouse|dependan?ts?)\b/i.test(rest);
  };
  return costLines.length > 0 && costLines.every(pointsLine);
}
/** Words that say a policy has ended, said of it rather than of what may happen: "terminated with effect from", "cancelled
 * your policy", "surrendered on", "void from inception", "no longer in force", an undated "has lapsed" (Critic R293 H1). */
export const ENDED_WORDS = /\b(?:terminated|cancell?ed|surrendered)\b|\bvoid\s+(?:from|ab\s+initio)\b|\bno\s+longer\s+in\s+force\b|\b(?:has|had|have)\s+(?:been\s+)?lapsed\b|\blapsed\s+on\b/i;
type RecordKey = Pick<PremiumRecordRow, "policy_id" | "policy_number" | "product_name" | "amount" | "insurer"> & Pick<Partial<PremiumRecordRow>, "notes">;
const productKey = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isoOfDay = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
/** How many times a year a premium is paid, for the frequency words a premium line prints, exactly as listed: any other
 * wording ("6-monthly", "Bi-monthly", "Annual (paid by employer)", "10 years") gives none, so the premium is left out
 * rather than multiplied by the first word known (TE pr158 F1). */
const PERIODS_PER_YEAR: [RegExp, number][] = [
  [/^(?:monthly|per month|a month|bulanan)$/, 12],
  [/^(?:quarterly|per quarter)$/, 4],
  [/^(?:half yearly|semi annual|semi annually)$/, 2],
  [/^(?:yearly|annual|annually|per annum|p a|pa|a year|per year|tahunan)$/, 1],
  [/^(?:weekly)$/, 52],
  [/^(?:fortnightly)$/, 26],
];
export function premiumsPerYear(frequency: string | null | undefined): number | null {
  const f = (frequency ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return PERIODS_PER_YEAR.find(([re]) => re.test(f))?.[1] ?? null;
}
/** Every word of the shorter name is in the longer, and the shorter has two words or more: "Term Shield", "Lionrock Life
 * Term Shield", "Term Shield Plan (with rider)" may all be one policy (TE pr158 F2); "Plan" alone says nothing (TE O3). */
function maySameProduct(a: string | null | undefined, b: string | null | undefined) {
  const x = productKey(a).split(" ").filter(Boolean), y = productKey(b).split(" ").filter(Boolean);
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return short.length >= 2 && short.every((w) => long.includes(w));
}
/** A printed number's letters and digits with the zeros that lead its digits dropped: "LT-00918273" and "LT918273". */
const numberKey = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]+/g, "").replace(/(^|[A-Z])0+(?=\d)/g, "$1");
type PolicyHint = { number: string | null; product: string | null; amounts?: number[]; insurer?: string | null };
/** Whether two premiums are one policy's: "same" when both print a number and the numbers may be one (#152
 * samePolicyNumber, or equal without leading zeros); "different" when both print numbers that differ, whatever their names
 * say (TE O1, O4), unless their amount and insurer are the same; otherwise "maybe" when the names may be one product, the amounts are equal, or the insurer is the same
 * (Critic R284 H1, TE O2), and "different" when nothing links them. */
function samePolicy(a: PolicyHint, b: PolicyHint): "same" | "maybe" | "different" {
  const sameAmount = (a.amounts ?? []).some((x) => (b.amounts ?? []).some((y) => Math.abs(x - y) < 0.005));
  const sameInsurer = !!a.insurer && !!b.insurer && canonicalDeathInsurer(a.insurer) === canonicalDeathInsurer(b.insurer);
  // Numbers that differ are two policies, unless the amount and the insurer are the same: a record may print a receipt or
  // contract number instead of the policy's (Critic R294 H1). Two identical plans of one insurer are then named, not added.
  if (a.number && b.number) return samePolicyNumber(a.number, b.number) || numberKey(a.number) === numberKey(b.number) ? "same" : sameAmount && sameInsurer ? "maybe" : "different";
  if (maySameProduct(a.product, b.product)) return "maybe";
  if (sameAmount || sameInsurer) return "maybe";
  return "different";
}
/** Why a table premium was left out, for the note: its document may not show what is paid now, it may be a policy whose
 * premium is already counted, two documents give it a premium, or how often or in what currency it is paid is not plain. */
/** What a left-out premium's document does not say, when it is exactly one thing. */
export type Unsaid = "frequency" | "currency";
export type TableLeftOut = { name: string; why: "not_current" | "maybe_counted" | "two_documents" | "unclear" | "unread" | "unread_old" | "employer_paid" | "lapsed" | "paid_up" | "premium_age" | "premium_years" | "cancelled" | "surrendered" | "lapse_notice" | "matured" | "ended";
  /** With employer_paid: who the document prints pays ("school"); "employer" when not given. */
  payer?: string };

/** A list in a Payments note: up to four with "and" before the last ("A, B and C"), else the first four and how many more
 * there are ("A, B, C, D and 2 more"). Nothing a total leaves out is dropped from its note without being counted (TE, #719);
 * a short list never reads "A, B" without its "and" (TE2 round 108 #5). */
export const firstFourAndMore = (parts: string[]) => parts.length > 4
  ? parts.slice(0, 4).join(", ") + " and " + (parts.length - 4) + " more"
  : parts.length < 2 ? parts.join("") : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];

/** A cover left out of a total that still leaves it whole: a lapsed policy is no longer paid, and one the employer pays is
 * never paid by the household, so neither makes the total "so far" (TE2 #984 LOW). */
export function leftOutKeepsTotal(why: TableLeftOut["why"]): boolean {
  return why === "lapsed" || why === "employer_paid" || why === "paid_up" || why === "premium_age" || why === "premium_years" || why === "cancelled" || why === "surrendered" || why === "lapse_notice" || why === "matured" || why === "ended";
}

/** "The employer pays the premium for <name>, as its document prints.": a person whose only premiums are paid by an
 * employer is told that in one line, not "no total yet" with the reason folded away (TE2 round 40 #5). Pure. */
export function employerPaidLine(names: string[], payer = "employer"): string {
  const list = [...new Set(names)];
  if (payer === POINTS_PAYER) return list.length === 1 ? `The cost of ${list[0]} is printed in points, not money.` : `The costs of ${firstFourAndMore(list)} are printed in points, not money.`;
  return list.length === 1 ? `The ${payer} pays the premium for ${list[0]}, as its document prints.` : `The ${payer} pays the premiums for ${firstFourAndMore(list)}, as their documents print.`;
}
/** employerPaidLine for each payer named ("The school pays… The employer pays…"). Pure. */
export function paidByOthersLine(leftOut: TableLeftOut[]): string {
  const payers = [...new Set(leftOut.map((x) => x.payer ?? "employer"))];
  return payers.map((p) => employerPaidLine(leftOut.filter((x) => (x.payer ?? "employer") === p).map((x) => x.name), p)).join(" ");
}

/** The Payments note for premiums the household's documents print but the total leaves out, each with its reason. `also`:
 * the note follows another "leaves out" sentence. Pure. */
export function tableLeftOutNote(tableLeftOut: TableLeftOut[], unsaid: Map<string, Unsaid>, also: boolean): string | null {
  const WHY: Record<TableLeftOut["why"], [string, string]> = {
    not_current: ["the premium its document prints may not be what is paid now", "the premiums their documents print may not be what is paid now"],
    maybe_counted: ["it may be the policy of a premium already counted, so it is not added again", "they may be policies whose premiums are already counted, so they are not added again"],
    unclear: ["its document does not say plainly how often, or in what currency, the premium is paid", "their documents do not say plainly how often, or in what currency, the premiums are paid"],
    two_documents: ["two of its documents print a premium, and which is current is not known", "two of their documents print a premium, and which is current is not known"],
    unread: ["no premium could be read from its documents", "no premium could be read from their documents"],
    employer_paid: ["its document prints that the employer pays the premium", "their documents print that the employer pays the premiums"],
    lapsed: ["its document prints that the policy lapsed", "their documents print that the policies lapsed"],
    paid_up: ["its document prints that it is paid up, with no further premiums due", "their documents print that they are paid up, with no further premiums due"],
    // TE2 on PR 1300: "PREMIUMS PAYABLE TO AGE 65" is not "paid up" in the page's words.
    premium_age: ["its premiums stopped at the age its document prints", "their premiums stopped at the ages their documents print"],
    premium_years: ["the years its document says premiums are paid for are over", "the years their documents say premiums are paid for are over"],
    cancelled: ["the insurer's letter says it was cancelled", "the insurer's letters say they were cancelled"],
    surrendered: ["the insurer's letter says it was surrendered", "the insurer's letters say they were surrendered"],
    lapse_notice: ["the insurer's notice says it lapsed", "the insurer's notices say they lapsed"],
    matured: ["the insurer's letter says it has matured", "the insurer's letters say they have matured"],
    ended: ["the insurer's letter says it has ended", "the insurer's letters say they have ended"],
    unread_old: ["no premium could be read from its documents, which may not show the policy as it is now", "no premium could be read from their documents, which may not show the policies as they are now"],
  };
  const POINTS_WHY: [string, string] = ["its document prints its cost in points, not money", "their documents print their costs in points, not money"];
  // A premium left out for one plain reason says that reason: "does not say how often", never "how often, or in what
  // currency" beside a chat answer that shows the currency (live check, 12 Dec).
  const UNSAID: Record<Unsaid, [string, string]> = {
    frequency: ["its document does not say how often the premium is paid", "their documents do not say how often the premiums are paid"],
    currency: ["its document does not say in what currency the premium is paid", "their documents do not say in what currency the premiums are paid"],
  };
  const namesOf = (xs: TableLeftOut[]) => [...new Set(xs.map((x) => x.name))];
  // Four are named; any more are counted ("and 2 more"), never dropped: every left-out premium is accounted for (TE, #719).
  const part = (names: string[], words: [string, string]) => names.length ? firstFourAndMore(names) + ": " + words[names.length === 1 ? 0 : 1] : null;
  return (Object.keys(WHY) as TableLeftOut["why"][]).flatMap((why) => {
    const of = tableLeftOut.filter((x) => x.why === why);
    if (why === "employer_paid") return [...new Set(of.map((x) => x.payer ?? "employer"))].map((p) => part(namesOf(of.filter((x) => (x.payer ?? "employer") === p)), (p === POINTS_PAYER ? POINTS_WHY : WHY[why].map((w) => w.replace("the employer", "the " + p))) as [string, string]));
    if (why !== "unclear") return [part(namesOf(of), WHY[why])];
    return [part(namesOf(of.filter((x) => !unsaid.has(x.name))), WHY.unclear), ...(Object.keys(UNSAID) as Unsaid[]).map((u) => part(namesOf(of.filter((x) => unsaid.get(x.name) === u)), UNSAID[u]))];
  }).filter(Boolean).map((part, i) => (i === 0 ? "The total " + (also ? "also " : "") + "leaves out " : "It also leaves out ") + part + ".").join(" ") || null;
}


/** Premiums the household's own policy documents print, for policies no premium record covers (28 Oct: a schedule printing
 * its instalment premium and "Payment Frequency : Monthly" had no premium record, so Home said "Not known yet"). Only a
 * premium the benefit table has checked against its page is used (one plain premium line for this life, check.ts), and only
 * when what is paid now is certain; anything unsure is left out, never guessed:
 * - a stated currency, and a payment frequency from an exact list (premiumsPerYear);
 * - never a document whose pages say the policy lapsed or ended (Critic R284 H2, M1); a printed period that has ended, or an
 *   old start, never drops it: every policy on file is in force (DC, 31 Oct);
 * - a page that prints a different first-year premium gives the first-year figure while today is in the first policy year,
 *   and the other figure after, counted from the cover's own start date or the policy start that page labels; with neither
 *   it is left out, as a document's period may start at a renewal or a letter (Critic R284 M3, TE pr158 Y4);
 * - never a policy a premium record of this person may be: the same document, a policy number that may be the same, a
 *   product name whose words are all in the other's, the same amount, or the same insurer with no numbers to tell them
 *   apart (Critic R284 H1, TE pr158 F2);
 * - one premium per document and amount (one premium printed on two pages, or quoted by two covers, is one), and none at
 *   all for a policy two documents give a premium (a renewal may have changed it) (TE pr158 F3, Critic R284 M2).
 * `today` is a day count in Singapore (lib/benefit-table/dates.ts singaporeDay). `leftOut` names every premium left out for
 * being unsure, with why, for the note: an unsure drop is never silent, so the total never looks complete without it. */
export function tablePremiumItems(covers: TablePremiumCover[], records: RecordKey[], member: { id: string }, today: number,
  documents: Map<string, TablePremiumDocument> = new Map()): { items: PremiumItem[]; leftOut: TableLeftOut[]; unsaid: Map<string, Unsaid>; upcoming: PremiumItem[] } {
  const seen = new Set<string>(), leftOut: TableLeftOut[] = [];
  // The one thing a left-out premium's document does not say, when it is only one: the note then names it exactly.
  const unsaid = new Map<string, Unsaid | null>();
  const unclear = (name: string, what: Unsaid | null) => { leftOut.push({ name, why: "unclear" }); unsaid.set(name, unsaid.has(name) && unsaid.get(name) !== what ? null : what); };
  const found: { cover: TablePremiumCover; name: string; item: PremiumItem }[] = [];
  // The one first-year line a page prints is the policy's whole first-year premium, whichever of its plans' rows carries it
  // (check.ts gives it to every cover with a premium on that page): it is counted once, never once per plan (3 Nov: a
  // schedule's basic plan and rider each carried the page's first-year premium, and Home counted it twice). Grouped by
  // document, page, figure and currency; settled after the loop (sharedFirstYear).
  const firstYear = new Map<string, { item: PremiumItem; name: string; later: number; frequency: string; perYear: number; anniversary: number; number: string | null }[]>();
  const noStart: { key: string; name: string; number: string | null; frequency: string; cover: TablePremiumCover; documentId: string; currency: string; perYear: number }[] = [];
  // Rows whose first policy year has ended (today is on or past the anniversary): they count their own later premium, and a
  // plan row of the same page that carries the same first-year line but prints no start of its own is part of that one
  // policy, so it counts its own later premium too (a rider dropped after the first anniversary, a 27 Nov trace).
  const pastAnniversary = new Map<string, { number: string | null; frequency: string }>();
  for (const c of covers) {
    if (c.premium == null || !(c.premium > 0) || c.ended) continue;
    const documentId = c.source?.documentId;
    if (!documentId) continue;
    const doc = documents.get(documentId);
    const name = c.product?.trim() || (doc?.insurer ? doc.insurer + " policy" : "one policy");
    const amounts = [c.premium, c.firstYearPremium].filter((x): x is number => x != null);
    const hint = { number: c.policyNumber ?? doc?.policyNumber ?? null, product: c.product, amounts, insurer: doc?.insurer ?? null };
    // A record from this document, or with this policy's number, is this premium: it is already counted. One that may be
    // this policy is not added again, and the note says so (TE O1-O4).
    // A rider's own record (a rider filed as its own document) is only that rider's premium: it is this cover's only when it
    // is the same document or the cover is that rider by name, never the base plan because it prints the base policy's
    // number (TE2 #954: the base plan's S$900 vanished with no note).
    const overlap = records.map((r) => r.policy_id === documentId ? "same"
      : isRiderOwnPremium(r.notes) ? (sameRiderName(r.product_name, c.product) || sameRiderName(r.product_name, c.cover) ? "same" : "different")
      : samePolicy(hint, { number: r.policy_number, product: r.product_name, amounts: [Number(r.amount)], insurer: r.insurer }));
    if (overlap.includes("same")) continue;
    if (overlap.includes("maybe")) { leftOut.push({ name, why: "maybe_counted" }); continue; }
    // A rider the schedule marks as lapsed on its own row: its premium is not added, and the note names the rider.
    if (c.notInForce) { leftOut.push({ name: c.cover?.trim() && c.cover.trim() !== name ? c.cover.trim() + " (" + name + ")" : name, why: "not_current" }); continue; }
    const key = documentId + "|" + c.premium;
    if (seen.has(key)) continue;
    seen.add(key);
    const currency = statedCurrencyCode(c.premiumCurrency === undefined ? c.currency : c.premiumCurrency);
    const perYear = premiumsPerYear(c.premiumFrequency);
    // No frequency printed at all, with the currency known: "does not say how often". A frequency that is printed and
    // counted, with no currency: "does not say in what currency". Anything else (a printed frequency that names no
    // period, or both missing) keeps the wider wording.
    // One trip's premium is paid once: listed with its dates, never in a total (TE2 round 200 #1).
    const [from, to] = c.startDate && c.endDate ? [c.startDate, c.endDate] : [c.documentPeriodFrom, c.documentPeriodTo], tripFrom = printedDay(from ?? null), tripTo = printedDay(to ?? null);
    if (currency && !c.premiumFrequency?.trim() && c.documentKind === "personal_proof" && !doc?.lapsedOrEnded && !doc?.paidUp && c.firstYearPremium == null && oneTrip(c.product, tripFrom, tripTo)) {
      found.push({ cover: c, name, item: { id: "table:" + documentId + ":" + productKey(c.product), policy_id: documentId, family_member_id: member.id, insurer: doc?.insurer ?? null, product_name: c.product,
        policy_number: c.policyNumber ?? null, frequency: null, payment_date: null, period_start: isoOfDay(tripFrom!), period_end: isoOfDay(tripTo!), created_at: "", notes: null,
        amount: c.premium, currency, currencyStated: true, shared: false, cash: null, medisave: null, total: c.premium, annual: c.premium, monthly: c.premium / 12, cashAnnual: null, medisaveAnnual: null,
        oneOff: true, shortPeriod: false, fromTable: true, source_role: doc?.role ?? null, detail: null } });
      continue;
    }
    if (!currency || !perYear || !c.premiumFrequency) { unclear(name, currency && !c.premiumFrequency?.trim() ? "frequency" : !currency && perYear && c.premiumFrequency ? "currency" : null); continue; }
    // A printed period that has ended, or an old start, never drops a premium: every policy on file is in force (DC, 31 Oct).
    // Only a personal schedule or certificate shows what is paid now: never a letter, a wording or a bill (Critic R293 H1).
    const page = (c.premiumSource ?? c.source).page;
    // A policy its document prints as paid up has no premium now (TE2 round 89 #1): left out and said to be.
    if (doc?.paidUp && c.documentKind === "personal_proof") { leftOut.push({ name, why: doc.premiumAge ? "premium_age" : doc.premiumYears ? "premium_years" : "paid_up" }); continue; }
    if (doc?.lapsedOrEnded || doc?.endedPages?.includes(page) || c.documentKind !== "personal_proof") { leftOut.push({ name, why: "not_current" }); continue; }
    let amount = c.premium, detail: string | null = null;
    if (c.premiumNote || c.firstYearPremium != null) {
      const start = printedDay(c.startDate ?? c.firstYearFrom ?? null);
      // A plan row that carries the page's first-year line but prints no start of its own is part of that one first-year
      // premium when another row of the same page counts it: settled after the loop, never named as left out while the
      // same premium is in the total (live check #560: a rider row on a critical-illness schedule).
      if (c.firstYearPremium != null && start == null) { noStart.push({ key: [documentId, page, c.firstYearPremium, currency].join("|"), name, number: c.policyNumber ? numberKey(c.policyNumber) : null, frequency: c.premiumFrequency, cover: c, documentId, currency, perYear }); continue; }
      if (c.firstYearPremium == null || start == null) { leftOut.push({ name, why: "not_current" }); continue; }
      const next = new Date(start * 86_400_000); next.setUTCFullYear(next.getUTCFullYear() + 1);
      const anniversary = next.getTime() / 86_400_000;
      if (today >= anniversary) pastAnniversary.set([documentId, page, c.firstYearPremium, currency].join("|"), { number: c.policyNumber ? numberKey(c.policyNumber) : null, frequency: c.premiumFrequency });
      if (today < anniversary) { amount = c.firstYearPremium; detail = "first policy year; " + formatMoney(c.premium, currency) + " " + c.premiumFrequency.toLowerCase() + " from " + longDate(isoOfDay(anniversary)); }
    }
    const annual = amount * perYear;
    found.push({ cover: c, name, item: { id: "table:" + documentId + ":" + productKey(c.product), policy_id: documentId, family_member_id: member.id, insurer: doc?.insurer ?? null, product_name: c.product,
      policy_number: c.policyNumber ?? null, frequency: c.premiumFrequency, payment_date: null, period_start: null, period_end: null, created_at: "", notes: null,
      amount, currency, currencyStated: true, shared: false, cash: null, medisave: null, total: amount, annual, monthly: annual / 12, cashAnnual: null, medisaveAnnual: null,
      oneOff: false, shortPeriod: false, fromTable: true, source_role: doc?.role ?? null, detail } });
    if (detail) {
      const key = [documentId, page, c.firstYearPremium, currency].join("|");
      const start = printedDay(c.startDate ?? c.firstYearFrom ?? null)!, next = new Date(start * 86_400_000); next.setUTCFullYear(next.getUTCFullYear() + 1);
      firstYear.set(key, [...(firstYear.get(key) ?? []), { item: found[found.length - 1].item, name, later: c.premium, frequency: c.premiumFrequency, perYear,
        anniversary: next.getTime() / 86_400_000, number: c.policyNumber ? numberKey(c.policyNumber) : null }]);
    }
  }
  // A first-year line several plans carry is one premium: counted once, for plans paid as often from one anniversary and on
  // one policy. When they are paid at different frequencies, how often the first-year figure is paid is not stated; when they
  // print different policy numbers, whose it is is not known: then it is left out, named, never counted twice or guessed
  // (Critic R299 H1, M2; TE pr299 F1).
  const dropped = new Set<PremiumItem>();
  for (const group of firstYear.values()) {
    if (group.length < 2) continue;
    const [head, ...rest] = group;
    const numbers = new Set(group.map((g) => g.number).filter((n): n is string => !!n));
    const one = numbers.size <= 1 && rest.every((g) => g.perYear === head.perYear && g.frequency.toLowerCase() === head.frequency.toLowerCase() && g.anniversary === head.anniversary);
    if (!one) {
      for (const g of group) { dropped.add(g.item); unclear(g.name, null); }
      continue;
    }
    for (const g of rest) dropped.add(g.item);
    head.item.detail = "first policy year; " + formatMoney(Math.round(group.reduce((x, g) => x + g.later, 0) * 100) / 100, head.item.currency!) + " "
      + head.frequency.toLowerCase() + " from " + longDate(isoOfDay(head.anniversary));
  }
  // A first-year line a row with no start shares: counted once by the row that has one. Its own premium from the second year
  // is printed per plan with no start, so no later figure is said for the policy (it would leave that plan out).
  for (const n of noStart) {
    const counted = (firstYear.get(n.key) ?? []).find((g) => !dropped.has(g.item));
    if (!counted) {
      // Its sibling's first year has ended: this plan's own later premium is part of the policy's premium now, once, for one
      // policy number and one frequency; anything less certain is left out and named.
      const past = pastAnniversary.get(n.key);
      if (past && !((n.number && past.number && n.number !== past.number) || n.frequency.toLowerCase() !== past.frequency.toLowerCase())) {
        const c = n.cover, amount = c.premium as number, annual = amount * n.perYear, doc = documents.get(n.documentId);
        found.push({ cover: c, name: n.name, item: { id: "table:" + n.documentId + ":" + productKey(c.product), policy_id: n.documentId, family_member_id: member.id, insurer: doc?.insurer ?? null, product_name: c.product,
          policy_number: c.policyNumber ?? null, frequency: c.premiumFrequency as string, payment_date: null, period_start: null, period_end: null, created_at: "", notes: null,
          amount, currency: n.currency, currencyStated: true, shared: false, cash: null, medisave: null, total: amount, annual, monthly: annual / 12, cashAnnual: null, medisaveAnnual: null,
          oneOff: false, shortPeriod: false, fromTable: true, source_role: doc?.role ?? null, detail: null } });
        continue;
      }
      leftOut.push({ name: n.name, why: "not_current" }); continue;
    }
    // As for rows with a start: one policy number and one frequency, or whose and how often is not known (Critic #563 MED-1).
    if ((n.number && counted.number && n.number !== counted.number) || n.frequency.toLowerCase() !== counted.frequency.toLowerCase()) { unclear(n.name, null); continue; }
    counted.item.detail = "first policy year";
  }
  if (dropped.size) found.splice(0, found.length, ...found.filter((f) => !dropped.has(f.item)));
  // A policy two documents give a premium (by a number, or a name, that may be one): the one whose printed period starts
  // latest is the renewal, and its premium counts (Critic R453 M1: last year's and this year's schedule). Choosing between
  // versions of one policy is reading content, never an expiry: no premium is dropped for its end date. When the starts tie
  // or one is missing, which is current is not known.
  const startOf = (c: TablePremiumCover) => {
    const starts = [printedDay(c.startDate ?? null), printedDay(c.documentPeriodFrom ?? null)].filter((x): x is number => x != null);
    return starts.length ? Math.max(...starts) : null;
  };
  const items: PremiumItem[] = [], upcoming: PremiumItem[] = [];
  // A version whose printed period starts after today (next year's schedule, uploaded early) is that policy's next premium:
  // while a version that has started is on file, that one is counted and the next is named with its start (TE2 round 47 #1).
  const started = (c: TablePremiumCover) => { const st = startOf(c); return st == null || st <= today; };
  const versionsOf = (f: (typeof found)[number], how: "sure" | "any") => found.filter((o) => o.cover.source.documentId !== f.cover.source.documentId
    && (how === "sure" ? samePolicy({ number: o.cover.policyNumber ?? null, product: o.cover.product }, { number: f.cover.policyNumber ?? null, product: f.cover.product }) === "same"
      : samePolicy({ number: o.cover.policyNumber ?? null, product: o.cover.product }, { number: f.cover.policyNumber ?? null, product: f.cover.product }) !== "different"));
  const next = new Set(found.filter((f) => !started(f.cover) && versionsOf(f, "sure").some((o) => started(o.cover) && startOf(o.cover) != null)));
  for (const f of found) {
    const { cover, name, item } = f;
    if (next.has(f)) { upcoming.push({ ...item, period_start: isoOfDay(startOf(cover)!) }); continue; }
    const others = versionsOf(f, "any").filter((o) => !next.has(o));
    if (!others.length) { items.push(item); continue; }
    // Only documents that are surely one policy (samePolicy "same") are versions; a "maybe" (one product name, no numbers)
    // may be two real policies, so neither is chosen (Critic R455).
    const sure = others.every((o) => samePolicy({ number: o.cover.policyNumber ?? null, product: o.cover.product }, { number: cover.policyNumber ?? null, product: cover.product }) === "same");
    const mine = startOf(cover), theirs = others.map((o) => startOf(o.cover));
    if (sure && mine != null && theirs.every((t) => t != null && t < mine)) items.push(item);
    else if (sure && mine != null && theirs.some((t) => t != null && t > mine) && theirs.every((t) => t != null)) continue;
    else leftOut.push({ name, why: "two_documents" });
  }
  return { items, leftOut: leftOut.filter((x, i) => leftOut.findIndex((y) => y.name === x.name && y.why === x.why) === i),
    unsaid: new Map([...unsaid].filter((e): e is [string, Unsaid] => e[1] != null)), upcoming };
}

/** This person's policies the benefit table shows from a current personal schedule or certificate, but for which no premium
 * was read and nothing counted is theirs (28 Oct: two schedules whose premium figure could not be tied to its label were
 * neither counted nor named, so the total looked complete). Each policy is named once: by document and policy number, so a
 * second numbered policy on a combined schedule is named too (Critic R300 H2); with no number, once per document, as its
 * riders cannot be told apart from other plans (TE pr163 R1b). "maybe_counted" when a counted premium may be its policy by number or product name, never by insurer alone (M1).
 * Skipped: documents the inventory lists (`namedDocumentIds`) and policies it names as missing (`named`, L1), a policy
 * whose premium the table read (tablePremiumItems names those), and a cover that has ended or whose page says it ended. */
export function unreadPremiumCovers(covers: TablePremiumCover[], counted: Pick<PremiumItem, "policy_id" | "policy_number" | "product_name" | "amount" | "insurer">[],
  documents: Map<string, TablePremiumDocument>, namedDocumentIds: Set<string>, today: number,
  named: { policy_number: string | null; product_name: string | null; insurer: string | null }[] = []): TableLeftOut[] {
  const policyOf = (c: TablePremiumCover) => {
    const number = c.policyNumber ?? documents.get(c.source?.documentId ?? "")?.policyNumber;
    // With no number printed, a document's covers cannot be told apart from a plan and its riders: one entry per document
    // (TE pr163 R1b). Numbers tell a combined schedule's policies apart (Critic R300 H2).
    return (c.source?.documentId ?? "") + "|" + (number ? numberKey(number) : "");
  };
  const oneProduct = (a: string | null | undefined, b: string | null | undefined) => (!!productKey(a) && productKey(a) === productKey(b)) || maySameProduct(a, b);
  const read = covers.filter((c) => c.premium != null && c.premium > 0 && !gone(c));
  // A read premium is its policy's when both covers print the same number; a document's filed number says nothing about which of
  // its plans a premium is for (Critic R303 H1). Otherwise only the cover whose product it is (TE pr163 R3).
  const premiumRead = (c: TablePremiumCover) => read.some((r) => r === c || (r.source.documentId === c.source.documentId
    && (c.policyNumber && r.policyNumber ? numberKey(c.policyNumber) === numberKey(r.policyNumber) : oneProduct(r.product, c.product))));
  // How many policies a document prints its own numbers for: with more than one, a record that names neither is not tied to either (R303 M2).
  const numbersOn = (documentId: string) => new Set(covers.filter((c) => c.source.documentId === documentId && c.policyNumber).map((c) => numberKey(c.policyNumber!))).size;
  type Entry = { cover: TablePremiumCover; doc: TablePremiumDocument; old: boolean };
  const groups = new Map<string, Entry[]>();
  for (const c of covers) {
    const documentId = c.source?.documentId, doc = documentId ? documents.get(documentId) : undefined;
    if (!documentId || !doc || gone(c) || c.documentKind !== "personal_proof" || doc.lapsedOrEnded || doc.paidUp) continue;
    if (premiumRead(c) || namedDocumentIds.has(documentId)) continue;
    // Only a proven end (c.ended, doc.lapsedOrEnded, above) drops a policy. A page with an ending word ("will be terminated
    // if ...") may still be a held policy: named, with its document perhaps out of date (TE pr163 N6-N8, Critic R301 H3). A
    // printed period that has run out, or an old start, says nothing: every policy on file is in force (DC, 31 Oct).
    const old = !!doc.endedPages?.includes(c.source.page);
    const key = policyOf(c);
    groups.set(key, [...(groups.get(key) ?? []), { cover: c, doc, old }]);
  }
  // A document's products, a rider joined to the plan it is named after: with one, its filed number, or a record naming no
  // product, is that plan's (Critic R304 H2, R305 H1).
  const productsOn = (documentId: string) => {
    const seen: (string | null)[] = [];
    for (const c of covers) if (c.source.documentId === documentId && !gone(c) && !seen.some((p) => oneProduct(p, c.product))) seen.push(c.product);
    return seen.length;
  };
  const out: TableLeftOut[] = [];
  for (const group of groups.values()) {
    // One entry per policy, naming each product on it that is not another's rider by name (Critic R303 M1): plans a schedule
    // prints with no number of their own cannot be told apart from riders. Within a product, a cover whose term ran out does not
    // name it while a current one is listed (TE pr163 R5); another product is never dropped for being old (Critic R304 H1).
    const products: Entry[][] = [];
    for (const g of group) { const p = products.find((x) => oneProduct(x[0].cover.product, g.cover.product)); if (p) p.push(g); else products.push([g]); }
    const kept: { entry: Entry; old: boolean; maybe: boolean }[] = [];
    for (const p of products) {
      const { cover: c, doc } = p.find((g) => !g.old) ?? p[0], old = p.every((g) => g.old);
      const documentId = c.source.documentId;
      const hint = { number: c.policyNumber ?? (productsOn(documentId) <= 1 ? doc.policyNumber ?? null : null), product: c.product, insurer: doc.insurer };
      // From the same document: the same policy when the numbers agree, or with a number missing, when the record names this
      // product or (on a document with one policy and one product at most) no product; another plan's premium on it may be this one's (R3, R303 M2).
      const link = (i: { policy_id?: string | null; policy_number: string | null; product_name: string | null; insurer: string | null; amount?: number }) => {
        if (i.policy_id === documentId) {
          if (hint.number && i.policy_number) { if (samePolicyNumber(hint.number, i.policy_number) || numberKey(hint.number) === numberKey(i.policy_number)) return "same"; }
          else return (!i.product_name?.trim() && numbersOn(documentId) <= 1 && productsOn(documentId) <= 1) || !c.product?.trim() || oneProduct(c.product, i.product_name) ? "same" : "maybe";
        }
        // The filed number and this product both printed on the record: this plan's, whatever else the schedule holds.
        if (doc.policyNumber && i.policy_number && numberKey(doc.policyNumber) === numberKey(i.policy_number) && oneProduct(c.product, i.product_name)) return "same";
        const r = samePolicy(hint, { number: i.policy_number, product: i.product_name, amounts: i.amount == null ? [] : [Number(i.amount)], insurer: i.insurer });
        return r === "maybe" && !(hint.number && i.policy_number) && !maySameProduct(c.product, i.product_name) ? "different" : r;
      };
      const overlap = counted.map(link), already = named.map(link);
      if (overlap.includes("same") || already.includes("same") || already.includes("maybe")) continue;
      kept.push({ entry: { cover: c, doc, old }, old, maybe: overlap.includes("maybe") });
    }
    if (!kept.length) continue;
    const doc = kept[0].entry.doc;
    const name = [...new Set([...kept].sort((a, b) => Number(a.old) - Number(b.old)).map((k) => k.entry.cover.product?.trim()).filter((x): x is string => !!x))].join(" and ") || (doc.insurer ? doc.insurer + " policy" : "one policy");
    const why: TableLeftOut["why"] = kept.some((k) => k.maybe) ? "maybe_counted" : kept.every((k) => k.entry.doc.employerPaid) ? "employer_paid" : kept.every((k) => k.old) ? "unread_old" : "unread";
    // One payer named only when every document names the same one; otherwise the plainest, "employer", is never guessed:
    // a cover whose documents name two payers is not said to be paid by either.
    const payers = new Set(kept.map((k) => k.entry.doc.payer ?? "employer"));
    if (why === "employer_paid" && payers.size > 1) { out.push({ name, why: "unread" }); continue; }
    out.push({ name, why, ...(why === "employer_paid" && [...payers][0] !== "employer" ? { payer: [...payers][0] } : {}) });
  }
  return out;
}
/** Roles of general wording, which never print the household's own premium. */
const WORDING_ROLES = new Set(["policy_wording", "product_summary", "benefit_guide", "benefit_summary", "brochure"]);
/** An insurer's name for matching: lower case, letters and digits, without "Ltd", "plc", "Berhad" and the like. */
const insurerKey = (name: string | null | undefined) => String(name ?? "").toLowerCase().replace(/\b(?:ltd|limited|plc|pte|bhd|berhad|inc|co|company|insurance|assurance|the)\b/g, "").replace(/[^a-z0-9]+/g, "");
type FiledPremium = { member_id: string; doc_id: string | null; policy_id_text: string | null; source_id: string | null; policy_number: string | null; owner: string; insurer: string | null };
/** Shared across one household's summaries, so a household question reads the filed premiums once. */
/** A document's printed lapse, with every premium record of the account read from that document (all people's, so a
 * family statement's lapse is matched against the whole file, not one person's share of it: TE2 #965). */
type DocumentLapse = { lapse: PrintedLapse; records: { id: string; number: string | null; page: number | null; product: string | null }[] };
export type PremiumSummaryMemo = { /** The Premiums page alone: a premium left out is quoted when its paper prints what was paid (TE2 round 205 #3). */ quotePaid?: true; /** Held for one person's summary (startPremiumReads): what is asked of their own documents alone stays asked of those. */ one?: true; filed?: Promise<FiledPremium[]>; lapsed?: Promise<Map<string, DocumentLapse>>; paidUp?: Promise<Map<string, DocumentLapse>>; employerPaid?: Promise<Map<string, string>>; rolePriced?: Promise<Map<string, string>>;
  pointedPages?: Promise<Map<string, { page_number: number; text: string }[]>>; premiumPapers?: Promise<{ id: string; policy_number: string | null; insurer: string | null }[]>;
  pageCounts?: Promise<Map<string, { page_number: number; text: string }[]>>;
  /** The household's documents that print cover through work: one read for the household. */
  workPlans?: Promise<Set<string>>;
  /** The household's "I didn't renew it" answers, every person's: one read for the household. */
  notRenewed?: Promise<import("@/lib/policies/not-renewed").NotRenewedRow[]>;
  /** The household's people with a page that may say a policy ended or matured: one read for the household. */
  printedEnd?: Promise<Set<string>>;
  /** Each person's ended documents (endedFor), read once per person for the household. */
  endedBy?: Map<string, Promise<EndedDocuments>> };
type EndedDocuments = { ids: Set<string>; cancelled: Set<string>; surrendered?: Set<string>; lapsed?: Set<string>; matured?: Set<string>; ended?: Set<string> };
/** "Premium paid: S$210.00 per month", or a page that says how often it is paid, is a monthly or yearly premium after all. */
const PAID_BY_PERIOD = /\b(?:month|year|annu|quarter|week|half-?year|instal)\w*\b/i;
const PERIOD_SAID = /\b(?:frequency|mode|payment\s+(?:method|plan|term)|premiums?|paid|payable|billed)\b[^\n.]{0,40}\b(?:monthly|yearly|annual(?:ly)?|quarterly|half-?yearly|(?:per|a|each|every)\s+(?:month|year|quarter|annum))\b/i;
/** "Total premium paid: S$680.00" on a schedule or certificate, its only premium (TE2 round 205 #3), by document. */
async function paidLines(accountId: string, documentIds: readonly string[]): Promise<Map<string, string>> {
  const { printedPremiumLine } = await import("@/lib/policies/held-for-others");
  const pages = (await query<{ id: string; text: string }>(`SELECT pg.policy_id::text AS id,pg.text FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
    WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND d.document_role IN ('personal_schedule','schedule','certificate') AND pg.text ~* 'premium' ORDER BY pg.policy_id,pg.page_number`, [accountId, [...documentIds]])).rows;
  return new Map([...new Set(pages.map((p) => p.id))].flatMap((id) => { const line = printedPremiumLine(pages.filter((p) => p.id === id).map((p) => p.text)); return line && /^(?:total\s+)?premium\s+paid\b/i.test(line) && !PAID_BY_PERIOD.test(line) && !pages.some((p) => p.id === id && PERIOD_SAID.test(p.text)) ? [[id, line] as const] : []; }));
}
/** The pages of the household's documents that point to a page for the premium ("Premium …: see page 3"; TE2 round 73 #2),
 * every page of each, by document: one query for the household. */
/** Each page's printed "Page x of N" of the household's documents that print one (only those lines, not the page text), by
 * document: one query for the household (TE2 round 74 #5). */
async function printedPageCounts(accountId: string): Promise<Map<string, { page_number: number; text: string }[]>> {
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,
            array_to_string(ARRAY(SELECT 'Page '||m[1]||' of '||m[2] FROM regexp_matches(text,'\\m${PAGE_WORD}\\s+(\\d{1,3})${OF_SEP}(\\d{1,3})${PAGE_END}','gi') AS m),E'\\n') AS text
       FROM policy_pages
      WHERE account_id=$1 AND policy_id IN (SELECT DISTINCT policy_id FROM policy_pages WHERE account_id=$1 AND text ~* '\\m${PAGE_WORD}\\s+\\d{1,3}${OF_SEP}\\d{1,3}${PAGE_END}')
      ORDER BY policy_id,page_number`, [accountId]);
  const byDoc = new Map<string, { page_number: number; text: string }[]>();
  for (const p of pages.rows) byDoc.set(p.policy_id, [...(byDoc.get(p.policy_id) ?? []), { page_number: p.page_number, text: p.text }]);
  return byDoc;
}
const PREMIUM_POINTER = String.raw`premium[^\n]{0,60}(see\s+page|on\s+page|\(\s*page)`;
const PAYER_WORD = String.raw`\m(employers?|schools?|colleges?|universit(y|ies)|sponsors?|unions?|associations?|clubs?|points|credits)\M`;
const ROLE_PREMIUM = "(employee|member|staff)('s)?[[:space:]]+(own[[:space:]]+)?premium";
async function premiumPointerPages(accountId: string): Promise<Map<string, { page_number: number; text: string }[]>> {
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages
      WHERE account_id=$1 AND policy_id IN (${documentsSaying(2)})
      ORDER BY policy_id,page_number`, [accountId, widened(PREMIUM_POINTER), PREMIUM_POINTER]);
  const byDoc = new Map<string, { page_number: number; text: string }[]>();
  for (const p of pages.rows) byDoc.set(p.policy_id, [...(byDoc.get(p.policy_id) ?? []), { page_number: p.page_number, text: p.text }]);
  return byDoc;
}
/** The household's documents whose own pages say the employer pays the premium (employerPaysPremium over each document's
 * whole text). One query for the household, whoever is asked about; only documents that mention an employer are read. */
async function employerPaidDocuments(accountId: string): Promise<Map<string, string>> {
  const pages = await query<{ policy_id: string; text: string }>(
    `SELECT policy_id::text AS policy_id,text FROM policy_pages
      WHERE account_id=$1 AND policy_id IN (${documentsSaying(2)})
      ORDER BY policy_id,page_number`, [accountId, PAYER_WORD, PAYER_WORD]);
  const byDoc = new Map<string, string[]>();
  for (const p of pages.rows) byDoc.set(p.policy_id, [...(byDoc.get(p.policy_id) ?? []), p.text]);
  return new Map([...byDoc].map(([id, texts]) => [id, premiumPayer(texts.join("\n"))] as const).filter((x): x is [string, string] => !!x[1]));
}
/** The household's documents with a line pricing the employee's (member's, staff's) own premium, each with its whole text:
 * rolePremiumPayer reads them for the person asked about. One query for the household. */
async function rolePricedDocuments(accountId: string): Promise<Map<string, string>> {
  const pages = await query<{ policy_id: string; text: string }>(
    `SELECT policy_id::text AS policy_id,text FROM policy_pages
      WHERE account_id=$1 AND policy_id IN (${documentsSaying(2)})
      ORDER BY policy_id,page_number`, [accountId, ROLE_PREMIUM, ROLE_PREMIUM]);
  const byDoc = new Map<string, string[]>();
  for (const p of pages.rows) byDoc.set(p.policy_id, [...(byDoc.get(p.policy_id) ?? []), p.text]);
  return new Map([...byDoc].map(([id, texts]) => [id, texts.join("\n")] as const));
}
/** The household's whole premium papers (receipts, renewal notices and statements), each with every page on file. */
async function premiumPapers(accountId: string): Promise<{ id: string; policy_number: string | null; insurer: string | null }[]> {
  const rows = (await query<{ id: string; policy_number: string | null; insurer: string | null; texts: string[] | null }>(
    `SELECT p.id::text AS id,p.policy_number,p.insurer,array_agg(pp.text ORDER BY pp.page_number) FILTER (WHERE pp.text IS NOT NULL) AS texts
       FROM policies p LEFT JOIN policy_pages pp ON pp.policy_id=p.id AND pp.account_id=p.account_id
      WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.document_role = ANY($2::text[])
      GROUP BY p.id,p.policy_number,p.insurer`, [accountId, [...PREMIUM_PAPER_ROLES]])).rows;
  return rows.filter((r) => {
    const texts = r.texts ?? [];
    const printedTotal = Math.max(0, ...texts.flatMap((t) => [...t.matchAll(new RegExp(String.raw`\b${PAGE_WORD}\s+\d{1,3}${OF_SEP}(\d{1,3})\b${PAGE_END}`, "gi"))].map((m) => Number(m[1]))));
    return printedTotal <= texts.length;
  }).map(({ id, policy_number, insurer }) => ({ id, policy_number, insurer }));
}
/** Every premium on file under an active family member who still holds its active document (linked to it, or it is
 * theirs and linked to no one): a member removed from the policy is not who pays for it now. */
function filedPremiums(accountId: string): Promise<FiledPremium[]> {
  return query<FiledPremium>(
    `SELECT pr.family_member_id::text AS member_id,coalesce(pr.source_document_id,pr.policy_id)::text AS doc_id,pr.policy_id::text AS policy_id_text,
            pr.source_document_id::text AS source_id,pr.policy_number,fm.display_name AS owner,coalesce(pr.insurer,sp.insurer) AS insurer
       FROM premium_records pr JOIN family_members fm ON fm.id=pr.family_member_id AND fm.account_id=pr.account_id AND ${activePredicate("fm")}
       JOIN policies sp ON sp.id=coalesce(pr.source_document_id,pr.policy_id) AND sp.account_id=pr.account_id AND ${activePredicate("sp")}
      WHERE pr.account_id=$1
        AND (EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=sp.id AND pm.account_id=sp.account_id AND pm.family_member_id=pr.family_member_id)
          OR (sp.family_member_id=pr.family_member_id AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=sp.id AND pm.account_id=sp.account_id)))`,
    [accountId]).then((r) => r.rows);
}
/** A line that prints a premium or the sum insured: the amounts whose lettered currency a bare premium shares. */
const KEY_AMOUNT_LINE = /\b(?:premiums?|contributions?|sum\s+(?:insured|assured))\b/i;
/** Records with no currency of their own (none, or a bare "$") take the household's currency when the household chose one
 * and householdCurrencyPages allows it for the page the premium was read from: no page of the document, and no other
 * document of the same policy number, names another currency. Fills `currency` in place; returns the ids it filled. */
async function fillHouseholdCurrency(accountId: string, rows: PremiumRecordRow[]): Promise<Set<string>> {
  const filled = new Set<string>();
  const bare = rows.filter((row) => !statedCurrencyCode(row.currency) && !!row.record_doc_id);
  if (!bare.length) return filled;
  const household = await householdCurrencyOf(accountId);
  const docs = await query<{ id: string; policy_number: string | null }>(`SELECT p.id::text AS id,p.policy_number FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}`, [accountId]);
  const numberOf = new Map(docs.rows.map((d) => [d.id, normalizedIdentifier(d.policy_number)]));
  const wanted = new Set<string>();
  for (const row of bare) {
    wanted.add(row.record_doc_id!);
    const n = numberOf.get(row.record_doc_id!);
    if (n) for (const d of docs.rows) if (normalizedIdentifier(d.policy_number) === n) wanted.add(d.id);
  }
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(`SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) ORDER BY page_number`, [accountId, [...wanted]]);
  for (const row of bare) {
    const id = row.record_doc_id!, n = numberOf.get(id);
    const own = pages.rows.filter((p) => p.policy_id === id).map((p) => ({ pageNumber: p.page_number, text: p.text }));
    if (!own.length) continue;
    const related = pages.rows.filter((p) => p.policy_id !== id && !!n && numberOf.get(p.policy_id) === n).map((p) => p.text);
    const page = row.source_page ?? null;
    // A document whose premium and sum insured lines letter exactly one currency ("Sum insured S$200,000" beside "Annual
    // premium: $240.00") gives its bare premium that currency, as Coverage shows it on the cover's card: a lettered
    // currency wins over the household's (DC 22 Nov). A limit in another currency ("covered up to USD 50,000" on a travel
    // plan) never gives the premium its currency (TE2 #966).
    const lettered = new Set(own.flatMap((p) => p.text.split("\n").filter((l) => KEY_AMOUNT_LINE.test(l)).flatMap((l) => currenciesNamed(l))).filter((c) => c !== "$"));
    // Any other currency lettered anywhere in the document or another document of the same policy (a benefit or limit in
    // US$) holds it: which one is the premium's is then not known.
    const anywhere = new Set([...own.map((p) => p.text), ...related].flatMap((t) => currenciesNamed(t)).filter((c) => c !== "$"));
    if (lettered.size === 1 && anywhere.size === 1) { row.currency = [...lettered][0]; continue; }
    if (lettered.size || anywhere.size > 1) continue;
    if (!household) continue;
    const allowed = householdCurrencyPages(own, household, related);
    if (page != null ? !allowed.has(page) : !own.every((p) => allowed.has(p.pageNumber))) continue;
    row.currency = household;
    row.detail = HOUSEHOLD_CURRENCY_NOTE.replace(/\.$/, "");
    filled.add(row.id);
  }
  return filled;
}
/** The documents among these records' own that print the policy lapsed (printedStatus "lapsed") with no later
 * reinstatement printed. */
/** The same, once for the whole household: every document a premium record of the account was read from. A household
 * question reads each person's premiums in turn, and this keeps it one query, not one per person (r10 scale budget). */
async function householdLapsedDocuments(accountId: string): Promise<Map<string, DocumentLapse>> {
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(`SELECT pp.policy_id::text AS policy_id,pp.page_number,pp.text FROM policy_pages pp
     WHERE pp.account_id=$1 AND pp.policy_id IN (SELECT coalesce(pr.source_document_id,pr.policy_id) FROM premium_records pr WHERE pr.account_id=$1) ORDER BY pp.policy_id,pp.page_number`, [accountId]);
  return withRecords(accountId, lapsesOf(pages.rows));
}
async function lapsedRecordDocuments(accountId: string, rows: PremiumRecordRow[]): Promise<Map<string, DocumentLapse>> {
  const ids = [...new Set(rows.map((row) => row.record_doc_id).filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(`SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) ORDER BY page_number`, [accountId, ids]);
  return withRecords(accountId, lapsesOf(pages.rows));
}
/** The documents of these records (their own, and their policy's) that print the policy paid up (printedPaidUp), each with
 * every premium record read from it, for telling whose it is (lapseIsFor). One query for the pages, and one more only when
 * a document prints it. */
async function paidUpRecordDocuments(accountId: string, rows: PremiumRecordRow[], memo?: PremiumSummaryMemo): Promise<Map<string, DocumentLapse>> {
  const ids = [...new Set(rows.flatMap((row) => [row.record_doc_id, row.policy_id]).filter((x): x is string => !!x))];
  if (!ids.length) return new Map();
  // Once per household when the summaries share a memo (a household total runs one per person).
  if (memo && !memo.one) return memo.paidUp ??= paidUpDocuments(accountId, null);
  return paidUpDocuments(accountId, ids);
}
// Every page printedPaidUp can take: its paid-up forms and its dated premium ends (TE2 on PR 1230: "Premiums payable until
// the policy anniversary on 1 May 2025" alone was never read).
const PAID_UP_PAGE = "paid[- ]up|premiums[^\n]{0,20}(fully[[:space:]]+paid|paid[[:space:]]+in[[:space:]]+full)|no[[:space:]]+further[[:space:]]+premium|premium[- ](paying[[:space:]]+)?(term|period)|payable[[:space:]]+(until|till|up[[:space:]]+to)|premiums?([[:space:]]+payments?)?[[:space:]]+(end|ends|ended|stop|stops|stopped|cease|ceases|ceased)|premium[[:space:]]+(end|cessation|expiry)[[:space:]]+date|premium[^\n]{0,50}[[:space:]]age[[:space:]]+[0-9]{2}|premiums?[^\n]{0,50}[[:space:]][0-9]{1,2}[[:space:]]+(policy[[:space:]]+)?years?";
/** "Premiums payable to age 65" (TE2 round 120 #2): of these documents (id -> printed premium age), the ones whose premiums
 * have stopped: every person the document is linked to has a date of birth on record and is past that age. Anyone linked
 * with no date of birth, or not yet past it, keeps it counted. One query, only when a document prints such an age. */
/** PrintedLapse.printed of a document left out because its printed premium age has passed (reason "premium_age"). */
const PREMIUM_AGE_PASSED = "premium_age";
/** The same where the printed years of premiums are over (reason "premium_years"). */
const PREMIUM_YEARS_PASSED = "premium_years";
const endedWhy = (printed: string | null | undefined): "premium_age" | "premium_years" | "paid_up" => printed === PREMIUM_AGE_PASSED ? "premium_age" : printed === PREMIUM_YEARS_PASSED ? "premium_years" : "paid_up";
async function premiumAgePassed(accountId: string, ages: Map<string, number>): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ages.size) return out;
  const people = await query<{ policy_id: string; date_of_birth: string | null }>(`SELECT p.id::text AS policy_id,fm.date_of_birth::text AS date_of_birth FROM policies p
      JOIN family_members fm ON fm.account_id=p.account_id AND (fm.id=p.family_member_id OR EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=fm.id))
     WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.id::text=ANY($2::text[])`, [accountId, [...ages.keys()]]).catch(() => ({ rows: [] as { policy_id: string; date_of_birth: string | null }[] }));
  const today = Math.floor(Date.now() / 86_400_000);
  for (const [id, age] of ages) {
    const linked = people.rows.filter((r) => r.policy_id === id);
    if (linked.length && linked.every((r) => { const a = ageOn(dayOf(r.date_of_birth), today); return a != null && a > age; })) out.add(id);
  }
  return out;
}
/** Every document of the household that prints its premiums as ended (paid up, or a last day or age that has passed): the rule
 * Premiums leaves them out by, for a page that shows the printed premium. */
export async function premiumsEndedDocuments(accountId: string): Promise<Set<string>> {
  return new Set((await paidUpDocuments(accountId, null)).keys());
}
async function paidUpDocuments(accountId: string, ids: string[] | null): Promise<Map<string, DocumentLapse>> {
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(`SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id IN (${documentsSaying(3)} AND ($2::text[] IS NULL OR said_in.id::text=ANY($2::text[]))) ORDER BY policy_id,page_number`, [accountId, ids, widened(PAID_UP_PAGE), PAID_UP_PAGE]).catch(() => ({ rows: [] as { policy_id: string; page_number: number; text: string }[] }));
  const found = new Map<string, PrintedLapse>();
  const byYears = new Map<string, { years: number; page: { page: number; text: string } }>();
  const byAge = new Map<string, { age: number; page: { page: number; text: string } }>();
  for (const id of new Set(pages.rows.map((p) => p.policy_id))) {
    const own = pages.rows.filter((p) => p.policy_id === id).map((p) => ({ page: p.page_number, text: p.text }));
    const paid = printedPaidUp(own);
    if (paid) { found.set(id, paid); continue; }
    const age = premiumAgeEnd(own);
    const years = premiumYears(own);
    if (years != null) byYears.set(id, { years, page: own.find((p) => /\bpremium/i.test(p.text)) ?? own[0]! });
    if (age != null) byAge.set(id, { age, page: own.find((p) => /\bage\s+\d/i.test(p.text)) ?? own[0]! });
  }
  const past = await premiumAgePassed(accountId, new Map([...byAge].map(([id, v]) => [id, v.age])));
  for (const [id, { page }] of byAge) if (past.has(id)) found.set(id, { date: null, printed: PREMIUM_AGE_PASSED, page: page.page, pageText: page.text });
  if (byYears.size) {
    // The policy's printed start; a paper dated from a later term counts from there, which only keeps the premium counted.
    const starts = await query<{ id: string; start: string | null }>(`SELECT p.id::text AS id,p.effective_date::text AS start FROM policies p WHERE p.account_id=$1 AND p.id::text=ANY($2::text[]) AND ${activePredicate("p")}`, [accountId, [...byYears.keys()]]).catch(() => ({ rows: [] as { id: string; start: string | null }[] }));
    const today = Math.floor(Date.now() / 86_400_000);
    for (const r of starts.rows) { const y = byYears.get(r.id)!; if (!found.has(r.id) && premiumYearsOver(y.years, r.start, today)) found.set(r.id, { date: null, printed: PREMIUM_YEARS_PASSED, page: y.page.page, pageText: y.page.text }); }
  }
  return withRecords(accountId, found);
}
/** Of these documents, the ones that print their policy paid up, or its premiums' printed end date passed (printedPaidUp), for
 * Life stages: the words Premiums leaves the premium out by, so the two pages agree (TE2 round 163 #3). */
export async function paidUpDocumentIds(accountId: string, ids: readonly string[]): Promise<Set<string>> { return (await endedPremiumsOf(accountId, ids)).paidUp; }
export async function endedPremiumsOf(accountId: string, ids: readonly string[]): Promise<{ paidUp: Set<string>; /** The years of premiums each prints, now over. */ yearsOver: Map<string, number> }> {
  const ended = ids.length ? [...await paidUpDocuments(accountId, [...new Set(ids)])] : [], why = (v: DocumentLapse) => endedWhy(v.lapse.printed);
  return { paidUp: new Set(ended.filter(([, v]) => why(v) === "paid_up").map(([id]) => id)),
    yearsOver: new Map(ended.flatMap(([id, v]) => { const n = why(v) === "premium_years" ? premiumYears([{ page: v.lapse.page ?? 1, text: v.lapse.pageText }]) : null; return n ? [[id, n] as const] : []; })) };
}
/** Every premium record of the account read from a lapsed document, whoever it is filed under. One query, and only when
 * a document prints a lapse. */
async function withRecords(accountId: string, lapses: Map<string, PrintedLapse>): Promise<Map<string, DocumentLapse>> {
  const out = new Map<string, DocumentLapse>();
  if (!lapses.size) return out;
  const recs = await query<{ id: string; doc_id: string; policy_number: string | null; source_page: number | null; product_name: string | null }>(
    `SELECT pr.id::text AS id,coalesce(pr.source_document_id,pr.policy_id)::text AS doc_id,pr.policy_number,pr.source_page,pr.product_name
       FROM premium_records pr WHERE pr.account_id=$1 AND coalesce(pr.source_document_id,pr.policy_id)::text=ANY($2::text[])`, [accountId, [...lapses.keys()]]);
  for (const [id, lapse] of lapses) out.set(id, { lapse, records: recs.rows.filter((x) => x.doc_id === id).map((x) => ({ id: x.id, number: x.policy_number, page: x.source_page ?? null, product: x.product_name })) });
  return out;
}
/** Each document's printed lapse (printedPolicyLapse), by document id. */
function lapsesOf(rows: { policy_id: string; page_number: number; text: string }[]): Map<string, PrintedLapse> {
  const out = new Map<string, PrintedLapse>();
  for (const id of new Set(rows.map((p) => p.policy_id))) {
    const lapse = printedPolicyLapse(rows.filter((p) => p.policy_id === id).map((p) => ({ page: p.page_number, text: p.text })));
    if (lapse) out.set(id, lapse);
  }
  return out;
}
/** The household's premium records a receipt may be the payment of (receiptsOfSchedulePremiums): only ones some member's
 * total counts (Critic #974 M1): from a current document that is not payment evidence, with a stated currency and a
 * recurring frequency, filed under an active member or shared by a policy an active member is linked to, and never read
 * from a document that prints the policy lapsed. A receipt whose premium is in no total stays counted as before. */
async function countedScheduleRecords(accountId: string): Promise<(ReceiptRecord & { frequency: string | null })[]> {
  const rows = (await query<ReceiptRecord & PremiumRecordRow>(
    `SELECT pr.id::text AS id,pr.policy_id,pr.family_member_id,pr.policy_number,pr.product_name,pr.insurer,pr.amount::text AS amount,pr.currency,pr.frequency,
            pr.payment_date::text,pr.period_start::text,pr.period_end::text,pr.created_at::text,pr.source_page,sd.document_role AS source_role,sd.id::text AS record_doc_id
       FROM premium_records pr JOIN policies sd ON sd.id=coalesce(pr.source_document_id,pr.policy_id) AND sd.account_id=pr.account_id AND ${activePredicate("sd")} AND sd.superseded_at IS NULL
      WHERE pr.account_id=$1 AND pr.policy_number IS NOT NULL AND pr.amount>0
        AND (EXISTS(SELECT 1 FROM family_members fm WHERE fm.id=pr.family_member_id AND fm.account_id=pr.account_id AND ${activePredicate("fm")})
          OR (pr.family_member_id IS NULL AND EXISTS(SELECT 1 FROM policy_members pm JOIN family_members fm ON fm.id=pm.family_member_id AND fm.account_id=pm.account_id AND ${activePredicate("fm")}
                WHERE pm.policy_id=pr.policy_id AND pm.account_id=pr.account_id)))`, [accountId])).rows
    .filter((s) => !!statedCurrencyCode(s.currency) && paymentsPerYear(s.frequency) != null && !isOneOffPremium(s) && !isUnclearFrequency(s) && !isPaymentRecord(s));
  if (!rows.length) return rows;
  const lapsed = await lapsedRecordDocuments(accountId, rows);
  return rows.map((row) => ({ ...row, per_year: paymentsPerYear(row.frequency) })).filter((row) => {
    const doc = row.record_doc_id ? lapsed.get(row.record_doc_id) : undefined;
    return !doc || !lapseIsFor(doc.lapse, { number: row.policy_number, page: row.source_page ?? null, product: row.product_name }, doc.records.filter((o) => o.id !== String(row.id)));
  });
}
/** The searches through every page that a premium not read needs, asked together and before the summary asks for them, so Home
 * waits for the slowest and not for all of them in turn. A search that fails is met where the summary reads it, as before. */
export function startPremiumReads(accountId: string): PremiumSummaryMemo {
  const memo: PremiumSummaryMemo = { one: true, employerPaid: employerPaidDocuments(accountId), rolePriced: rolePricedDocuments(accountId), pointedPages: premiumPointerPages(accountId), pageCounts: printedPageCounts(accountId) };
  for (const read of [memo.employerPaid, memo.rolePriced, memo.pointedPages, memo.pageCounts]) (read as Promise<unknown>).catch(() => undefined);
  return memo;
}
export async function summarisePremiums(accountId: string, member: ClaimPerson, tableIn?: { covers: TablePremiumCover[]; today: number; waiting?: ReadonlySet<string> }, memo?: PremiumSummaryMemo): Promise<PremiumSummary> {
  // Who a document says pays the premium; or, on a certificate pricing each role on its own line, that the employer pays this
  // person's own premium as the employee (lib/policies/role-premium-payer.ts, TE2 round 116 #2).
  const ownNames = [member.display_name, member.preferred_name].filter((n): n is string => !!n?.trim());
  const payerFor = (text: string) => premiumPayer(text) ?? rolePremiumPayer(text, ownNames);
  // A policy the household said it didn't renew (Home's "I didn't renew it", DC 19 Nov) has ended: its premium is no longer
  // a cost, as Home and Life stages already drop its cover (TE2 round 107 #1: an endowment that matured in 2016 still
  // counted S$1,200 a year). Its premium records stay listed under Payment records.
  // The household's answers are read once (memo); a person with none needs no further read (r10 query budget).
  const endedFor = (memberId: string): Promise<EndedDocuments> => {
    const read = (async (): Promise<EndedDocuments> => {
      const { notRenewedRows } = await import("@/lib/policies/not-renewed");
      const answers = await (memo && !memo.one ? (memo.notRenewed ??= notRenewedRows(accountId)) : notRenewedRows(accountId, [memberId]));
      const dates = await import("@/lib/policies/policy-dates-load");
      // Or the insurer's own page may say a policy of theirs ended or matured (state "ended", printed-ended.ts).
      if (!answers.some((a) => a.family_member_id === memberId)
        && !(await (memo && !memo.one ? (memo.printedEnd ??= dates.printedEndMembers(accountId)) : dates.printedEndMembers(accountId))).has(memberId)) return { ids: new Set<string>(), cancelled: new Set<string>() };
      return dates.endedDocuments(accountId, memberId);
    })().catch((): EndedDocuments => ({ ids: new Set<string>(), cancelled: new Set<string>() }));
    if (!memo || memo.one) return read;
    const by = (memo.endedBy ??= new Map<string, Promise<EndedDocuments>>());
    if (!by.has(memberId)) by.set(memberId, read);
    return by.get(memberId)!;
  };
  const ended = await endedFor(member.id);
  const endedIds = ended.ids;
  const table = tableIn && endedIds.size ? { ...tableIn, covers: tableIn.covers.filter((c) => !endedIds.has(c.source.documentId)) } : tableIn;
  const r = await query<PremiumRecordRow>(
    `SELECT pr.id,pr.policy_id,pr.family_member_id,pr.insurer,pr.product_name,pr.policy_number,pr.amount::text,pr.currency,pr.frequency,pr.payment_date::text,pr.period_start::text,pr.period_end::text,pr.created_at::text,pr.notes,sd.document_role AS source_role,
            pd.effective_date::text AS document_start,pd.renewal_or_expiry_date::text AS document_end,coalesce(pr.source_document_id,pr.policy_id)::text AS record_doc_id,pr.source_page,
            payer.id::text AS payer_id,payer.display_name AS payer_name
       FROM premium_records pr
       -- A premium filed under no one but a policy several people share is one payment: it is counted once, under the
       -- policy's own holder when they are a member, else its first-linked member, never in full under each (TE #560 N1).
       LEFT JOIN LATERAL (SELECT fm2.id,fm2.display_name FROM policy_members pm2 JOIN family_members fm2 ON fm2.id=pm2.family_member_id AND fm2.account_id=pm2.account_id AND ${activePredicate("fm2")}
                LEFT JOIN policies pp ON pp.id=pm2.policy_id AND pp.account_id=pm2.account_id
               WHERE pr.family_member_id IS NULL AND pm2.policy_id=pr.policy_id AND pm2.account_id=pr.account_id
               ORDER BY (pm2.family_member_id=pp.family_member_id) DESC NULLS LAST,pm2.created_at,pm2.family_member_id LIMIT 1) payer ON true
       LEFT JOIN policies sd ON sd.id=pr.source_document_id AND sd.account_id=pr.account_id AND ${activePredicate("sd")}
       LEFT JOIN policies pd ON pd.id=coalesce(pr.source_document_id,pr.policy_id) AND pd.account_id=pr.account_id AND ${activePredicate("pd")}
      WHERE pr.account_id=$1 AND (pr.family_member_id=$2 OR (pr.family_member_id IS NULL AND pr.policy_id IS NOT NULL AND EXISTS (SELECT 1 FROM policy_members pm WHERE pm.policy_id=pr.policy_id AND pm.account_id=pr.account_id AND pm.family_member_id=$2)))
        -- A premium read from a document a newer version of it replaced is that policy's old figure: never counted, never the
        -- figure the policy-number match keeps (TE2 round 45: last year's motor schedule, uploaded after this year's, was
        -- superseded, yet its S$1,090 record replaced this year's S$1,180 on Premiums and left the motor out of chat's total).
        -- The table path already reads only current documents; Payment records still list every record as read.
        AND NOT EXISTS (SELECT 1 FROM policies old WHERE old.id=coalesce(pr.source_document_id,pr.policy_id) AND old.account_id=pr.account_id AND ${activePredicate("old")} AND old.superseded_at IS NOT NULL)
      ORDER BY COALESCE(pr.payment_date,pr.period_start,pr.created_at::date) DESC,pr.created_at DESC`, [accountId, member.id]);
  // A premium of a policy the insurer printed was cancelled is named under "not counted", with that reason (TE2 on PR 1311).
  const inDocs = (row: PremiumRecordRow, ids: Set<string>) => ids.has(row.record_doc_id ?? "") || (!!row.policy_id && ids.has(row.policy_id));
  // An ended policy shared with another person may have its premium filed under them (the payer): it is still named
  // here with the insurer's reason, never silently gone from this person's page (#1387). Read only when something ended.
  const filedElsewhere = !endedIds.size ? [] : (await query<{ policy_id: string | null; record_doc_id: string | null; product_name: string | null; insurer: string | null; policy_number: string | null }>(
    `SELECT pr.policy_id::text AS policy_id,coalesce(pr.source_document_id,pr.policy_id)::text AS record_doc_id,pr.product_name,pr.insurer,pr.policy_number FROM premium_records pr
      WHERE pr.account_id=$1 AND pr.family_member_id IS NOT NULL AND pr.family_member_id<>$2 AND (pr.policy_id::text=ANY($3::text[]) OR pr.source_document_id::text=ANY($3::text[]))`,
    [accountId, member.id, [...endedIds]]).catch(() => ({ rows: [] as { policy_id: string | null; record_doc_id: string | null; product_name: string | null; insurer: string | null; policy_number: string | null }[] }))).rows;
  // One that shares its name with another policy of theirs is named with its own printed number, as Home does: "Osprey
  // Accident Plan" counted above and "leaves out Osprey Accident Plan: ... has ended" read as one policy (TE2 round 153 #1).
  // Every ended premium is read first, whatever it was read from; one with no number of its own takes the one number the
  // rest of its document gives, so a policy read twice is said once (Critic on round 153).
  const nameKey = (name: string | null | undefined) => (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const recordName = (row: { product_name: string | null; insurer: string | null }) => row.product_name?.trim() || (row.insurer ? row.insurer + " policy" : "one policy");
  const others = endedIds.size ? [...r.rows.filter((row) => !inDocs(row, endedIds)).map((row) => ({ name: row.product_name, number: row.policy_number })),
    ...(table?.covers ?? []).map((c) => ({ name: c.product || c.cover, number: c.policyNumber ?? null }))].map((o) => ({ key: nameKey(o.name), id: normalizedIdentifier(o.number) })) : [];
  const endedRead = !endedIds.size ? [] : [
    ...filedElsewhere.map((row) => ({ name: recordName(row), number: row.policy_number, docs: [row.record_doc_id, row.policy_id] })),
    ...r.rows.filter((row) => inDocs(row, endedIds)).map((row) => ({ name: recordName(row), number: row.policy_number, docs: [row.record_doc_id, row.policy_id] })),
    ...(tableIn?.covers ?? []).filter((c) => endedIds.has(c.source.documentId) && c.premium != null && c.premium > 0).map((c) => ({ name: (c.product || c.cover || "").trim(), number: c.policyNumber ?? null, docs: [c.source.documentId] })),
  ].filter((e) => e.name);
  const endedOnes = endedRead.map((e) => {
    if (normalizedIdentifier(e.number)) return { ...e, id: normalizedIdentifier(e.number) };
    const rest = endedRead.filter((o) => normalizedIdentifier(o.number) && nameKey(o.name) === nameKey(e.name) && o.docs.some((d) => !!d && e.docs.includes(d)));
    const one = new Set(rest.map((o) => normalizedIdentifier(o.number))).size === 1 ? rest[0].number : null;
    return { ...e, number: one, id: normalizedIdentifier(one) };
    // One of a file of several numbered policies that gives no number itself says nothing more than they do.
  }).filter((e, _, all) => e.id || !all.some((o) => o.id && nameKey(o.name) === nameKey(e.name) && o.docs.some((d) => !!d && e.docs.includes(d))));
  const endedNames = (ids: Set<string>) => {
    const said = new Map<string, string>();
    for (const e of endedOnes.filter((x) => x.docs.some((d) => !!d && ids.has(d)))) {
      const key = nameKey(e.name), alike = others.filter((o) => o.key === key);
      const twin = !!e.id && !alike.some((o) => o.id === e.id) && (alike.length > 0 || endedOnes.some((o) => nameKey(o.name) === key && !!o.id && o.id !== e.id));
      const at = twin ? key + "|" + e.id : key;
      if (!said.has(at)) said.set(at, twin ? `${e.name}, policy ${e.number!.trim()}` : e.name);
    }
    return [...said.values()];
  };
  const cancelledNames = endedNames(ended.cancelled);
  // ... and a surrendered one with that reason (TE2 round 144 A2).
  const surrenderedNames = endedNames(("surrendered" in ended ? ended.surrendered : undefined) ?? new Set<string>());
  // ... and one the insurer's own notice says lapsed (a separate letter; TE2 round 144).
  const lapseNoticeNames = endedNames(("lapsed" in ended ? ended.lapsed : undefined) ?? new Set<string>());
  // ... and one that matured or ended (TE2 round 151).
  const maturedNames = endedNames(ended.matured ?? new Set<string>());
  const overNames = endedNames(ended.ended ?? new Set<string>());
  if (endedIds.size) r.rows = r.rows.filter((row) => !inDocs(row, endedIds));
  // A premium printed with a bare "$" or no currency is read in the household's own currency, by the same page rule
  // Coverage uses (DC 22 Nov; TE2 round 37 #2: Coverage showed "Premium USD 85 monthly" while Premiums said "currency
  // unknown" and added nothing up).
  await fillHouseholdCurrency(accountId, r.rows);
  const recordCurrencies = Object.fromEntries(r.rows.flatMap((row) => { const c = statedCurrencyCode(row.currency); return c ? [[String(row.id), c] as const] : []; }));
  // A premium from a document that starts after today, or a record whose own period starts after today, is the next
  // premium, not today's cost (TE2 round 47 #1: a renewal notice "from 1 February 2027: S$90.00 monthly" replaced the
  // S$85.00 paid now on Premiums in December). It is kept out of every step below, so today's premium of that policy is
  // counted and it is never taken for that policy's premium; the note names it with its start, never silently.
  // Only while a premium of the same policy (its number) that has started is on file: a policy with no other premium
  // keeps the one it has, as the table path does (a first premium due before cover starts is counted).
  const todayIso = isoOfDay(table?.today ?? singaporeDay(new Date()));
  const later = r.rows.filter((row) => startsAfter(row, todayIso));
  const startedNumbers = new Set([
    ...r.rows.filter((row) => !later.includes(row)).map((row) => normalizedIdentifier(row.policy_number)),
    ...(table?.covers ?? []).filter((c) => c.premium != null && c.premium > 0 && !gone(c)).filter((c) => {
      const starts = [printedDay(c.startDate ?? null), printedDay(c.documentPeriodFrom ?? null)].filter((x): x is number => x != null);
      return starts.length > 0 && Math.max(...starts) <= table!.today;
    }).map((c) => normalizedIdentifier(c.policyNumber ?? null)),
  ].filter((n): n is string => !!n && n.length >= 5));
  // A record whose own start is after today, with no payment, is the next premium even with no started premium on file:
  // that start is written only from a renewal notice, or a page naming a new premium beside its date (ingest.ts
  // premiumStartOnRecord), so the policy's premium today is simply not on file (TE2 round 101: a renewal notice alone,
  // "New premium from 01/02/2027: S$612.00", counted S$612 a year today). A document's own later start (a policy not
  // started yet) still keeps its only premium, as above.
  // A payment record (an invoice for a coming period) prints its period's end too; it keeps the rule above (Critic on #1265).
  // A renewal notice's own coming period is the next premium even when it prints that period's end, or prints none and its
  // document's period is the coming one (TE2 round 124 #4: a
  // Shield renewal notice alone, "1 Jan 2027 to 31 Dec 2027", counted S$2,860 today while Payment records said "from 1 Jan
  // 2027"): it bills the coming year, never today's. A receipt or invoice for a coming period keeps the rule above.
  // A record read from a renewal notice that prints no period of its own starts with the notice's own period (its document's
  // start, as Payment records shows it): the reader stores only the amount, currency and frequency (TE2 on #1306).
  // Every row here already starts after today (later).
  const ownLaterStart = (row: PremiumRecordRow) => !row.payment_date && ((!row.period_end && !!row.period_start && row.period_start.slice(0, 10) > todayIso) || row.source_role === "renewal_statement");
  const upcomingRows = later.filter((row) => { const n = normalizedIdentifier(row.policy_number); return (!!n && startedNumbers.has(n)) || ownLaterStart(row); });
  if (upcomingRows.length) r.rows = r.rows.filter((row) => !upcomingRows.includes(row));
  let fromTable: PremiumItem[] = [], tableUpcoming: PremiumItem[] = [], tableLeftOut: TableLeftOut[] = [], unsaid = new Map<string, Unsaid>();
  let documents = new Map<string, TablePremiumDocument>();
  if (table?.covers.length) {
    const ids = [...new Set(table.covers.map((c) => c.source.documentId))];
    // Only current documents: a premium from a deleted or superseded one is never counted (no row, so it is left out below).
    const docs = await query<{ id: string; insurer: string | null; policy_number: string | null; expiry: string | null; document_role: string | null; start: string | null }>(`SELECT p.id::text AS id,p.insurer,p.policy_number,p.renewal_or_expiry_date::text AS expiry,p.document_role,p.effective_date::text AS start FROM policies p WHERE p.account_id=$1 AND p.id::text=ANY($2::text[]) AND ${activePredicate("p")} AND p.superseded_at IS NULL`, [accountId, ids]);
    const pages = await query<{ policy_id: string; page_number: number; text: string }>(`SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) ORDER BY page_number`, [accountId, ids]);
    // A policy printing the age its premiums stop at, once every linked person is past it, is paid up here too (Critic on PR 1300).
    const tableAges = new Map(docs.rows.map((d) => [d.id, premiumAgeEnd(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text })))] as const).filter((x): x is readonly [string, number] => x[1] != null));
    const agePast = await premiumAgePassed(accountId, new Map(tableAges));
    const yearsOver = new Set(docs.rows.filter((d) => { const own = pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text })); return premiumYearsOver(premiumYears(own), d.start, Math.floor(Date.now() / 86_400_000)) && !printedPaidUp(own); }).map((d) => d.id));
    documents = new Map(docs.rows.map((d) => [d.id, { insurer: d.insurer, policyNumber: d.policy_number, role: d.document_role,
      ...payerOf(payerFor(pages.rows.filter((p) => p.policy_id === d.id).map((p) => p.text).join("\n"))),
      endedPages: pages.rows.filter((p) => p.policy_id === d.id && ENDED_WORDS.test(p.text)).map((p) => p.page_number),
      ...(agePast.has(d.id) ? { premiumAge: true } : {}),
      ...(agePast.has(d.id) || printedPaidUp(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text }))) ? { paidUp: true } : {}),
      ...(!agePast.has(d.id) && yearsOver.has(d.id) ? { paidUp: true, premiumYears: true } : {}),
      lapsedOrEnded: ["lapsed"].includes(printedStatus(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text })), d.expiry, todayIso).state) }]));
    ({ items: fromTable, leftOut: tableLeftOut, unsaid, upcoming: tableUpcoming } = tablePremiumItems(table.covers.filter((c) => documents.has(c.source.documentId)), r.rows, member, table.today, documents));
  }
  // A shared premium counted under another member is named as counted there, never added again here.
  // Only a premium the payer's total really counts (a stated currency and a recurring frequency) is said to be counted
  // there; any other stays listed here, with its own note, and is in no one's total (TE #560 L1).
  const countable = (row: PremiumRecordRow) => { const i = summariseRecords([row])[0]; return !!i && i.currencyStated && !i.oneOff && !i.shortPeriod && !i.unclearFrequency; };
  // A premium read from a document that prints the policy lapsed ("This policy lapsed on 1 March 2026") is not a current
  // cost: it is left out and said to be, the same as the table path (TE2 round 37 #1: a lapsed plan's US$120 a month was
  // counted beside its replacement's). A later reinstatement the document prints keeps it.
  const lapsedDocs = !r.rows.some((row) => !!row.record_doc_id) ? new Map<string, DocumentLapse>() : memo && !memo.one ? await (memo.lapsed ??= householdLapsedDocuments(accountId)) : await lapsedRecordDocuments(accountId, r.rows);
  // In a file of several policies only the one whose number the lapse's page prints (TE2 #965). The other policies of the
  // file are every person's records from it, not only this person's (a family statement: TE2 #965 re-check).
  const item = (row: PremiumRecordRow) => ({ number: row.policy_number, page: row.source_page ?? null, product: row.product_name });
  const lapsedRows = r.rows.filter((row) => {
    const doc = row.record_doc_id ? lapsedDocs.get(row.record_doc_id) : undefined;
    return !!doc && lapseIsFor(doc.lapse, item(row), doc.records.filter((o) => o.id !== String(row.id)));
  });
  for (const name of new Set(lapsedRows.map((row) => row.product_name?.trim() || (row.insurer ? row.insurer + " policy" : "one policy")))) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "lapsed" });
  for (const name of cancelledNames) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "cancelled" });
  for (const name of surrenderedNames) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "surrendered" });
  for (const name of lapseNoticeNames) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "lapse_notice" });
  for (const name of maturedNames) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "matured" });
  for (const name of overNames) if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: "ended" });
  // A premium of a policy whose own document prints it paid up ("Policy is now fully paid-up; no further premiums are
  // due") is no current cost: left out and said to be (TE2 round 89 #1), read from the record's document and the policy's.
  const paidUpDocs = await paidUpRecordDocuments(accountId, r.rows.filter((row) => !lapsedRows.includes(row)), memo);
  const paidUpRows = r.rows.filter((row) => !lapsedRows.includes(row) && [row.record_doc_id, row.policy_id].some((id) => {
    const doc = id ? paidUpDocs.get(id) : undefined;
    return !!doc && lapseIsFor(doc.lapse, item(row), doc.records.filter((o) => o.id !== String(row.id)));
  }));
  const rowWhy = (row: PremiumRecordRow) => endedWhy([row.record_doc_id, row.policy_id].map((id) => id ? paidUpDocs.get(id)?.lapse.printed : null).find((x) => !!x));
  for (const row of paidUpRows) { const name = row.product_name?.trim() || (row.insurer ? row.insurer + " policy" : "one policy"); if (!tableLeftOut.some((x) => x.name === name)) tableLeftOut.push({ name, why: rowWhy(row) }); }
  const inForce = r.rows.filter((row) => !lapsedRows.includes(row) && !paidUpRows.includes(row));
  // A receipt or statement for a premium the policy's schedule already prints is that premium paid, counted once under the
  // schedule's person, whoever the receipt is filed under (TE2 round 38 #1: S$2,140 counted from schedule and receipt).
  const receipts = inForce.filter((row) => isPaymentRecord(row) && !!row.policy_number);
  const paidAs = receipts.length ? receiptsOfSchedulePremiums(receipts.map((row) => ({ ...row, per_year: paymentsPerYear(row.frequency) })), await countedScheduleRecords(accountId)) : new Map<string, ReceiptRecord>();
  const current = inForce.filter((row) => !paidAs.has(String(row.id)));
  const sharedElsewhere = current.filter((row) => !row.family_member_id && row.payer_id && row.payer_id !== member.id && countable(row));
  const own = current.filter((row) => !sharedElsewhere.includes(row));
  const all = [...summariseRecords(own), ...fromTable], items = all.filter((i) => !i.oneOff && !i.shortPeriod && !i.unclearFrequency);
  // The schedule's row says when the receipt shows it was paid.
  const dated = new Set<string>();
  for (const [receiptId, schedule] of paidAs) {
    // Receipts arrive newest first: only the latest payment is said.
    if (dated.has(String(schedule.id))) continue;
    const paid = receipts.find((row) => String(row.id) === receiptId)?.payment_date, it = items.find((i) => String(i.id) === String(schedule.id));
    if (!paid || !it || it.fromTable) continue;
    dated.add(String(schedule.id));
    it.detail = [it.detail, (it.detail ? "paid " : "Paid ") + longDate(paid)].filter(Boolean).join("; ");
  }
  const oneOff = all.filter((i) => i.oneOff), shortPeriod = all.filter((i) => i.shortPeriod), unclear = all.filter((i) => i.unclearFrequency);
  const annual = items.reduce((sum, item) => sum + item.annual, 0);
  const cashAnnual = items.some((i) => i.cashAnnual != null) ? items.reduce((sum, i) => sum + (i.cashAnnual ?? i.annual), 0) : null;
  const medisaveAnnual = items.some((i) => i.medisaveAnnual != null) ? items.reduce((sum, i) => sum + (i.medisaveAnnual ?? 0), 0) : null;
  // Which of this person's policies have no premium evidence at all.
  let missing: string[] = [], inventoryDocumentIds = new Set<string>();
  let reading = 0; const readingNames: string[] = [];
  const employerPaidIds = new Set<string>();
  const countedElsewhere: { name: string; owner: string }[] = [];
  // Whose total each of those is counted in, and the documents it was matched by: a policy that person's own total leaves
  // out because the insurer said it ended is not "counted in their total" (TE2 on PR 1363).
  // Never by a reference paper (a product wording two policies share): only the filed premium's own documents and the
  // policy's own, so another policy of the payer's that ended does not end this one (Critic on PR 1385).
  const elsewhereRefs: { entry: { name: string; owner: string }; memberId: string; ids: string[] }[] = [];
  // The policy numbers and currency each entry stands for, kept beside it (never sent to the page): a premium that starts
  // later is said to replace it only when it is plainly the same policy (Critic on #1405).
  const elsewhereAbout = new Map<{ name: string; owner: string }, { numbers: string[]; currency: string | null }>();
  const elsewhere = (name: string, owner: string, memberId: string | null | undefined, ids: (string | null | undefined)[], numbers: (string | null | undefined)[] = [], currency: string | null = null) => {
    const entry = { name, owner };
    countedElsewhere.push(entry);
    elsewhereAbout.set(entry, { numbers: numbers.filter((x): x is string => !!x), currency });
    if (memberId) elsewhereRefs.push({ entry, memberId, ids: ids.filter((x): x is string => !!x) });
  };
  let missingOnPremiumPaper = false;
  // Policies missing a premium that are cover through work: no upload gets one counted.
  let missingWork = new Set<string>();
  let missingPolicies: { policy_number: string | null; product_name: string | null; insurer: string | null }[] = [];
  const missingPage = new Map<string, number>();
  const missingPart = new Map<string, { have: number[]; total: number }>();
  /** What its own document prints as paid, for a policy with no premium by the month or year. */
  const missingPaid = new Map<string, string>();
  /** The insurer's letter says no premium is asked while the claim is paid (premium-waived.ts), by policy name. */
  const waivedNow = memo?.quotePaid ? await import("@/lib/policies/premium-waived").then((m) => m.waivedPremiumsFor(accountId, member.id, Math.floor((Date.now() + 8 * 3_600_000) / 86_400_000))).catch(() => []) : [];
  const waivedBy = (d: { policy_number?: string | null; insurer?: string | null }) => waivedNow.find((w) => w.number === normalizedIdentifier(d.policy_number ?? null) && !!insurerKey(d.insurer ?? null) && insurerKey(w.insurer) === insurerKey(d.insurer ?? null))?.sentence;
  const missingWaived = new Map<string, string>();
  try {
    const inventory = await loadPolicyInventory(accountId, [member]);
    inventoryDocumentIds = new Set(inventory.contracts.flatMap((c) => [...c.documents, ...c.references].map((d) => d.id)));
    // The employer-paid reason for a policy whose documents the benefit table did not read (no table, or a document outside
    // it): its own pages decide, the same rule as the table path (TE2 round 63: a group LTD printing "Premium: paid in full by
    // the employer" was told "no premium is printed").
    // Only a policy with no premium on file can be said to be missing one, so pages are read only when such a policy has a
    // document the table did not read: one query for the household (memo), none when every policy has a premium (r10 budget).
    const hasPremium = (c: (typeof inventory.contracts)[number]) => {
      const ids = new Set([...c.documents, ...c.references].map((d) => d.id));
      const numbers = new Set(c.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
      return all.some((i) => (i.policy_id && ids.has(i.policy_id)) || (normalizedIdentifier(i.policy_number) && numbers.has(normalizedIdentifier(i.policy_number))));
    };
    const unreadIds = [...new Set(inventory.contracts.filter((c) => !hasPremium(c)).flatMap((c) => c.documents.map((d) => d.id)).filter((id) => !documents.has(id)))];
    const employerPaidOwn = unreadIds.length ? new Map(await (memo ? (memo.employerPaid ??= employerPaidDocuments(accountId)) : employerPaidDocuments(accountId))) : new Map<string, string>();
    // ...and the documents that price the employee's own premium on its own line, read for this person (one household read).
    if (unreadIds.length) for (const [id, text] of await (memo ? (memo.rolePriced ??= rolePricedDocuments(accountId)) : rolePricedDocuments(accountId)))
      if (!employerPaidOwn.has(id) && rolePremiumPayer(text, ownNames)) employerPaidOwn.set(id, "employer");
    const employerPays = (id: string) => documents.has(id) ? !!documents.get(id)?.employerPaid : employerPaidOwn.has(id);
    const payerOfDoc = (id: string) => documents.has(id) ? documents.get(id)?.payer ?? "employer" : employerPaidOwn.get(id) ?? "employer";
    // A premium the benefit table read from a document but could not count (no printed currency or frequency, maybe
    // counted already, or not current) is printed: the note on what was left out says why, never "no premium is printed"
    // (live test 10 Nov: two schedules printing their premium with no currency were said to print none).
    const premiumRead = new Set((table?.covers ?? []).filter((c) => c.premium != null && c.premium > 0 && !c.ended && !c.notInForce && !!c.source?.documentId && documents.has(c.source.documentId)).map((c) => c.source.documentId));
    // A policy whose own documents print it paid up has no premium to print now (TE2 round 89 #1): never "missing", and
    // named once as paid up.
    const paidUpOwn = await paidUpRecordDocuments(accountId, inventory.contracts.flatMap((c) => c.documents.map((d) => ({ record_doc_id: d.id, policy_id: null }) as unknown as PremiumRecordRow)), memo);
    const unpaid = inventory.contracts.filter((c) => {
      const ids = new Set([...c.documents, ...c.references].map((d) => d.id));
      // A policy the household said it didn't renew has no premium to find now (round 107 #1).
      if (c.documents.some((d) => endedIds.has(d.id))) return false;
      if (c.documents.length && c.documents.some((d) => paidUpOwn.has(d.id) && new Set(paidUpOwn.get(d.id)!.records.map((x) => normalizedIdentifier(x.number)).filter(Boolean)).size <= 1) && new Set(c.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean)).size <= 1) {
        if (!tableLeftOut.some((x) => x.name === c.name)) tableLeftOut.push({ name: c.name, why: endedWhy(c.documents.map((d) => paidUpOwn.get(d.id)?.lapse.printed).find((x) => !!x)) });
        return false;
      }
      if ([...ids].some((id) => premiumRead.has(id))) return false;
      // Its premium was read and left out as lapsed (said in the left-out note): not also "missing".
      if (lapsedRows.some((row) => (row.record_doc_id && ids.has(row.record_doc_id)) || (row.policy_id && ids.has(row.policy_id)))) return false;
      // Its premium was read from a document that starts later (said in the note): not "no premium is printed" either.
      if (upcomingRows.some((row) => (row.record_doc_id && ids.has(row.record_doc_id)) || (row.policy_id && ids.has(row.policy_id)))) return false;
      // A policy known only from general wording (a wording, product summary, benefit guide or brochure filed for someone)
      // has no premium of its own to print: it is never said to be missing one.
      if (c.documents.length && c.documents.every((d) => WORDING_ROLES.has(d.document_role ?? ""))) return false;
      const numbers = new Set(c.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
      if (sharedElsewhere.some((row) => row.policy_id && ids.has(row.policy_id))) return false;
      // A policy whose every document read says the employer pays its premium has none to print: it is named once as
      // employer-paid (tablePremiumItems), after a premium filed under someone else (Critic #1006), never "no premium is printed" with an upload ask (TE2 round 44 #3).
      if (c.documents.length && c.documents.every((d) => employerPays(d.id)) && new Set(c.documents.map((d) => payerOfDoc(d.id))).size === 1) {
        for (const d of c.documents) employerPaidIds.add(d.id);
        // Named once as employer-paid; the table path names its own covers (unreadPremiumCovers).
        if (c.documents.every((d) => !documents.has(d.id)) && !tableLeftOut.some((x) => x.name === c.name)) {
          const payer = payerOfDoc(c.documents[0].id);
          tableLeftOut.push({ name: c.name, why: "employer_paid", ...(payer !== "employer" ? { payer } : {}) });
        }
        return false;
      }
      const unpaidHere = !all.some((i) => (i.policy_id && ids.has(i.policy_id)) || (normalizedIdentifier(i.policy_number) && numbers.has(normalizedIdentifier(i.policy_number))));
      // Every document of it is still being read (the benefit table's "waiting", lib/benefit-table/person-reading.ts): it is
      // said to be being read, never "no premium could be confirmed" with an upload ask (TE2 on #1288).
      if (unpaidHere && table?.waiting && c.documents.length && c.documents.every((d) => table.waiting!.has(d.id))) { reading++; readingNames.push(c.name); return false; }
      return unpaidHere;
    });
    // A policy whose premium is filed under another family member (a family plan's one premium, read from the
    // policyholder's schedule) has its premium printed: it is counted in that person's total, never "missing" here.
    const unpaidIds = unpaid.flatMap((c) => [...c.documents, ...c.references].map((d) => d.id));
    const unpaidNumbers = unpaid.flatMap((c) => c.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean)) as string[];
    // Read once per household when the caller shares a memo (a household question asks for every person in turn).
    const filed = unpaidIds.length || unpaidNumbers.length ? await (memo ? (memo.filed ??= filedPremiums(accountId)) : filedPremiums(accountId)) : [];
    const filedElsewhere = filed.filter((e) => e.member_id !== member.id && ((e.policy_id_text && unpaidIds.includes(e.policy_id_text)) || (e.source_id && unpaidIds.includes(e.source_id)) || e.policy_number != null));
    const filedFor = (c: (typeof unpaid)[number]) => {
      const ids = new Set([...c.documents, ...c.references].map((d) => d.id));
      const numbers = new Set(c.documents.map((d) => normalizedIdentifier(d.policy_number)).filter(Boolean));
      // A policy number alone can be another insurer's: it matches only with the same insurer, and only a number long
      // enough to name one policy (Critic, 31 Oct).
      const insurers = new Set(c.documents.map((d) => insurerKey(d.insurer)).filter(Boolean));
      return filedElsewhere.find((e) => (e.doc_id && ids.has(e.doc_id)) || (e.policy_id_text && ids.has(e.policy_id_text))
        || ((normalizedIdentifier(e.policy_number) ?? "").length >= 5 && numbers.has(normalizedIdentifier(e.policy_number)) && !!insurerKey(e.insurer) && insurers.has(insurerKey(e.insurer)))) ?? null;
    };
    const ownerOf = (c: (typeof unpaid)[number]) => filedFor(c)?.owner ?? null;
    for (const c of unpaid) { const e = filedFor(c); if (e?.owner) elsewhere(c.name, e.owner, e.member_id, [e.doc_id, e.policy_id_text, e.source_id, ...c.documents.map((d) => d.id)], [e.policy_number, ...c.documents.map((d) => d.policy_number)]); }
    const paidElsewhere = new Set(unpaid.filter((c) => ownerOf(c)));
    missing = unpaid.filter((c) => !paidElsewhere.has(c)).map((c) => c.name);
    // A policy whose premium receipt or renewal notice is already on file: those papers exist to print the premium, so
    // uploading another of them will not get it counted; the note says why it is left out (TE2 on PR 1148).
    // The paper may be filed under the payer only (a family plan's receipt is linked to who paid it): the same plan's paper
    // anywhere in the household counts, by its number (5 or more characters) and insurer, as for a premium filed elsewhere.
    // A paper whose pages are not all on file ("Page 1 of 2") does not: the rest of it may print the premium (TE2 on #1153).
    if (waivedNow.length) for (const c of unpaid) { const said = paidElsewhere.has(c) ? null : c.documents.map(waivedBy).find(Boolean); if (said && unpaid.filter((o) => o.name === c.name).length === 1) { missingWaived.set(c.name, said); paidElsewhere.add(c); } }
    missing = missing.filter((name) => !missingWaived.has(name));
    const left = unpaid.filter((c) => !paidElsewhere.has(c));
    if (left.length) {
      const papers = await (memo ? (memo.premiumPapers ??= premiumPapers(accountId)) : premiumPapers(accountId));
      missingOnPremiumPaper = left.every((c) => c.documents.some((d) => papers.some((p) => p.id === d.id
        || ((normalizedIdentifier(p.policy_number) ?? "").length >= 5 && normalizedIdentifier(p.policy_number) === normalizedIdentifier(d.policy_number)
          && !!insurerKey(p.insurer) && insurerKey(p.insurer) === insurerKey(d.insurer)))));
    }
    // A policy whose stored pages point to a page that is not on file for its premium ("see page 3", "Page 1 of 3") is told
    // which page to bring (TE2 round 73 #2). One query for the household (memo), only when a policy is missing its premium.
    const missingDocs = unpaid.filter((c) => !paidElsewhere.has(c)).flatMap((c) => c.documents.map((d) => ({ name: c.name, id: d.id })));
    if (missingDocs.length) {
      const pointed = await (memo ? (memo.pointedPages ??= premiumPointerPages(accountId)) : premiumPointerPages(accountId)).catch(() => new Map<string, { page_number: number; text: string }[]>());
      for (const d of missingDocs) {
        const page = premiumOnMissingPage(pointed.get(d.id) ?? []);
        if (page != null && !missingPage.has(d.name)) missingPage.set(d.name, page);
      }
      // A copy that stops short of its own page count, with no pointer, says which pages are on file (TE2 round 74 #5).
      // Only for a policy whose one document is that copy (Critic on #1171: a complete schedule beside a partial renewal
      // notice is not "only page 1 of 2 on file" for the policy).
      const rest = missingDocs.filter((d) => !missingPage.has(d.name) && missingDocs.filter((o) => o.name === d.name).length === 1);
      if (rest.length) {
        const counted = await (memo ? (memo.pageCounts ??= printedPageCounts(accountId)) : printedPageCounts(accountId)).catch(() => new Map<string, { page_number: number; text: string }[]>());
        for (const d of rest) {
          const part = counted.has(d.id) ? partialCopy(counted.get(d.id)!) : null;
          if (part) missingPart.set(d.name, part);
        }
      }
      const unsaid = memo?.quotePaid ? rest.filter((d) => !missingPart.has(d.name)) : [];
      if (unsaid.length) for (const [id, line] of await paidLines(accountId, unsaid.map((d) => d.id)).catch(() => new Map<string, string>())) missingPaid.set(unsaid.find((d) => d.id === id)!.name, line);
    }
    // Cover through work prints no premium for the employee, who gets no renewal notice or receipt for it either: it is still
    // named as left out, with no upload asked for (TE2 round 172 #4). A page that is missing is still asked for.
    if (left.length) {
      // One read for the household when the summaries share a memo (the household total runs one per person).
      const work = await (memo && !memo.one ? (memo.workPlans ??= employerPlanIds(accountId, null)) : employerPlanIds(accountId, left.flatMap((c) => c.documents.map((d) => d.id)))).catch(() => new Set<string>());
      const isWork = (c: (typeof left)[number]) => c.documents.length > 0 && c.documents.some((d) => work.has(d.id)) && !missingPage.has(c.name) && !missingPart.has(c.name);
      missingWork = new Set(left.filter(isWork).map((c) => c.name));
      for (const c of left) if (!isWork(c)) missingWork.delete(c.name);
    }
    missingPolicies = unpaid.filter((c) => !paidElsewhere.has(c)).flatMap((c) => c.documents.map((d) => ({ policy_number: d.policy_number, product_name: d.product_name ?? c.name, insurer: d.insurer })));
  } catch { missing = []; }
  for (const row of sharedElsewhere) elsewhere(row.product_name?.trim() || (row.insurer ? row.insurer + " policy" : "a shared policy"), row.payer_name ?? "another family member", row.payer_id, [row.record_doc_id, row.policy_id], [row.policy_number], row.currency ?? null);
  missing = [...new Set(missing)];
  // A table policy the inventory does not list (an unconfirmed schedule) with no premium read is named too, never silent;
  // when the inventory could not be read, every such policy is named rather than none (Critic R300 L2).
  if (table) {
    // A cover whose document's premium is filed under another family member on it (a joint policy's one premium, counted
    // in the holder's total) is said to be counted there, never "no premium could be read" with an upload ask (TE2 round 45 #3).
    const unread = table.covers.filter((c) => !(c.premium != null && c.premium > 0) && !!c.source?.documentId && documents.has(c.source.documentId) && !inventoryDocumentIds.has(c.source.documentId)
      && !all.some((i) => i.policy_id === c.source.documentId));
    const filedHere = unread.length ? (await (memo ? (memo.filed ??= filedPremiums(accountId)) : filedPremiums(accountId))).filter((e) => e.member_id !== member.id) : [];
    const filedOn = (documentId: string) => filedHere.find((e) => e.doc_id === documentId || e.policy_id_text === documentId) ?? null;
    const heldElsewhere = new Set<TablePremiumCover>();
    for (const c of unread) { const e = filedOn(c.source.documentId); if (e?.owner) { heldElsewhere.add(c); elsewhere(c.product?.trim() || c.cover?.trim() || "a shared policy", e.owner, e.member_id, [e.doc_id, e.policy_id_text, e.source_id, c.source.documentId], [e.policy_number, c.policyNumber]); } }
    tableLeftOut.push(...unreadPremiumCovers(table.covers.filter((c) => !heldElsewhere.has(c)), all, documents, new Set([...inventoryDocumentIds].filter((id) => !employerPaidIds.has(id))), table.today, missingPolicies));
  }
  // The insurer said that person's policy was cancelled, surrendered or lapsed, so their total leaves it out: said here
  // with that reason, never "counted in their total". Only the insurer's printed word; an answer the household gave for
  // one person ("I didn't renew it") is not carried over to another.
  const endedElsewhere = new Set<TableLeftOut>();
  for (const memberId of new Set(elsewhereRefs.map((x) => x.memberId))) {
    const theirs = await endedFor(memberId);
    for (const ref of elsewhereRefs.filter((x) => x.memberId === memberId)) {
      const within = (set?: Set<string>) => !!set && ref.ids.some((id) => set.has(id));
      const why = within(theirs.surrendered) ? "surrendered" as const : within(theirs.lapsed) ? "lapse_notice" as const : within(theirs.cancelled) ? "cancelled" as const : within(theirs.matured) ? "matured" as const : within(theirs.ended) ? "ended" as const : null;
      if (!why) continue;
      const at = countedElsewhere.indexOf(ref.entry);
      if (at >= 0) countedElsewhere.splice(at, 1);
      // Said once per policy name and reason, and kept when another policy of the same name is still counted elsewhere.
      tableLeftOut = tableLeftOut.filter((x) => x.name !== ref.entry.name || endedElsewhere.has(x));
      if (!tableLeftOut.some((x) => x.name === ref.entry.name && x.why === why)) { const said = { name: ref.entry.name, why }; endedElsewhere.add(said); tableLeftOut.push(said); }
    }
  }
  if (countedElsewhere.length) { const names = new Set(countedElsewhere.map((c) => c.name)); tableLeftOut = tableLeftOut.filter((x) => !names.has(x.name) || endedElsewhere.has(x)); }
  const owners = [...new Set(countedElsewhere.map((c) => c.owner))];
  const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);
  const elsewhereNames = [...new Set(countedElsewhere.map((c) => c.name))];
  const elsewhereNote = countedElsewhere.length
    // Ten words, not thirty: the person's name once, never "on file under X, so … X's total, not again here" (TE2 round 82 #3).
    ? (elsewhereNames.length === 1 ? elsewhereNames[0] + ": its premium is" : (elsewhereNames.length > 4 ? firstFourAndMore(elsewhereNames) : andList(elsewhereNames)) + ": their premiums are") +
      " counted in " + (owners.length === 1 ? owners[0] + "’s total" : andList(owners.map((o) => o + "’s")) + " totals") + "."
    : null;
  // "Confirmed", never "printed": a premium the document prints but the checker could not tie to its page lands here too
  // (TE2 round 69 #3: three rupee premiums, all printed, were said to print none).
  const unconfirmed = missing.filter((name) => !missingPage.has(name) && !missingPart.has(name)).filter((name) => !missingPaid.has(name));
  const missingNote = [
    unconfirmed.length ? "The total leaves out " + firstFourAndMore(unconfirmed) + ": no premium could be confirmed from the documents on file for " + (unconfirmed.length === 1 ? "it" : "them") + "." : null,
    ...[...missingPageParts(missing.filter((name) => missingPage.has(name)).map((name) => ({ name, page: missingPage.get(name)! }))),
      ...partialCopyParts(missing.filter((name) => !missingPage.has(name) && missingPart.has(name)).map((name) => ({ name, ...missingPart.get(name)! }))),
      ...missing.filter((name) => !missingPage.has(name) && missingPaid.has(name)).map((name) => name + ": its document prints “" + missingPaid.get(name)! + "”, which is not a monthly or yearly premium"),
      ...[...missingWaived].map(([name, said]) => name + ": the insurer’s letter says “" + said + "”")]
      .map((part, i) => (i === 0 && !unconfirmed.length ? "The total leaves out " : "It also leaves out ") + part + "."),
  ].filter(Boolean).join(" ") || null;
  // Every figure the note prints shares the money style of the rows above it (TE2 round 152 #2).
  const upcoming = [...summariseRecords(upcomingRows), ...tableUpcoming];
  const stated = new Map<string, { currency: string; monthly: number; annual: number }>();
  for (const i of items) if (i.currencyStated) { const t = stated.get(i.currency) ?? { currency: i.currency, monthly: 0, annual: 0 }; t.monthly += i.monthly; t.annual += i.annual; stated.set(i.currency, t); }
  const block = blockMoney({ totals: [...stated.values()], medisaveAnnual, items, oneOff, upcoming, shortPeriod, unclear });
  const noted = (i: PremiumItem) => block(i.currencyStated ? i.currency : null)(i.amount);
  const shortNote = shortPeriod.length
    ? "The total " + (missingNote ? "also " : "") + "leaves out " + firstFourAndMore(shortPeriod.map((i) => { const [start, end] = coverPeriod(i); return (i.product_name ?? i.insurer ?? "a policy") + " (" + noted(i) + " for " + longDate(start!) + " to " + longDate(end!) + ")"; })) +
      ": the record prints no payment frequency, so it may be a one-off premium and is not counted as a yearly one."
    : null;
  const unclearNote = unclear.length
    ? "The total " + (missingNote || shortNote ? "also " : "") + "leaves out " + firstFourAndMore(unclear.map((i) => (i.product_name ?? i.insurer ?? "a policy") + " (" + noted(i) + ", \u201c" + (i.frequency ?? "").trim() + "\u201d)")) +
      ": how often " + (unclear.length === 1 ? "it is" : "they are") + " paid is not plain, so " + (unclear.length === 1 ? "it is" : "they are") + " not counted as a recurring cost."
    : null;
  // A premium an employer (or school, club …) pays is not the household's cost: beside premiums of their own it is said in one
  // plain line, as for a person whose only premium is paid that way, never folded under "Not counted in the total" or raised on
  // Home as a premium missing from the total (TE2 round 73 #4).
  // Beside a premium of their own, or one counted in another member's total (a family plan; TE2 round 140 #3), an
  // employer-paid plan is its own plain line, not folded under "Premiums left out" below a headline about the other plan.
  const paidByOthers = items.length || oneOff.length || countedElsewhere.length ? tableLeftOut.filter((x) => x.why === "employer_paid") : [];
  const tableNote = tableLeftOutNote(tableLeftOut.filter((x) => !paidByOthers.includes(x)), unsaid, !!(missingNote || shortNote || unclearNote));
  // Each one is said by what it is, never all by the weakest reason (TE2 round 148 #1: one renewal beside one new premium
  // lost "replaces", so the renewal read as an extra cost):
  // - the next premium of a policy counted above replaces it (TE2 round 129 #2);
  // - the next premium of a policy counted in another person's total replaces that one; it was never in this total, so
  //   it is not said to be left out of it (TE2 round 148 #2);
  // - any other starts after today.
  const upcomingWords = (i: (typeof upcoming)[number]) => { const f = upcomingFigure(i, block); return { name: i.product_name ?? i.insurer ?? "a policy", at: f.figure + paidEvery(i.frequency) + " from " + longDate(startOfRecord(i)!) + f.split }; };
  const { replacing, forOthers, starting } = upcomingKinds(upcoming, items, countedElsewhere.map((c) => ({ ...c, ...elsewhereAbout.get(c) })));
  // The MediSave part its notice prints stays beside the figure (TE2 round 143 #5).
  const leftOutUpcoming = [
    replacing.length ? firstFourAndMore(replacing.map((i) => { const w = upcomingWords(i); return w.name + " at " + w.at; })) + ": " + (replacing.length === 1 ? "it replaces the current premium from then" : "they replace the current premiums from then") + "." : null,
    starting.length ? firstFourAndMore(starting.map((i) => { const w = upcomingWords(i); return w.name + " at " + w.at; })) + ": " + (starting.length === 1 ? "that premium starts" : "those premiums start") + " after today." : null,
  ].filter(Boolean).map((part, i) => (i === 0 ? "The total " + (missingNote || shortNote || unclearNote || tableNote ? "also " : "") + "leaves out " : "It also leaves out ") + part);
  // Counted all the same, and told: whether a payment is still owed is the insurer's to say.
  const waivedNote = items.flatMap((i) => { const said = waivedBy(i); return said ? ["The total includes " + (i.product_name ?? i.insurer ?? "a policy") + ". The insurer’s letter says “" + said + "”."] : []; }).filter((x, i, all) => all.indexOf(x) === i).join(" ") || null;
  const upcomingNote = [...leftOutUpcoming,
    ...forOthers.map(({ item, owner }) => { const w = upcomingWords(item); return "The premium for " + w.name + " is " + w.at + ": it replaces the one counted in " + owner + "\u2019s total."; }),
    waivedNote,
  ].filter(Boolean).join(" ") || null;
  // Beside a counted premium, a policy still being read is named, so "Total so far" says why (Critic on #1288). With nothing
  // counted, the page's own "still being read" row says it instead.
  const readingList = [...new Set(readingNames)];
  const readingNote = readingList.length && (items.length || oneOff.length) ? "The total " + (missingNote || shortNote || unclearNote ? "also " : "") + "leaves out "
    + firstFourAndMore(readingList) + ": " + (readingList.length === 1 ? "it is" : "they are") + " still being read." : null;
  const note = [missingNote, shortNote, unclearNote, readingNote, tableNote, upcomingNote, elsewhereNote].filter(Boolean).join(" ") || null;
  return { monthly: annual / 12, annual, cashAnnual, medisaveAnnual, items, ...(Object.keys(recordCurrencies).length ? { recordCurrencies } : {}), oneOff, lapsed: summariseRecords(lapsedRows), ...(reading ? { reading } : {}), ...(upcoming.length ? { upcoming } : {}), ...(upcoming.length && !items.length && !oneOff.length && !missing.length && !shortPeriod.length && !unclear.length && !reading && !lapsedRows.length && !countedElsewhere.length && !tableLeftOut.length ? { laterOnly: true as const } : {}), shortPeriod, unclear, missing, countedElsewhere, ...(elsewhereNote ? { elsewhereNote } : {}), complete: missing.length === 0 && reading === 0 && shortPeriod.length === 0 && unclear.length === 0 && tableLeftOut.every((x) => leftOutKeepsTotal(x.why)) && items.length > 0, ...(paidByOthers.length ? { paidByOthersLine: paidByOthersLine(paidByOthers) } : {}), note, uploadCanHelp: uploadCanHelp(missingOnPremiumPaper ? 0 : missing.filter((name) => !missingWork.has(name)).length, unclear.length, tableLeftOut),
    ...(tableLeftOut.length && tableLeftOut.every((x) => x.why === "employer_paid") && !missing.length && !unclear.length && !items.length && !oneOff.length ? { employerPaidOnly: true, ...(note === tableNote ? { employerPaidLine: paidByOthersLine(tableLeftOut) } : {}) } : {}) };
}
