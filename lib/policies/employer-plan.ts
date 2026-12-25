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
/** Letters in either case: the employee line is matched case-sensitively, because a name is told from words by its capitals. */
const anyCase = (words: string) => words.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`).replaceAll(" ", "[[:space:]]+");
/** A person's full name: two to eight words that each start with a capital, or a name's small words ("bin", "s/o", "van der"). */
const NAME_WORD = String.raw`[[:upper:]][[:alpha:]'’.-]*`;
const NAME = String.raw`${NAME_WORD}(?:[[:blank:]]*,?[[:blank:]](?:${NAME_WORD}|bin|binte|binti|bte|bt|[SDsd]/[Oo]|[Aa]/[LPlp]|de|del|della|da|dos|das|do|du|di|la|le|van|von|der|den|al|ibn|el)){1,7}`;
/** Words a form or a definition starts with, also in capitals ("Employee: Not Applicable", "Employee: Full-Time Staff"). */
const NOT_A_NAME = anyCase("(?:yes|no|none|nil|not|any|anyone|someone|the|means|mean|each|every|all|your|who|person|persons|individual|individuals|please|tick|refers|refer|staff|full|part|permanent|discount|plan|option|category|class|details|name|signature|paid|cover|covered|insured|spouse|child|dependant|dependent|group|basic|optional|core|monthly|annual|human|contact|rate|rates|premium|premiums|benefit|benefits|salary|eligible|personal|must|age|new hires?|sum (?:insured|assured)|to be|as (?:defined|stated|shown|per)|see (?:below|above|page|schedule|section|table|note|policy|the|your)|you (?:are|may|must|can|have|will)|a (?:person|member|worker|staff|full|part|permanent))");
/** "Employee: Jason Lim", "Employee (Member): Jason Lim", "Insured member (employee): Jason Lim"; after the name only the
 * line's end, a bracket, a comma, a dash, a number ("S1234567A"), or the next column or label ("Date of birth:"). */
export const EMPLOYEE_LINE_SQL = String.raw`^[[:space:]]*(?:(?:${anyCase("name of")}[[:space:]]+)?(?:${anyCase("(?:insured|covered|eligible)")}[[:space:]]+)?${anyCase("employee")}(?:[[:space:]]+${anyCase("name")}|['’][Ss][[:space:]]+${anyCase("name")}|[[:blank:]]*[(]${anyCase("(?:member|insured|life assured)")}[)])?|(?:${anyCase("(?:insured|covered)")}[[:space:]]+)?${anyCase("(?:member|person|insured)")}[[:blank:]]*[(]${anyCase("employee")}[)])[[:blank:]]*:[[:blank:]]*(?!${NOT_A_NAME}(?:[^[:alpha:]]|$))${NAME}(?:[[:blank:]]*$|[[:blank:]]{2}|[[:blank:]]*[(,;|–-]|[[:blank:]]+[[:alpha:]]*[0-9]|(?:[[:blank:]]+[[:alpha:]/.]+){1,4}[[:blank:]]*:)`;
export const EMPLOYER_PAYS_SQL = String.raw`(?:^|[.;:][[:space:]])[[:space:]]*(?:the[[:space:]]+|your[[:space:]]+|all[[:space:]]+)?premiums?[[:space:]]*(?:is|are|:)[[:space:]]*(?:fully[[:space:]]+)?(?:paid|borne|funded)[[:space:]]+(?:in[[:space:]]+full[[:space:]]+)?by[[:space:]]+(?:the|your)[[:space:]]+employer[[:blank:]]*(?:[.]|$)|(?:^|[.;:][[:space:]])[[:space:]]*(?:the|your)[[:space:]]+employer[[:space:]]+pays[[:space:]]+(?:the|your|all)[[:space:]]+premiums?(?:[[:space:]]+(?:for|of)[[:space:]]+(?:this|your)[[:space:]]+(?:cover|policy|plan))?[[:blank:]]*(?:[.]|$)`;
/** The same words inside a condition, also where the line wraps ("... if the / premiums are paid by the employer."). */
export const EMPLOYER_PAYS_IF_SQL = String.raw`\m(?:if|where|when|whenever|whether|unless|until|while|once|that|which)[[:space:]]+(?:(?:the|your|all)[[:space:]]+)?premiums?[[:space:]]*(?:is|are)[[:space:]]`;
/** Someone the household employs, or a policy for a business's workers. */
export const EMPLOYS_SOMEONE_SQL = String.raw`\m(?:helpers?|maids?|domestic[[:space:]]+workers?|foreign[[:space:]]+workers?|work[[:space:]]+injury|work(?:ers?|men)['’]?s?[[:space:]]+compensation)\M`;

const js = (pattern: string, flags = "imu") => new RegExp(pattern.replace(/\\[mM]/g, "\\b").replace(/\[\[:space:\]\]/g, "\\s").replace(/\[\[:blank:\]\]/g, "[^\\S\\n]").replace(/\[\[:alpha:\]\]/g, "\\p{L}").replace(/\[\^\[:alpha:\]\]/g, "\\P{L}").replace(/\[:alpha:\]/g, "\\p{L}").replace(/\[\[:upper:\]\]/g, "\\p{Lu}"), flags);
const EMPLOYEE_LINE = js(EMPLOYEE_LINE_SQL, "mu"), EMPLOYER_PAYS = js(EMPLOYER_PAYS_SQL), EMPLOYS_SOMEONE = js(EMPLOYS_SOMEONE_SQL), EMPLOYER_PAYS_IF = js(EMPLOYER_PAYS_IF_SQL);

/** Whether a document's pages print it as cover through work. Pure. */
export function employerPlanPrinted(pages: { text: string }[]): boolean {
  return pages.some((p) => EMPLOYEE_LINE.test(p.text) || (EMPLOYER_PAYS.test(p.text) && !EMPLOYER_PAYS_IF.test(p.text))) && !pages.some((p) => EMPLOYS_SOMEONE.test(p.text));
}

/** The same test in SQL, for a policies row aliased `p` and its stored pages. */
export const EMPLOYER_PLAN_SQL = (p = "p") => {
  const page = (pattern: string, unless?: string, op = "~*") => `EXISTS(SELECT 1 FROM policy_pages ep WHERE ep.policy_id=${p}.id AND ep.account_id=${p}.account_id AND ep.text ${op} '(?n)${pattern.replaceAll("'", "''")}'${unless ? ` AND ep.text !~* '(?n)${unless}'` : ""})`;
  return `((${page(EMPLOYEE_LINE_SQL, undefined, "~")} OR ${page(EMPLOYER_PAYS_SQL, EMPLOYER_PAYS_IF_SQL)}) AND NOT ${page(EMPLOYS_SOMEONE_SQL)})`;
};
