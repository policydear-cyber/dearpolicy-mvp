import { DOCUMENT_READING_SERVICE_MESSAGE, PDF_PASSWORD_INCORRECT_MESSAGE, PDF_PASSWORD_REQUIRED_MESSAGE, READING_LIMIT_REACHED_MESSAGE } from "@/lib/documents/processing-errors";

/**
 * The kinds of problem a document's reading can have, as fixed codes. This is all a report card may say: a code never
 * holds anything the document prints. The checks describe what they threw out in sentences that can quote a figure or a
 * column's heading, so those sentences are only ever matched here, and a sentence no rule knows becomes "other_detail" or
 * "other_benefit", never its own words. Pure.
 */
export const READING_PROBLEMS = {
  not_read: "Couldn’t be read at all",
  password: "Needs its password",
  service_down: "The reading service didn’t answer",
  read_in_part: "Only read in part",
  list_shortened: "A long list was only read in part",
  pages_not_checked: "Pages the image check couldn’t confirm",
  type_unknown: "Kind of document not recognised",
  type_not_supported: "Kind of document thrown out",
  insurer: "Insurer’s name thrown out",
  product: "Product name thrown out",
  policyholder: "Policyholder thrown out",
  policy_number: "Policy or group number thrown out",
  start_date: "Start date thrown out",
  end_date: "End or renewal date thrown out",
  person: "Insured person thrown out",
  person_not_matched: "Named person not matched to the family",
  sample_page: "Details read from a sample page",
  premium: "Premium or payment thrown out",
  amount_not_confirmed: "Cover amount not confirmed on the page",
  benefits_not_read: "Benefits couldn’t be read",
  benefit_row_not_found: "Benefit row not found on the page",
  benefit_amount: "Benefit amount thrown out",
  benefit_column: "Benefit amount in the wrong plan or column",
  benefit_currency: "Benefit amount with an unclear currency",
  benefit_in_thousands: "Amount printed in thousands or millions",
  benefit_share: "Percentage or limit not clear",
  other_benefit: "Benefit thrown out for another reason",
  other_detail: "Another detail thrown out",
} as const;
export type ReadingProblem = keyof typeof READING_PROBLEMS;
export const isReadingProblem = (code: string): code is ReadingProblem => Object.prototype.hasOwnProperty.call(READING_PROBLEMS, code);

/** Why a document could not be read at all, from the fixed message its card shows (lib/documents/processing-errors.ts). */
export function failureProblems(message: string): ReadingProblem[] {
  if (message === PDF_PASSWORD_REQUIRED_MESSAGE || message === PDF_PASSWORD_INCORRECT_MESSAGE) return ["password"];
  if (message === DOCUMENT_READING_SERVICE_MESSAGE || message === READING_LIMIT_REACHED_MESSAGE) return ["service_down"];
  return ["not_read"];
}

/** What lib/documents/fact-check.ts threw out, first match wins. */
const DETAIL_RULES: [RegExp, ReadingProblem][] = [
  [/sample page/, "sample_page"],
  [/\binsurer name\b/, "insurer"],
  [/\bproduct names?\b/, "product"],
  [/\bpolicyholder\b/, "policyholder"],
  [/\bpolicy number\b/, "policy_number"],
  [/^a start date\b/, "start_date"],
  [/^an expiry\b/, "end_date"],
  [/^a premium\b|^a payment\b/, "premium"],
  [/^a document type\b/, "type_not_supported"],
  [/\bperson\b/, "person"],
];
export function detailProblems(dropped: readonly string[]): ReadingProblem[] {
  return unique(dropped.map((d) => DETAIL_RULES.find(([re]) => re.test(d))?.[1] ?? "other_detail"));
}

/** What lib/benefit-table/check.ts threw out (Dropped.why), first match wins; null: tidying, not a problem. */
const BENEFIT_RULES: [RegExp, ReadingProblem | null][] = [
  [/folded into that row/, null],
  [/^the page is a sample/, "sample_page"],
  [/^person/, "person"],
  [/quote not found/, "benefit_row_not_found"],
  [/in thousands or millions/, "benefit_in_thousands"],
  [/^premium /, "premium"],
  [/with no currency/, "benefit_currency"],
  [/column's own cell|several plans' figures|another row's line/, "benefit_column"],
  [/^cap |percentage|share/, "benefit_share"],
  [/^figure |^sum insured |its figure|row with no figure|fixed base/, "benefit_amount"],
];
export function benefitProblems(why: readonly string[]): ReadingProblem[] {
  return unique(why.flatMap((w) => {
    const rule = BENEFIT_RULES.find(([re]) => re.test(w));
    return rule ? (rule[1] ? [rule[1]] : []) : ["other_benefit" as const];
  }));
}

/** benefitProblems() of a check that is run again only for the report card: a finished, stored reading never fails for it. */
export function problemsOf(check: () => { dropped: readonly { why: string }[] }): ReadingProblem[] {
  try { return benefitProblems(check().dropped.map((d) => d.why)); } catch { return []; }
}

export const unique = <T>(xs: readonly T[]): T[] => [...new Set(xs)];

/** What a person can say looks wrong, in the order the form offers it. */
export const REPORT_KINDS = {
  wrong_amount: "Wrong amount",
  wrong_person: "Wrong person",
  missing_benefit: "Missing benefit",
  wrong_date: "Wrong date",
  something_else: "Something else",
} as const;
export type ReportKind = keyof typeof REPORT_KINDS;
export const REPORT_KIND_CODES = Object.keys(REPORT_KINDS) as [ReportKind, ...ReportKind[]];

/** How long a report is kept (the form and the privacy notice say so). */
export const KEEP_REPORTS_DAYS = 90;

/** Stable, non-sensitive response when reports cannot be durably kept. */
export const REPORT_UNAVAILABLE_CODE = "reading_reports_unavailable";
export const REPORT_UNAVAILABLE_MESSAGE = "Reports aren’t available just now. Please try again later.";
/** How long a masked layout is kept (the choice on Account settings says so). */
export const KEEP_LAYOUTS_DAYS = 180;
/** Report cards, which hold codes only. */
export const KEEP_CARDS_DAYS = 180;
