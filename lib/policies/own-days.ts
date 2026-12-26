import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { loadAgeLimits } from "@/lib/policies/age-limit";
import { CHILD_RELATION, ON_THE_BIRTHDAY as ENDS_ON_BIRTHDAY, ageLimitFor, plain, sentencesOf, type AgeLimit } from "@/lib/policies/age-limit-rules";
import { applyPersonEnds } from "@/lib/policies/person-end-dates";
import { dayOf, dayText, type PolicyDate } from "@/lib/policies/policy-dates";

/**
 * Two days a policy's own paper gives a household that its end date hides (TE2 round 199):
 * - "A child's cover ends on the child's 21st birthday.": with the birth date on file, that birthday is the last day of the
 *   child's cover when it comes before the policy's end. One already past changes no date (the insurer may have kept them on):
 *   the sentence is quoted beside the birthday.
 * - "You can change this plan to a whole life plan without health questions until 28 February 2027.": a right that is lost
 *   once the day passes, quoted whole while it is ahead.
 * Said on Home and Life stages only; nothing here decides what is covered.
 */
export type OwnDaysPerson = { id: string; name: string; relationship: string | null; dateOfBirth: string | null };

const iso = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
/** The day someone turns `age`, as a day number; null when the birth date can't be read. 29 February counts as 1 March in other years. */
function birthday(born: string, age: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(born);
  return m ? Date.UTC(Number(m[1]) + age, Number(m[2]) - 1, Number(m[3])) / 86_400_000 : null;
}

/** Another line about children or their age that may let one stay: "Children in national service stay covered until 25.", "However, it goes
 * on if you ask us.", "The cover may be extended". Then the birthday alone settles nothing and no date is moved (Critic 2). */
