/** What an insurer's letter tells a household expecting a baby: until when after the birth the baby can be added ("Please
 * tell us within 30 days of the birth."), and that a maternity benefit will not have started by the due date. Both were on
 * no page (TE2 round 185 #2): the first is a deadline new parents easily miss, the second is a bill they did not expect.
 * The letter's own words are quoted; no day is worked out and nothing is said about what is covered. */
import { query } from "@/lib/db/client";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterGreets } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";

const BABY = /\b(?:baby|babies|newborns?|new\s?-?born|new\s+child)\b/i;
const A_BABY = String.raw`(?:your|the)\s+(?:new\s+)?(?:baby|newborn|child)`;
const WITHIN = String.raw`within\s+(?:the\s+first\s+)?(\d{1,3})\s+(days|weeks|months)\s+(?:of|after|from)\s+(?:(?:(?:the|your|their)\s+(?:(?:baby|newborn|child)['’]s\s+)?)?(?:date\s+of\s+)?birth|(?:the|your)\s+(?:baby|child)\s+being\s+born)`;
const TELL = String.raw`(?:tell|inform|notify|contact|call|write\s+to|let)\s+us(?:\s+know)?`;
const ADD = String.raw`(?:add|include|register|enrol|cover)\s+${A_BABY}(?:\s+(?:to|on|under|in)\s+(?:your|this|the)\s+(?:policy|plan|cover))?`;
/** The whole sentence: who must act, on what, and by when after the birth. */
const BY_BIRTH = new RegExp(String.raw`^(?:(?:to|if\s+you\s+(?:wish|want|would\s+like)\s+to)\s+${ADD},?\s+)?(?:please|kindly|you\s+(?:must|need\s+to|will\s+need\s+to|should|have\s+to|can|may))\s+(?:${TELL}(?:\s+(?:to\s+${ADD}|about\s+${A_BABY}))?|${ADD}|(?:apply|ask\s+us)\s+to\s+${ADD})\s+${WITHIN}(?:\s+(?:to\s+${ADD}|so\s+that\s+we\s+can\s+${ADD}))?\.?$`, "i");
/** "Your baby must be added within 30 days of birth.", "Newborns can be added within ..." */
const ADDED_BY = new RegExp(String.raw`^(?:${A_BABY}|newborns?|new-?born\s+(?:babies|children)|(?:new\s+)?babies)\s+(?:must|should|can|may|(?:has|have|needs?)\s+to)\s+be\s+(?:added|included|registered|enrolled)(?:\s+(?:to|on|under|in)\s+(?:your|this|the)\s+(?:policy|plan|cover))?\s+${WITHIN}\.?$`, "i");
/** "To cover your baby, send us the birth certificate within 30 days of the birth." */
const SEND_CERTIFICATE = new RegExp(String.raw`^(?:to|if\s+you\s+(?:wish|want|would\s+like)\s+to)\s+${ADD},?\s+(?:please\s+)?(?:send|give|provide)\s+us\s+(?:with\s+)?(?:a\s+copy\s+of\s+)?(?:the|their|your\s+baby['’]s)\s+birth\s+certificate\s+${WITHIN}\.?$`, "i");
/** The sentence before, when the one with the days does not name the baby. */
const MAY_ADD = new RegExp(String.raw`^(?:you\s+(?:can|may)\s+${ADD}|${A_BABY}\s+(?:can|may)\s+be\s+(?:added|included|covered))\b[^;?]*\.?$`, "i");
const DUE = new RegExp(String.raw`^(?:as\s+)?your\s+baby\s+is\s+due\s+(?:on|around|about)\s+(?:the\s+)?${PRINTED_DATE}`, "i");
const NOT_BY_THEN = new RegExp(DUE.source + String.raw`,?\s+(?:(?:so|and|which\s+means)\s+)?(?:that\s+)?your\s+(?:maternity|pregnancy|delivery|childbirth)(?:\s+(?:benefits?|cover(?:age)?))?\s+(?:will\s+not|won['’]t)\s+(?:have\s+(?:started|begun)|start|be\s+(?:payable|available)|apply)(?:\s+(?:by|until|before)\s+(?:then|that\s+(?:date|day)))?\.?$`, "i");
/** "Your maternity cover will not have started when your baby is due on 20/02/2027." */
const NOT_WHEN_DUE = new RegExp(String.raw`^your\s+(?:maternity|pregnancy|delivery|childbirth)(?:\s+(?:benefits?|cover(?:age)?))?\s+(?:will\s+not|won['’]t)\s+(?:have\s+(?:started|begun)|start)\s+(?:when|before|by\s+the\s+time)\s+your\s+baby\s+is\s+due\s+(?:on|around|about)\s+(?:the\s+)?${PRINTED_DATE}\.?$`, "i");
/** "Your maternity benefits start on 1 September 2027, after your baby is due.": quoted until they start. */
const STARTS_AFTER = new RegExp(String.raw`^your\s+(?:maternity|pregnancy|delivery|childbirth)(?:\s+(?:benefits?|cover(?:age)?))?\s+(?:will\s+)?(?:only\s+)?(?:starts?|begins?)\s+on\s+(?:the\s+)?${PRINTED_DATE},?\s+(?:which\s+is\s+)?after\s+your\s+baby\s+is\s+due\.?$`, "i");
/** The next sentence takes it back or bounds it: never quoted without it. */
const BOUNDS_IT = /^(?:this|it|that|such|however|but|unless|except|otherwise)\b(?=.*\b(?:not|only|unless|except|if)\b)/i;

