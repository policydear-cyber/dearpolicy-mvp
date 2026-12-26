import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { nameWords } from "@/lib/family/name-words";
import { sentencesOf } from "@/lib/policies/age-limit-rules";
import { letterAsksFor } from "@/lib/policies/letter-asks";
import { loadPolicyDates } from "@/lib/policies/policy-dates-load";

/**
 * What the parents' papers say of a baby just born, on the baby's own Home, which said only "No policy document for Leo is
 * on file yet." (TE2 round 204 #2):
 * - the plan's own sentences while their days run: "A newborn is covered free for the first 30 days after birth.", "You can
 *   add your baby within 60 days of birth without health questions.";
 * - a letter to a parent that asks for something for this baby by name: "To add Leo to your plan, please send us the birth
 *   certificate by 31 January 2027."
 * Quoted as printed; nothing here says the baby is covered.
 */
export type BabyPlanLine = { documentId: string; title: string | null; sentence: string; byText: string; /** Whose letter it is. */ to?: string; /** The plan's own paper, not a letter. */ paper?: true };

const BABY = String.raw`(?:(?:an?|any|your|the)\s+)?(?:new\s?-?(?:born)?\s+)?(?:babies|baby|newborns?|new-?born\s+child(?:ren)?|child(?:ren)?)`;
const DAYS = String.raw`(?:the\s+)?(?:first\s+)?(\d{1,3})\s+(days|months)\s+(?:after|from|of|following)\s+(?:(?:the|its|their|your\s+baby['’]s)\s+)?(?:date\s+of\s+)?(?:birth|life)`;
const SHAPES = [
  new RegExp(String.raw`^${BABY}\s+(?:is|are|will\s+be)\s+(?:(?:also|automatically)\s+)?covered\s+[^.;:\d]{0,60}?(?:for|during|in)\s+${DAYS}[.!]?$`, "i"),
  new RegExp(String.raw`^you\s+(?:can|may|must|should|need\s+to)\s+(?:add|enrol|include|register)\s+${BABY}\s+[^.;:\d]{0,60}?(?:within|in|during)\s+${DAYS}(?:,?\s+(?:without|with\s+no)\s+[^.;:\d]{3,80})?[.!]?$`, "i"),
];
const A_BABY = /\b(?:bab(?:y|ies)|new\s?-?born\w*)\b/i, NOT_PLAIN = /\b(?:if|unless|provided|except\w*|example|sample|specimen|not|only|optional|riders?|subject\s+to)\b/i;
/** Or a sentence near it takes some babies or some care away: "Congenital conditions are not covered." */
const TAKES_AWAY = /\b(?:bab(?:y|ies)|new\s?-?born\w*|birth|congenital|premature)\b[^.]*\b(?:not|excluded|excludes?|unless|only|must|except\w*)\b|\b(?:not|excluded|excludes?|only|must)\b[^.]*\b(?:bab(?:y|ies)|new\s?-?born\w*|congenital|premature)\b/i;
/** Under one of these the sentence is another plan's, or an option this household may not have. */
const OPTION_HEAD = /\b(?:optional|riders?|add-?ons?|examples?|sample|specimen|if\s+(?:chosen|selected|bought)|not\s+(?:selected|taken|included))\b/i;
/** The next sentence bounds this one: neither is quoted without the other. */
const BOUNDS_IT = /^(?:this|it|however|but|unless|except\w*|provided|only|if|cover\s+(?:is|does)|we\s+(?:do|will)\s+not)\b/i;

/** The plan's sentences about a newborn whose days have not run out for a baby born on `born`. Pure. */
export function babyLinesOf(pages: readonly string[], born: number, today: number): string[] {
  const out = new Map<string, string>();
  for (const page of pages) { const all = sentencesOf(page); for (const [i, s] of all.entries()) {
    const m = s.length <= 220 && A_BABY.test(s) && !NOT_PLAIN.test(s) ? SHAPES.map((re) => re.exec(s)).find(Boolean) : null;
    if (!m || BOUNDS_IT.test(all[i + 1] ?? "")) continue;
    const head = all.slice(0, i).reverse().find((l) => l.split(/\s+/).length <= 8 && !/[.!?:]$/.test(l) && !/\d/.test(l)) ?? "";
    if (OPTION_HEAD.test(head) || all.some((o) => o !== s && TAKES_AWAY.test(o) && !SHAPES.some((re) => re.test(o)))) continue;
    const n = Number(m[1]), last = /^m/i.test(m[2]) ? (() => { const d = new Date(born * 86_400_000); d.setUTCMonth(d.getUTCMonth() + n); return Math.floor(d.getTime() / 86_400_000); })() : born + n;
    if (n && today >= born && today <= last) out.set(s.toLowerCase(), s);
  } }
  return [...out.values()];
}

