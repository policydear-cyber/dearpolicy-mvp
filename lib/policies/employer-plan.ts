/** Cover a person has through their work: an employer's scheme prints who the employee is ("Employee: Jason Lim"), or that the
 * employer pays the premium ("Premiums are paid by the employer."). Its card on Documents said "Personal policy", though it
 * stops with the job (TE2 round 156 #3: three certificates of one employer's scheme were all "Personal policy").
 *
 * Only what the page prints decides, never the insurer, the product's name or a group number: a school or a union has a
 * group number too. The two statements are read at the start of a line or a sentence, so a personal policy that mentions an
 * employer in a condition ("If premiums are paid by the employer, …") is not one. Never a policy an employer buys for a
 * helper or a worker, which prints "Employee" about someone the household employs.
 *
 * One pattern for SQL (PostgreSQL ARE, case-insensitive, `n` so ^ is a line's start) and for pure code, as in
 * lib/documents/application-paper.ts. */
export const EMPLOYEE_LINE_SQL = String.raw`^[[:space:]]*(?:name[[:space:]]+of[[:space:]]+)?(?:insured[[:space:]]+|covered[[:space:]]+|eligible[[:space:]]+)?employee(?:[[:space:]]+name)?[[:blank:]]*:[[:blank:]]*(?!(?:yes|no|none|nil|n[[:blank:]]*/?[[:blank:]]*a|not|any|anyone|someone|a|an[[:blank:]]+(?:individual|person|employee)|the|means?|each|every|all|your?|who|person)\M)[[:alpha:]][^\n;]{0,80}$`;
export const EMPLOYER_PAYS_SQL = String.raw`(?:^|[.;:][[:space:]])[[:space:]]*(?:the[[:space:]]+|your[[:space:]]+|all[[:space:]]+)?premiums?[[:space:]]*(?:is|are|:)[[:space:]]*(?:fully[[:space:]]+)?(?:paid|borne|funded)[[:space:]]+(?:in[[:space:]]+full[[:space:]]+)?by[[:space:]]+(?:the|your)[[:space:]]+employer[[:blank:]]*(?:[.]|$)`;
/** The same words inside a condition, also where the line wraps ("... if the / premiums are paid by the employer."). */
export const EMPLOYER_PAYS_IF_SQL = String.raw`\m(?:if|where|when|whenever|whether|unless|until|while|once|that|which)[[:space:]]+(?:(?:the|your|all)[[:space:]]+)?premiums?[[:space:]]*(?:is|are)[[:space:]]`;
/** Someone the household employs, or a policy for a business's workers. */
export const EMPLOYS_SOMEONE_SQL = String.raw`\m(?:helpers?|maids?|domestic[[:space:]]+workers?|foreign[[:space:]]+workers?|work[[:space:]]+injury|work(?:ers?|men)['’]?s?[[:space:]]+compensation)\M`;

const js = (pattern: string) => new RegExp(pattern.replace(/\\[mM]/g, "\\b").replace(/\[\[:space:\]\]/g, "\\s").replace(/\[\[:blank:\]\]/g, "[^\\S\\n]").replace(/\[\[:alpha:\]\]/g, "\\p{L}"), "imu");
const EMPLOYEE_LINE = js(EMPLOYEE_LINE_SQL), EMPLOYER_PAYS = js(EMPLOYER_PAYS_SQL), EMPLOYS_SOMEONE = js(EMPLOYS_SOMEONE_SQL), EMPLOYER_PAYS_IF = js(EMPLOYER_PAYS_IF_SQL);

/** Whether a document's pages print it as cover through work. Pure. */
export function employerPlanPrinted(pages: { text: string }[]): boolean {
  return pages.some((p) => EMPLOYEE_LINE.test(p.text) || (EMPLOYER_PAYS.test(p.text) && !EMPLOYER_PAYS_IF.test(p.text))) && !pages.some((p) => EMPLOYS_SOMEONE.test(p.text));
}

/** The same test in SQL, for a policies row aliased `p` and its stored pages. */
export const EMPLOYER_PLAN_SQL = (p = "p") => {
  const page = (pattern: string, unless?: string) => `EXISTS(SELECT 1 FROM policy_pages ep WHERE ep.policy_id=${p}.id AND ep.account_id=${p}.account_id AND ep.text ~* '(?n)${pattern.replaceAll("'", "''")}'${unless ? ` AND ep.text !~* '(?n)${unless}'` : ""})`;
  return `((${page(EMPLOYEE_LINE_SQL)} OR ${page(EMPLOYER_PAYS_SQL, EMPLOYER_PAYS_IF_SQL)}) AND NOT ${page(EMPLOYS_SOMEONE_SQL)})`;
};