/** "Newborns can be added within 30 days of birth." stands in letters to every household: it is said only where the letter is
 * to one expecting a baby (Critic). */
const ANY_NEWBORN = /^(?:newborns?|new-?born\s+(?:babies|children)|(?:new\s+)?babies)\b/i, EXPECTING = /\byour\s+(?:new\s+)?(?:baby|newborn|pregnancy)\b|\byour\s+baby\s+is\s+due\b|\b(?:you\s+are|you['’]re)\s+(?:pregnant|expecting)\b/i;

export type ExpectingLetter = { add: { sentence: string; byText: string; days: number } | null; notStarted: { sentence: string; byText: string; day: number } | null; due: number | null };

/** Pure. */
export function expectingLetterOf(pages: readonly { text: string }[]): ExpectingLetter {
  const said = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const adds = said.flatMap((s, i) => {
    const m = BY_BIRTH.exec(s) ?? ADDED_BY.exec(s) ?? SEND_CERTIFICATE.exec(s);
    if (!m || BOUNDS_IT.test(said[i + 1] ?? "") || (ANY_NEWBORN.test(s) && !said.some((o) => EXPECTING.test(o)))) return [];
    const before = BABY.test(s) ? "" : MAY_ADD.test(said[i - 1] ?? "") && BABY.test(said[i - 1]) ? `${said[i - 1]} ` : null;
    const sentence = before == null ? "" : before + s, n = Number(m[1]);
    return sentence && sentence.length <= 260 && n > 0 ? [{ sentence, byText: `${m[1]} ${m[2]}`, days: n * (/^w/i.test(m[2]) ? 7 : /^m/i.test(m[2]) ? 30 : 1) }] : [];
  });
  const dues = [...new Set(said.flatMap((s) => { const d = DUE.exec(s) ?? NOT_WHEN_DUE.exec(s), day = d ? dayOf(d[1]) : null; return day == null ? [] : [day]; }))];
  const wait = said.flatMap((s, i) => { const m = NOT_BY_THEN.exec(s) ?? NOT_WHEN_DUE.exec(s) ?? STARTS_AFTER.exec(s), day = m ? dayOf(m[1]) : null; return m && day != null && s.length <= 220 && !BOUNDS_IT.test(said[i + 1] ?? "") ? [{ sentence: s, byText: m[1], day }] : []; });
  return { add: new Set(adds.map((a) => a.days)).size === 1 ? adds[0] : null, notStarted: dues.length <= 1 && new Set(wait.map((w) => w.sentence.toLowerCase())).size === 1 ? wait[0] : null, due: dues.length === 1 ? dues[0] : null };
}

/** A later letter says the baby is on the policy. Pure. */
const ON_IT = /\b(?:(?:has|have)\s+(?:now\s+)?(?:been\s+)?(?:added|included|enrolled|registered)|(?:was|were)\s+(?:added|included|enrolled|registered)|(?:is|are)\s+now\s+(?:covered|insured|included)|(?:is|are)\s+(?:covered|insured)\s+(?:from|since))\b/i;
export const saysBabyAdded = (pages: readonly { text: string }[]) => pages.some((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/).some((s) => BABY.test(s) && ON_IT.test(s) && !/\b(?:if|once|when|until|unless|not)\b/i.test(s)));

/** The pregnancy ended, in any later letter of the person's: nothing about a baby to come is said again (Critic). */
const LOSS = /\bmiscarr\w*|\bstill[\s-]?(?:birth|born)\b|\byour\s+loss\b|\bcondolences?\b|\bloss\s+of\s+(?:your|the|a)\s+(?:\w+\s+)?(?:baby|child|pregnancy|son|daughter)\b|\bpregnancy\s+(?:loss|(?:has\s+)?ended)\b|\btermination\s+of\s+(?:the\s+|your\s+)?pregnancy\b/i;
/** A later letter on the policy that ends it, or says the baby can't be added (Critic). */
const ENDED = /\b(?:policy|plan|cover)\s+(?:(?:has|have)\s+(?:now\s+)?(?:been\s+)?|was\s+|is\s+(?:now\s+)?)?(?:ended|cancelled|canceled|terminated|lapsed|surrendered)\b/i;
const REFUSED = /\b(?:cannot|can\s+not|can['’]t|unable\s+to|no\s+longer)\b[^.]*\b(?:add|include|cover)(?:ed|d)?\b/i;
/** The baby had been born when the letter was written: its days run from about then (Critic). */
const BORN = /\bcongratulations\s+on\s+(?:the\s+(?:safe\s+)?(?:birth|arrival)|your\s+(?:new\s+)?(?:baby|newborn|son|daughter|arrival))\b|\b(?:was|were)\s+born\b|\bhas\s+(?:been\s+born|arrived)\b/i;
const textOf = (pages: readonly { text: string }[]) => pages.map((p) => p.text).join("\n").replace(/\s+/g, " ");

const PATTERN = String.raw`\m(birth|baby|newborn|new[ -]?born|miscarr[a-z]*|still[ -]?(birth|born)|pregnancy|condolences?|your loss)\M|\m(policy|plan|cover)[[:space:]]+(has|have|was|is|now|been|[[:space:]])*(ended|cancelled|canceled|terminated|lapsed|surrendered)\M`;
const isoDay = (iso: string | null) => (iso ? Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000) : null);
export type ExpectingLetterDoc = { documentId: string; title: string | null; sentence: string; byText: string; to?: string };

/** The person's own letters. The deadline is said while it can still run: until that many days after the baby's date of
 * birth once the household has added the baby, else for a pregnancy's length after the letter or a while after the due day. */
export async function expectingLettersFor(accountId: string, familyMemberId: string, today: number): Promise<ExpectingLetterDoc[]> {
  const letters = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "other"], PATTERN);
  const read = letters.map((d) => ({ d, said: expectingLetterOf(d.pages) })).filter((x) => x.said.add || x.said.notStarted);
  if (!read.length) return [];
  const family = (await query<{ id: string; display_name: string; dob: string | null; numbers: string[] | null }>(
    `SELECT f.id::text AS id,f.display_name,f.date_of_birth::text AS dob,
            ARRAY(SELECT p.policy_number FROM policies p JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id
              WHERE p.account_id=f.account_id AND pm.family_member_id=f.id AND pm.source<>'scheme_reference_match' AND ${activePredicate("p")} AND p.policy_number IS NOT NULL AND p.document_role IN ('personal_schedule','certificate','endorsement')) AS numbers
       FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const out = new Map<string, ExpectingLetterDoc>();
  for (const { d, said } of read) {
    const number = normalizedIdentifier(d.policy_number), title = lapseWarningTitle(d), to = letterGreets(d.pages, familyMemberId, family);
    const later = letters.filter((o) => o.id !== d.id && number && normalizedIdentifier(o.policy_number) === number && maybeSameInsurer(o.insurer, d.insurer) && (o.day == null || d.day == null || o.day > d.day));
    // A later letter ends the policy, refuses the baby or says the pregnancy ended: this one is out of date.
    if (letters.some((o) => o.id !== d.id && (o.day == null || d.day == null || o.day >= d.day) && LOSS.test(textOf(o.pages))) || LOSS.test(textOf(d.pages))) continue;
    if (later.some((o) => ENDED.test(textOf(o.pages)) || o.pages.some((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/).some((s) => BABY.test(s) && REFUSED.test(s))))) continue;
    const newer = later.filter((o) => o.day != null && d.day != null).map((o) => expectingLetterOf(o.pages));
    const put = (x: { sentence: string; byText: string }) => { const key = `${number}|${x.sentence.toLowerCase()}`; if (!out.has(key)) out.set(key, { documentId: d.id, title, sentence: x.sentence, byText: x.byText, ...(to ? { to } : {}) }); };
    const from = d.day ?? (said.due == null ? null : said.due - 280);
    if (from == null) continue;
    // The baby this letter is about: born no more than two months before it.
    const babies = family.filter((f) => { const b = isoDay(f.dob); return b != null && b <= today && b >= from - 60; });
    if (said.add && !newer.some((n) => n.add) && !later.some((o) => saysBabyAdded(o.pages)) && !babies.some((b) => number && b.numbers?.some((n) => normalizedIdentifier(n) === number))) {
      const last = babies.length ? Math.max(...babies.map((b) => isoDay(b.dob)!)) + said.add.days : BORN.test(textOf(d.pages)) ? from + said.add.days : said.due != null ? said.due + 30 + said.add.days : from + 280 + said.add.days;
      if (today <= last) put(said.add);
    }
    if (said.notStarted && said.notStarted.day >= today && !babies.length && !newer.some((n) => n.due != null || n.notStarted) && !later.some((o) => saysBabyAdded(o.pages)) && !later.some((o) => o.pages.some((p) => /\bmaternity\b/i.test(p.text)))) put(said.notStarted);
  }
  return [...out.values()];
}
