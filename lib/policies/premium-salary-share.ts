import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";

/**
 * Premiums: the line under a counted premium that its own document prints as the employee's share of a group plan, paid
 * from salary, with the employer paying the rest ("Employee contribution: S$25.00 per month, deducted from salary" and
 * "The employer pays the balance of the premium"; TE2 round 144 #3). Without it the row reads "S$25/mo · From the
 * certificate", as if S$25 were the whole price of the plan.
 *
 * Said only as the document prints it:
 * - the figure is the counted premium itself, on its own line or the line under its label, and that line is not another
 *   person's (a spouse's, child's or dependant's) and puts no choice beside the deduction ("or by GIRO");
 * - "Deducted from salary" only from a deduction phrase on the figure's line or the line after it;
 * - "The employer pays the rest" only from one plain sentence that the employer or company pays the balance (rest,
 *   remainder, remaining premium), with no condition in it ("until", "if", "up to", a percentage);
 * - "The employer pays a share too" only from an "Employer contribution" (or share) line printing a money figure.
 * An employee's share with no employer line says nothing: "Employee contribution" alone does not say who else pays.
 * Pure apart from premiumSalaryShares' one query. Any insurer, any currency.
 */
const MONEY = /(?:[A-Z]{0,3}\$|RM|Rp|SGD|MYR|USD|GBP|EUR|AUD|HKD|\u00a3|\u20ac|\u20b9|\u00a5)?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d,])/g;
const SALARY = /\b(?:deducted\s+(?:monthly\s+)?(?:from|via|through)\s+(?:your\s+|the\s+employee['’]?s?\s+|monthly\s+)?(?:salary|pay(?:roll)?|wages?)|(?:salary|payroll)\s+deductions?|via\s+payroll)\b/i;
const EMPLOYEE_SHARE = /\b(?:employee|staff|member)(?:['’]s)?\s+(?:share|contribution|portion)\b|\byour\s+(?:share|contribution)\b/i;
const OTHER_PERSON = /\b(?:spouse|wife|husband|partner|child(?:ren)?|son|daughter|depend[ae]nts?|family)\b/i;
const CHOICE = /\b(?:or|either|optional|if|unless|may|until|when)\b/i;
const EMPLOYER_REST = /\b(?:employer|company)\b[^.\n]{0,60}?\b(?:pays?|contributes?|bears?|funds?|covers?)\s+(?:for\s+)?(?:the\s+)?(?:balance|rest|remainder|remaining\s+(?:premium|cost|amount|contribution))\b|\b(?:balance|rest|remainder)\b(?:\s+of\s+the\s+(?:premium|cost|contribution))?\s+(?:is\s+)?(?:paid|borne|funded|covered|met)\s+by\s+(?:the\s+|your\s+)?(?:employer|company)\b/i;
const EMPLOYER_HEDGE = /\b(?:if|unless|until|till|may|might|only|except|not|partly|partially|up\s+to|subject|provided|during|first|years?|grades?|when|whether)\b|\d\s*%|per\s*cent/i;
const EMPLOYER_SHARE_LINE = /^\s*(?:the\s+)?(?:employer|company)(?:['’]s)?\s+(?:contribution|share|portion)\b/i;

function figures(line: string): number[] {
  return [...line.matchAll(MONEY)].filter((m) => /[$\u00a3\u20ac\u20b9\u00a5]|RM|Rp|[A-Z]{3}/.test(m[0]) || /\.\d{2}$/.test(m[0]))
    .map((m) => Number(m[1].replace(/,/g, "") + (m[2] ? "." + m[2] : "")));
}

/** The sentence or line a phrase sits in. */
function clauses(text: string): string[] {
  return text.split(/\n|(?<=[.;])\s+/).map((s) => s.trim()).filter(Boolean);
}

/** The line to show under a premium of `amount`, or null. */
export function salaryShareLine(pages: readonly string[], amount: number): string | null {
  if (!(amount > 0)) return null;
  let salary = false, share = false, seen = false;
  for (const text of pages) {
    const lines = String(text ?? "").split(/\r?\n/);
    lines.forEach((line, i) => {
      if (!figures(line).some((f) => Math.abs(f - amount) < 0.005)) return;
      const next = lines[i + 1] && !figures(lines[i + 1]).length ? lines[i + 1] : "";
      // A figure printed alone under its label ("Employee contribution" over "S$25.00 per month").
      const label = /^[\s(]*(?:[A-Z]{0,3}\$|RM|Rp|SGD|USD|GBP|EUR|\u00a3|\u20ac)?\s?\d/.test(line) && lines[i - 1] && !figures(lines[i - 1]).length ? lines[i - 1] : "";
      const own = [label, line, next].join("\n");
      if (OTHER_PERSON.test(own) || EMPLOYER_SHARE_LINE.test(line)) return;
      seen = true;
      // A choice or condition on the deduction's own line ("or by GIRO", "if you opt in") says it may not be paid that way.
      if ([line, next].some((l) => SALARY.test(l) && !CHOICE.test(l))) salary = true;
      if (EMPLOYEE_SHARE.test(label + "\n" + line)) share = true;
    });
  }
  if (!seen || (!salary && !share)) return null;
  const all = pages.join("\n");
  const rest = clauses(all).some((c) => EMPLOYER_REST.test(c) && !EMPLOYER_HEDGE.test(c));
  const also = !rest && all.split(/\r?\n/).some((l, i, ls) => EMPLOYER_SHARE_LINE.test(l) && !EMPLOYER_HEDGE.test(l) && (figures(l).length > 0 || (!!ls[i + 1] && figures(ls[i + 1]).length > 0)));
  const employer = rest ? "The employer pays the rest." : also ? "The employer pays a share too." : "";
  if (salary) return ["Deducted from salary.", employer].filter(Boolean).join(" ");
  return employer ? `The employee's share. ${employer}` : null;
}

/** salaryShareLine for each counted premium's document: one query for the pages that print a salary deduction or an
 * employee's share. `items` maps a document id to the premium counted from it. */
export async function premiumSalaryShares(accountId: string, items: ReadonlyMap<string, number>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!items.size) return out;
  const pages = (await query<{ policy_id: string; text: string }>(
    `SELECT pp.policy_id::text AS policy_id,pp.text FROM policy_pages pp JOIN policies p ON p.id=pp.policy_id
      WHERE pp.account_id=$1 AND pp.policy_id = ANY($2::uuid[]) AND ${activePredicate("p")}
        AND pp.text ~* '(salary|payroll|wages|(employee|staff|member)(''s)?[[:space:]]+(share|contribution|portion))'`,
    [accountId, [...items.keys()]])).rows;
  for (const id of new Set(pages.map((p) => p.policy_id))) {
    const line = salaryShareLine(pages.filter((p) => p.policy_id === id).map((p) => p.text), items.get(id)!);
    if (line) out.set(id, line);
  }
  return out;
}
