import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { plain, sentencesOf, WHOLE_TITLE } from "@/lib/policies/age-limit-rules";
import type { PolicyDate } from "@/lib/policies/policy-dates";

/** Cover that stops with the job, as its own certificate prints it: "Cover ends on your last day of work." (TE2 round 172
 * #3: an employer's certificate showed only "Until 31 Dec 2026", as if it would last until then whatever happened.) Quoted
 * whole, as printed, so no condition of it is lost, and no date is worked out.
 *
 * Only a sentence that opens with the whole policy's cover ending, tied to the employee's own job, and standing under no
 * title about one benefit; never a rider, a premium or a dependant's cover. */
const WHO = String.raw`(?:your|(?:the|an)\s+(?:insured\s+)?(?:employee|member)['’]s|(?:the|an)\s+insured\s+person['’]s|his\s+or\s+her|their)`;
const HE = String.raw`(?:you|(?:the|an)\s+(?:insured\s+)?(?:employee|member)|(?:the|an)\s+insured\s+person)`;
const FIRM = String.raw`(?:(?:the|your)\s+(?:company|employer|organi[sz]ation|firm|policyholder))`;
const ENDS = String.raw`(?:ends?|ceases?|stops?|terminates?|expires?|(?:is|are)\s+terminated)`;
const JOB = String.raw`(?:(?:the\s+(?:date|day)\s+(?:of\s+|that\s+|on\s+which\s+)?)?(?:${WHO}\s+last\s+(?:working\s+day|day\s+(?:of|at)\s+(?:work|employment|service))|${HE}\s+(?:leaves?|resigns?|retires?|stops?\s+working|(?:is|are)\s+no\s+longer\s+(?:employed|working)|ceases?\s+to\s+be\s+(?:employed|an\s+employee))|${WHO}\s+(?:employment|job|service)\s+${ENDS}|(?:the\s+)?(?:end|ending|termination|cessation)\s+of\s+(?:${WHO}\s+)?employment))`;
const AT = String.raw`(?:(?:\d{1,3}|thirty|sixty|ninety)\s+days\s+after|at\s+the\s+end\s+of\s+the\s+month\s+(?:in\s+which|when|of)|immediately\s+(?:on|upon|when|after)|on|upon|when|once|if|at|after|with)`;
const COVER = String.raw`(?:(?:the|this|your|all)\s+)?(?:insurance\s+|group\s+)?cover(?:age)?(?:\s+(?:under|on)\s+(?:this|the|your)\s+(?:group\s+)?(?:policy|plan|scheme|certificate))?`;
/** After the job: with whom, or where, then the rest of the sentence only as a further end or a condition said in full. */
const TAIL = String.raw`(?:\s+(?:with|of|by|for|at)\s+${FIRM}|\s+(?:${FIRM}|employment|work|service|(?:your|the|their)\s+job))?(?:,?\s+(?:or|and|unless|if|whichever)\s[^;]*)?\s*\.`;
const LIMIT = new RegExp(String.raw`^(?:${COVER}\s+(?:will\s+)?(?:automatically\s+)?${ENDS}\s+${AT}\s+${JOB}|you\s+(?:are|will\s+be|remain)\s+covered\s+(?:only\s+)?(?:until|till|up\s+to)\s+${JOB}|you\s+(?:are|will\s+be|remain)\s+covered\s+(?:only\s+)?(?:while|as\s+long\s+as|for\s+as\s+long\s+as)\s+you\s+(?:are\s+(?:employed|working)|work|remain\s+(?:employed|an\s+employee)))${TAIL}$`, "i");
/** Said of one part of the cover, or of other people on it. */
const OTHER = /\b(?:premiums?|riders?|benefits?|waiver|sum\s+(?:assured|insured)|dental|maternity|optional|spouse|child(?:ren)?|dependants?|dependents?|helpers?|maids?|except)\b/i;

/** The sentences a document's pages print. `names` are its own stored names (product, insurer), which say nothing about the
 * section a line stands in. Pure. */
export function printedJobEnds(pages: readonly string[], names: readonly (string | null)[] = []): string[] {
  const own = new Set(names.map((n) => plain(n ?? "")).filter((n) => n.length >= 5));
  const out = new Map<string, string>();
  for (const page of pages) {
    const all = sentencesOf(page);
    for (const [at, s] of all.entries()) {
      if (s.length > 220 || !LIMIT.test(s) || OTHER.test(s)) continue;
      const title = all.slice(0, at).reverse().find((t) => !/[.;]$/.test(t) && !/:\s*\S/.test(t) && !/\t/.test(t) && !own.has(plain(t)));
      if (title && !WHOLE_TITLE.test(title)) continue;
      if (!out.has(plain(s))) out.set(plain(s), s);
    }
  }
  return [...out.values()];
}

/** The one sentence for a policy: the first its paper prints; where two of its papers print it differently, which one holds
 * is not known and nothing is said. Pure. */
export function jobEndOf(byDocument: readonly (readonly string[])[]): string | null {
  const said = byDocument.filter((s) => s.length);
  if (!said.length) return null;
  return said[0].find((s) => said.every((d) => d.some((o) => plain(o) === plain(s)))) ?? null;
}

/** Sets `endsWithJob` on the policies still shown as cover. A letter that ends this person's own cover says more. */
export async function withJobEnds(accountId: string, policies: PolicyDate[]): Promise<void> {
  const may = policies.filter((p) => !p.personEnd && !p.shortTerm && !p.severalPolicies && !p.lapsed && p.state !== "ended" && p.state !== "not_renewed" && p.state !== "renewal_due");
  const ids = [...new Set(may.flatMap((p) => p.documentIds))];
  if (!ids.length) return;
  const rows = (await query<{ id: string; text: string; product: string | null; insurer: string | null }>(
    `SELECT pg.policy_id::text AS id,pg.text,d.product_name AS product,d.insurer FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
      WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND pg.text ~* 'cover' AND pg.text ~* '(employ|last[[:space:]]+(working[[:space:]]+)?day|leave|resign|retire|working|job|service)'
      ORDER BY pg.policy_id,pg.page_number`, [accountId, ids])).rows;
  const by = new Map([...new Set(rows.map((r) => r.id))].map((id) => { const mine = rows.filter((r) => r.id === id); return [id, printedJobEnds(mine.map((r) => r.text), [mine[0].product, mine[0].insurer])]; }));
  for (const p of may) { const s = jobEndOf(p.documentIds.map((id) => by.get(id) ?? [])); if (s) p.endsWithJob = s; }
}