const ABOUT_CHILD = /\b(?:child(?:ren)?|dependants?|dependents?|sons?|daughters?|birthday|students?|school|university|college|national\s+service|unmarried)\b/i;
const STAYS = /\b(?:stays?|remains?|continues?|continued|carr(?:y|ies)\s+on|goes?\s+on|keeps?|longer|extend\w*|extension|still|does\s+not\s+apply|unless|except\w*|full[\s-]?time|(?:covered|insured|eligible)\s+(?:to|until|till|up\s+to|if|while)|up\s+to\s+(?:age\s+)?\d)\b/i;
/** A second age for a child, however it is said: "If the child is not married, cover runs to age 23." (TE2 on PR 1611). */
const SECOND_AGE = /\b(?:ages?|aged|to|until|till|before|under|reach(?:es)?|turns?|is|are)\s+(?:of\s+)?(?:1[5-9]|2\d|30)\b(?!\s*(?:%|days?|months?|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|[.,\/-]\d)|\b(?:1[5-9]|2\d|30)(?:st|nd|rd|th)\s+birthday\b|\b(?:1[5-9]|2\d|30)\s+years?\s+(?:old|of\s+age)\b/i;
export function mayStayLonger(pages: readonly string[]): boolean {
  return pages.some((text) => { const all = sentencesOf(text); return all.some((s, i) => {
    if (ENDS_ON_BIRTHDAY.test(s)) return /^(?:however|but|unless|except\w*|otherwise|provided|if|this\s+(?:does|rule|limit|age))\b|\bextended\b/i.test(all[i + 1] ?? "");
    return ABOUT_CHILD.test(s) ? STAYS.test(s) || SECOND_AGE.test(s) : /\b(?:stays?|cover(?:ed|age)?|insured|plan|policy)\b/i.test(s) && SECOND_AGE.test(s);
  }); });
}

/** Ends a child's cover on the birthday their policy names. `limits` by document id (age-limit.ts). Pure. */
export function withChildBirthday(policies: PolicyDate[], limits: ReadonlyMap<string, readonly AgeLimit[]>, person: OwnDaysPerson, today: number,
  /** Documents that may let a child stay longer, or whose policyholder is this person: a rule for that holder's children is not theirs. */ unsettled: ReadonlySet<string> = new Set()): PolicyDate[] {
  if (!person.dateOfBirth || !CHILD_RELATION.test((person.relationship ?? "").trim())) return policies;
  return policies.map((p) => {
    if (p.shortTerm || p.severalPolicies || p.personEnd || p.lapsed || p.documentIds.some((id) => unsettled.has(id)) || !(p.state === "until" || p.state === "ends_soon" || p.state === "renewed")) return p;
    const said = new Map(p.documentIds.flatMap((id) => limits.get(id) ?? []).map((l) => [plain(l.sentence), l]));
    // Two different rules for a child on the policy's papers: which one holds is not known.
    const limit = ageLimitFor([...said.values()], { relationship: person.relationship, age: 0 });
    const day = limit?.onBirthday ? birthday(person.dateOfBirth!, limit.age) : null;
    const end = dayOf(p.state === "renewed" ? p.renewal?.until ?? null : p.nextTerm?.until ?? p.endsOn);
    if (!limit || day == null || end == null || day >= end || day < (dayOf(p.startedOn) ?? day)) return p;
    const byAge = { sentence: limit.sentence, age: limit.age };
    if (day < today) return { ...p, pastBirthday: { ...byAge, name: person.name, onText: dayText(day) } };
    const [own] = applyPersonEnds([p], new Map([[p.documentIds[0], [{ memberId: person.id, on: iso(day), passed: false, convertBy: null }]]]), person, today);
    return own.personEnd ? { ...own, personEnd: { ...own.personEnd, byAge } } : p;
  });
}

const PLAN = String.raw`(?:(?:this|your|the)\s+)(?:\w+\s+)?(?:policy|plan|cover(?:age)?)`;
const CHANGE = new RegExp(String.raw`^you\s+(?:can|may|have\s+the\s+(?:right|option)\s+to)\s+(?:change|convert|switch)\s+${PLAN}\s+(?:in)?to\s+(?:an?|any|another)\s+[^.;:\d]{3,120}?\s(?:until|till|up\s+to|by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}\.$`, "i");
/** A rule, an example or a condition that another line may settle. */
const NOT_THIS = /\b(?:example|e\.g\.|sample|specimen|illustrat\w*|unless|except|riders?|spouse|child(?:ren)?|dependants?)\b/i;
/** The next sentence changes it: neither is quoted without the other. */
const CHANGES_IT = /^(?:however|but|unless|except\w*|otherwise|provided|only\s+if|this\b|the\s+(?:option|right)\b|if\s)/i;

/** Who may do it, said next: quoted with the day. */
const WHO_MAY = /^you\s+(?:must|need\s+to|have\s+to)\b.*\b(?:this|change|convert|switch|option)\b/i;

/** The sentences giving a last day, still ahead, to change the plan to another kind. Pure. */
export function changeByLines(pages: readonly string[], today: number): string[] {
  const out = new Map<string, string>();
  for (const page of pages) { const all = sentencesOf(page); for (const [i, s] of all.entries()) {
    const day = s.length <= 220 && !NOT_THIS.test(s) && !CHANGES_IT.test(all[i + 1] ?? "") ? dayOf(CHANGE.exec(s)?.[1]) : null;
    if (day != null && day >= today) out.set(plain(s), WHO_MAY.test(all[i + 1] ?? "") ? `${s} ${all[i + 1]}` : s);
  } }
  return [...out.values()];
}

/** Both, for the policies a person's Home or Life stages lists. A child's age limits are read only for a child whose birth date is on file. */
export async function withOwnDays(accountId: string, policies: PolicyDate[], person: OwnDaysPerson, today: number): Promise<PolicyDate[]> {
  const current = policies.filter((p) => p.state !== "ended" && p.state !== "not_renewed" && p.state !== "renewal_due" && !p.shortTerm && !p.severalPolicies && !p.lapsed);
  const ids = [...new Set(current.flatMap((p) => p.documentIds))];
  if (!ids.length) return policies;
  const child = !!person.dateOfBirth && CHILD_RELATION.test((person.relationship ?? "").trim());
  const [limits, pages, papers] = await Promise.all([child ? loadAgeLimits(accountId, ids) : new Map<string, AgeLimit[]>(),
    query<{ id: string; text: string }>(`SELECT pg.policy_id::text AS id,pg.text FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
      WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND d.document_role IN ('personal_schedule','schedule','certificate')
        AND pg.text ~* 'you[[:space:]]+(can|may|have)[^.]*(change|convert|switch)' ORDER BY pg.policy_id,pg.page_number`, [accountId, ids]),
    child ? query<{ id: string; own: boolean; text: string | null }>(`SELECT d.id::text AS id,EXISTS(SELECT 1 FROM family_members m WHERE m.id=$3 AND m.account_id=d.account_id AND ${activePredicate("m")}
          AND lower(btrim(d.extracted_json->>'policyholder')) IN (lower(btrim(m.display_name)),lower(btrim(m.preferred_name)))) AS own,
        (SELECT string_agg(pg.text,E'\\n' ORDER BY pg.page_number) FROM policy_pages pg WHERE pg.policy_id=d.id AND pg.account_id=d.account_id AND pg.text ~* '(child|dependant|dependent|daughter|son|birthday|student|school|university|college|national[[:space:]]+service|unmarried)') AS text
      FROM policies d WHERE d.account_id=$1 AND d.id=ANY($2::uuid[]) AND ${activePredicate("d")}`, [accountId, ids, person.id]) : { rows: [] }]);
  const unsettled = new Set(papers.rows.filter((r) => r.own || mayStayLonger([r.text ?? ""])).map((r) => r.id));
  return withChildBirthday(policies, limits, person, today, unsettled).map((p) => {
    if (!current.some((c) => c.key === p.key)) return p;
    const lines = [...new Map(p.documentIds.flatMap((id) => changeByLines(pages.rows.filter((r) => r.id === id).map((r) => r.text), today)).map((s) => [plain(s), s])).values()];
    return lines.length === 1 ? { ...p, changeBy: lines[0] } : p;
  });
}
