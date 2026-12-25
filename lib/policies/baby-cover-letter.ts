/** A letter to a parent that says their new baby is covered under the parent's policy until a printed day: "Your baby is
 * covered under your policy for the first 30 days, until 08/01/2027." The baby's own Home said only that no policy document
 * for them was on file, the opposite of what the letter tells the parent (TE2 round 169 #1). The letter's own sentence is
 * quoted, never a cover verdict. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";

/** "Your son" or "your child" alone may be an older one, so those need "new". */
const COVERED = new RegExp(String.raw`^your\s+(?:(?:new\s?-?(?:born)?\s+)?(?:baby|newborn)|new\s?-?(?:born)?\s+(?:child|son|daughter))\s+(?:is|will\s+be)\s+(?:(?:now|also|automatically)\s+)*covered\s+(?:under|by|on)\s+(?:your|this|the)\s+(?:policy|plan|cover)\b[^.;?]*?\b(?:until|till|up\s+to|to)\s+(?:and\s+including\s+)?(?:the\s+)?${PRINTED_DATE}\.?$`, "i");
const NOT_SAID = /\b(?:if|unless|once|provided|not|only|except|example|subject\s+to)\b/i;
/** The next sentence limits this one ("This applies only if you add your baby by ..."): never quoted without it. */
const LIMITS_IT = /^(?:this|it|that|such|the|cover|however|but)\b/i, AFTERWARDS = /\bafter\s+(?:that|this|then|the)\b/i;

/** The one sentence, with its day still ahead; null when there is none, or two days. Pure. */
export function babyCoverOf(pages: readonly { text: string }[], today: number): { sentence: string; byText: string; day: number } | null {
  const limited = (next?: string) => !!next && LIMITS_IT.test(next) && NOT_SAID.test(next) && !AFTERWARDS.test(next);
  const said = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((s) => s.replace(/\s+/g, " ").trim());
  const found = said.flatMap((sentence, i) => { const m = COVERED.exec(sentence), day = m ? dayOf(m[1]) : null; return m && day != null && sentence.length <= 220 && !NOT_SAID.test(sentence) && !limited(said[i + 1]) ? [{ sentence, byText: m[1], day }] : []; });
  return found.length && new Set(found.map((f) => f.day)).size === 1 && found[0].day >= today ? found[0] : null;
}

/** A later letter that turns the baby's cover down or ends it takes the earlier line back (Critic). It is said as a fact, of
 * the baby and of being covered: never "If you do not add your baby by ...", an older child, or a claim. Pure. */
const BABY = /\b(?:baby|babies|newborn|new\s?-?born|new\s+(?:child|son|daughter))\b/i;
const OF_COVER = /\b(?:cover\w*|insur\w*|polic(?:y|ies)|plan|add(?:ed|ing)?|includ\w*|enrol\w*|applications?)\b/i;
const NOT_A_FACT = /\b(?:if|unless|until|once|should|need\s+not|not\s+(?:need\w*|have\s+to|affect\w*|chang\w*|ended|end|stop\w*|removed|excluded|declined|rejected|refused|cancel\w*)|not\s+yet|do\s+not\s+forget|waiting\s+period|conditions\s+(?:(?:that\s+)?(?:your|the)\s+(?:baby|newborn|child)|present|existing|from\s+birth)|(?:not\s+covered|excluded)\s+for(?!\s+(?:any|now|all)\b))\b|\b(?:no\s+need|claims?|card|gift|older|elder)\b/i;
const NO_COVER = /\b(?:not|never|cannot|can\s?not|unable|no\s+longer|declin\w*|reject\w*|refus\w*|turned\s+down|ended|ends|ceased|cancel\w*|withdrawn|removed|stopped|stops|excluded|instead)\b/i;
/** "Your baby's cover ends on 08/01/2027.", the day the earlier letter gave (`saidDay`): the same news again. Any other day
 * means the earlier letter's day no longer holds (Critic). */
const ENDS_ON = new RegExp(String.raw`\b(?:ends?|stops?)\s+(?:on|after)\s+(?:the\s+)?${PRINTED_DATE}`, "i");
export function babyCoverTakenBack(pages: readonly { text: string }[], saidDay: number): boolean {
  const sameDay = (s: string) => { const m = ENDS_ON.exec(s); return m != null && dayOf(m[1]) === saidDay; };
  return pages.some((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/).some((s) => BABY.test(s) && NO_COVER.test(s) && OF_COVER.test(s) && !NOT_A_FACT.test(s) && !sameDay(s)));
}

/** Letters that name a baby or a new child: noticesAbout reads the newest dozen, which other letters would fill. */
const BABY_PATTERN = String.raw`\m(baby|babies|newborn|new[ -]?born|new\s+(child|son|daughter))\M`;

export type BabyCoverDoc = { documentId: string; title: string | null; sentence: string; byText: string; /** Whose letter it is: "your policy" is theirs. */ to: string };

const isoDay = (iso: string | null) => (iso ? Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000) : null);

/** For a child under one by date of birth, the only one in the household: what the letters to the others say of "your baby".
 * The letter is no older than the birth and its last day no more than half a year after it, so it is about this baby. */
export async function babyCoverLettersFor(accountId: string, familyMemberId: string, today: number): Promise<BabyCoverDoc[]> {
  const people = (await query<{ id: string; name: string; dob: string | null }>(
    `SELECT f.id::text AS id,coalesce(nullif(btrim(f.preferred_name),''),f.display_name) AS name,f.date_of_birth::text AS dob FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const bornOf = (p: { dob: string | null }) => isoDay(p.dob);
  const babies = people.filter((p) => { const b = bornOf(p); return b != null && b <= today && today - b < 366; });
  if (babies.length !== 1 || babies[0].id !== familyMemberId) return [];
  const born = bornOf(babies[0])!, out = new Map<string, BabyCoverDoc>();
  for (const parent of people) {
    if (parent.id === familyMemberId) continue;
    const letters = await noticesAbout(accountId, parent.id, ["insurer_letter", "claim_decision", "other"], BABY_PATTERN);
    for (const d of letters) {
      const found = babyCoverOf(d.pages, today), number = normalizedIdentifier(d.policy_number);
      if (!found || (d.day != null && d.day < born) || found.day < born || found.day - born > 183) continue;
      // A letter of the same policy printed later, or with no day to tell.
      if (letters.some((o) => o.id !== d.id && number && normalizedIdentifier(o.policy_number) === number && maybeSameInsurer(o.insurer, d.insurer) && (o.day == null || d.day == null || o.day > d.day) && babyCoverTakenBack(o.pages, found.day))) continue;
      const key = `${lapseWarningTitle(d)}|${found.sentence.toLowerCase()}`;
      if (!out.has(key)) out.set(key, { documentId: d.id, title: lapseWarningTitle(d), sentence: found.sentence, byText: found.byText, to: parent.name });
    }
  }
  return [...out.values()];
}