/** Does the sentence name this baby, and nobody else of the family by the same word? Pure. */
export function namesBaby(sentence: string, baby: string, others: readonly string[]): boolean {
  const first = nameWords(baby.split(/\s+/)[0] ?? "")[0];
  if (!first || first.length < 2 || others.some((o) => nameWords(o).includes(first))) return false;
  // As a name, with its capital: a child called May is not "you may".
  // Nor a child called May the month in "by 31 May 2027", Grace the "grace period", or Will the first word of a question.
  const words = sentence.replace(new RegExp(PRINTED_DATE, "gi"), " ").replace(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}\b/g, " ").replace(/\bgrace\s+period\b/gi, " ").replace(/^\s*(?:may|will|grace|mark|hope)\b/i, " ");
  return words.split(/[^\p{L}\p{M}'’-]+/u).some((w) => /^\p{Lu}/u.test(w) && nameWords(w.replace(/['’]s$/u, "")).includes(first));
}

const PARENT = /^(?:self|spouse|husband|wife|partner)$/i, OWN_CHILD = /^(?:child|son|daughter)$/i;
type Person = { id: string; display_name: string; relationship: string | null; dob: string | null };

export async function babyPlanLinesFor(accountId: string, familyMemberId: string, today: number): Promise<BabyPlanLine[]> {
  const people = (await query<Person>(`SELECT f.id::text AS id,f.display_name,f.relationship,f.date_of_birth::text AS dob FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const baby = people.find((p) => p.id === familyMemberId), born = baby?.dob ? Math.floor(Date.parse(`${baby.dob}T00:00:00Z`) / 86_400_000) : null;
  if (!baby || born == null || Number.isNaN(born) || born > today || today - born > 366 || !OWN_CHILD.test(baby.relationship ?? "")) return [];
  const parents = people.filter((p) => PARENT.test(p.relationship ?? "")), others = people.filter((p) => p.id !== baby.id).map((p) => p.display_name);
  const out = new Map<string, BabyPlanLine>();
  const [letters, dates] = await Promise.all([Promise.all(parents.map((p) => letterAsksFor(accountId, p.id, today))), Promise.all(parents.map((p) => loadPolicyDates(accountId, p.id)))]);
  for (const [i, asks] of letters.entries()) for (const a of asks) if (!a.approval && !a.declined && namesBaby(a.sentence, baby.display_name, others) && !out.has(a.documentId + a.sentence))
    out.set(a.documentId + a.sentence, { documentId: a.documentId, title: a.title, sentence: a.sentence, byText: a.byText, to: a.to ?? parents[i].display_name });
  // Only a plan in force now, by its own dates, that does not already list the baby.
  const plans = dates.flatMap((d) => d.policies.filter((p) => (p.state === "until" || p.state === "ends_soon" || p.state === "renewed") && !p.lapsed && !p.shortTerm && !p.severalPolicies && !p.personEnd && !p.startsText));
  const ids = [...new Set(plans.flatMap((p) => p.documentIds))];
  if (!ids.length) return [...out.values()];
  const pages = (await query<{ id: string; text: string }>(`SELECT pg.policy_id::text AS id,pg.text FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
    WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND d.document_role IN ('personal_schedule','schedule','certificate') AND pg.text ~* '\\m(baby|babies|new[ -]?born)'
      AND NOT EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.family_member_id=$3) ORDER BY pg.policy_id,pg.page_number`, [accountId, ids, familyMemberId])).rows;
  for (const p of plans) {
    const documentId = p.documentIds.find((id) => pages.some((r) => r.id === id));
    const said = documentId ? babyLinesOf(pages.filter((r) => p.documentIds.includes(r.id)).map((r) => r.text), born, today) : [];
    if (documentId && said.length && !out.has(documentId)) out.set(documentId, { documentId, title: p.name, sentence: said.join(" "), byText: "", paper: true });
  }
  return [...out.values()];
}
