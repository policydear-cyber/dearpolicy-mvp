/** A letter that says one person is now covered under a policy: "Nils Corrin is now covered under your policy from 12
 * December 2026. ... A new schedule will follow." Until that schedule comes, the person's own Home said only that their one
 * document is no schedule, and to upload one (TE2 round 196 #1). The letter's own sentence is quoted, never a cover verdict,
 * and only while no schedule or certificate of theirs is on file. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { dayOf } from "@/lib/policies/policy-dates";
import { nameWords } from "@/lib/family/name-words";
import { letterGreets } from "@/lib/policies/letter-asks";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";

const NAME = String.raw`(\p{Lu}[\p{L}'’.-]*(?:\s+[\p{L}'’.-]+){0,5}?)`;
const ON = String.raw`(?:under|on|in|to|by)\s+(?:your|this|the)\s+(?:[\p{L}-]+\s+){0,4}?(?:policy|plan|cover)(?:\s+(?:number\s+|no\.?\s*)?[A-Z]{0,4}[-/]?\d[\w/-]*)?`;
const FROM = String.raw`(?:,?\s+(?:with\s+effect\s+from|as\s+from|starting(?:\s+(?:from|on))?|effective(?:\s+from)?|from|since)\s+(?:the\s+)?${PRINTED_DATE})`;
/** "As you asked, we have added ..." (TE2 round 215 #2). */
const AS_ASKED = String.raw`(?:(?:as\s+(?:you\s+(?:asked|requested)|requested|agreed)|at\s+your\s+request|following\s+your\s+request),?\s+)?`;
const OPENING = String.raw`${AS_ASKED}(?:we\s+(?:are\s+(?:pleased|happy)\s+to|can|write\s+to)\s+(?:confirm|tell\s+you|let\s+you\s+know|inform\s+you)\s+(?:that\s+)?)?`;
const AS_A = String.raw`as\s+(?:an?|the)\s+(?:(?:named|additional|second|new|extra)\s+)*(?:rider|driver|insured(?:\s+person)?|(?:covered|insured)\s+(?:person|member))`;
/** "Your baby Nils Corrin is covered from ...": the letter need not name the policy. */
const WHO = String.raw`(?:your\s+(?:new\s+)?(?:baby|newborn|child|son|daughter|husband|wife|spouse|partner),?\s+)?${NAME}`;
const SHAPES = [
  new RegExp(String.raw`^${OPENING}${WHO}\s+(?:(?:is|has\s+(?:now\s+)?been|will\s+be)\s+(?:(?:now|also)\s+)*(?:covered|insured|added|included|enrolled)|was\s+(?:(?:now|also)\s+)*(?:added|included|enrolled))\s+${ON}${FROM}\.?$`, "iu"),
  // "Added" or "enrolled" with no policy named may be a school's letter.
  new RegExp(String.raw`^${OPENING}${WHO}\s+(?:is|will\s+be)\s+(?:(?:now|also)\s+)*(?:covered|insured)${FROM}\.?$`, "iu"),
  new RegExp(String.raw`^${AS_ASKED}we\s+have\s+(?:now\s+)?(?:added|included|enrolled)\s+${WHO}\s+${ON}${FROM}\.?$`, "iu"),
  // "... as a named rider from ...": what they were added as says it is a policy (TE2 round 213 #4).
  new RegExp(String.raw`^${AS_ASKED}we\s+have\s+(?:now\s+)?added\s+${WHO}\s+${AS_A}(?:\s+${ON})?${FROM}\.?$`, "iu"),
  new RegExp(String.raw`^${OPENING}${WHO}\s+(?:is|has\s+(?:now\s+)?been|will\s+be|was)\s+(?:now\s+)?added\s+${AS_A}(?:\s+${ON})?${FROM}\.?$`, "iu"),
];
const NOT_SAID = /\b(?:if|unless|once|provided|not|only|except|example|subject\s+to)\b/i;
/** A sentence just before or after that makes this one a question, a request, or something turned down: "You asked us to confirm:",
 * "We cannot agree to this." */
const ASKED = /\b(?:asked|requested|enquired|inquired|wrote|told\s+us|said|request|question|query|enquiry)\b.*(?::$|\bwhether\b)/i;
const TURNED_DOWN = /\b(?:(?:cannot|can't|unable\s+to|(?:do|did|have|has|will)\s+not(?:\s+been)?|not)\s+(?:agree|accept|approved?|accepted|agreed|do\s+(?:this|so))|(?:declin|reject|refus)\w*)\b/i;
/** The next sentence limits this one ("This is subject to a medical check."): never quoted without it. */
const LIMITS_IT = /^(?:this|it|that|such|the|their|his|her|cover|however|but)\b/i;
const lines = (pages: readonly { text: string }[]) => pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+/)).map((s) => s.replace(/\s+/g, " ").trim());
const key = (n: string) => nameWords(n).sort().join(" ");

/** `names`: how the family writes this person's name. The one sentence, or null when there is none, or two that differ. Pure. */
export function addedSentence(pages: readonly { text: string }[], names: readonly string[]): string | null {
  const theirs = new Set(names.map(key).filter(Boolean)), said = lines(pages);
  // The same letter goes on to end it, or turn it down.
  if (addedTakenBack(pages, names)) return null;
  const found = new Set(said.flatMap((s, i) => {
    const m = s.length <= 220 && !NOT_SAID.test(s) ? SHAPES.map((re) => re.exec(s)).find(Boolean) : null;
    const next = said[i + 1] ?? "";
    return m && theirs.has(key(m[1])) && !(LIMITS_IT.test(next) && NOT_SAID.test(next.replace(/\b(?:does|do|will)\s+not\s+(?:change|affect)\b/i, ""))) && !TURNED_DOWN.test(next) && !ASKED.test(said[i - 1] ?? "") ? [s] : [];
  }));
  return found.size === 1 ? [...found][0] : null;
}
/** The cover or the policy itself has ended, with no name beside it: "Her cover ended on ...", "We cancelled this policy on ...". */
const COVER_OVER = /^(?:(?:his|her|their)\s+cover\s+(?:(?:has|have|was|will|is)\s+)?(?:be(?:en)?\s+)?(?:end(?:s|ed)?|stop(?:s|ped)?|ceased?|lapsed?|cancel\w*|terminated|withdrawn)|(?:the\s+|this\s+|your\s+)?(?:policy|plan|cover)(?:\s+(?:number\s+|no\.?\s*)?[A-Z]{0,4}[-/]?\d[\w/-]*)?\s+(?:(?:has|was)\s+)?(?:(?:now|been)\s+)*(?:ended|stopped|ceased|lapsed|cancell?ed|terminated|withdrawn)|we\s+(?:have\s+)?(?:cancell?ed|ended|terminated|withdrawn)\s+(?:the|this|your|his|her|their)\s+(?:policy|plan|cover))\b/i;
/** A letter of the policy that turns this person's cover down, or ends it. Pure. */
export function addedTakenBack(pages: readonly { text: string }[], names: readonly string[]): boolean {
  const theirs = names.map((n) => nameWords(n)).filter((w) => w.length);
  return lines(pages).some((s) => COVER_OVER.test(s) || /\b(?:not|never|cannot|unable|no\s+longer|declin\w*|reject\w*|refus\w*|ended|ends|ceased|cancel\w*|withdrawn|removed|stopped|stops|excluded)\b/i.test(s)
    && /\b(?:cover\w*|insur\w*|polic(?:y|ies)|plan|add(?:ed|ing)?|includ\w*|enrol\w*)\b/i.test(s) && theirs.some((w) => { const x = new Set(nameWords(s)); return w.every((p) => x.has(p)); }));
}

export type AddedLetter = { documentId: string; title: string | null; sentence: string; to?: string; /** Home then asks for the schedule that follows. */ added: true };

/** The policy numbers of the person's own schedules, certificates and the like: a letter about one of those adds nothing. */
async function ownPolicies(accountId: string, familyMemberId: string): Promise<Set<string | null>> {
  const rows = (await query<{ policy_number: string | null }>(`SELECT p.policy_number FROM policies p JOIN policy_members pm ON pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2
    WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND NOT coalesce(p.document_role,'')=ANY($3::text[])`, [accountId, familyMemberId, [...NO_COVER_READING_ROLES]])).rows;
  return new Set(rows.map((r) => normalizedIdentifier(r.policy_number)));
}
/** A letter that added them this long ago says nothing new. */
const STILL_NEWS = 366;

/** The person's own letters that say so. `other`: for a person with a schedule or certificate on file, only a letter about a
 * numbered policy none of theirs is of, not long past ("We have added Rosalind to your home plan": TE2 round 215 #2). */
export async function addedLettersFor(accountId: string, familyMemberId: string, other?: { today: number }): Promise<AddedLetter[]> {
  const family = (await query<{ id: string; display_name: string; preferred_name: string | null }>(`SELECT f.id::text AS id,f.display_name,f.preferred_name FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const person = family.find((f) => f.id === familyMemberId);
  if (!person) return [];
  // "Nils is now covered": a first name alone, when nobody else in the family has it.
  const first = person.display_name.trim().split(/\s+/)[0], shared = !nameWords(first).length || family.some((f) => f.id !== person.id && nameWords(f.display_name).includes(nameWords(first)[0]));
  const names = [person.display_name, person.preferred_name ?? "", shared ? "" : first].filter((n) => n.trim());
  // Every letter that prints one of those names: the one that says so, and any that takes it back.
  const words = [...new Set([person.display_name, person.preferred_name ?? ""].flatMap((n) => n.split(/[^\p{L}\p{N}]+/u)).filter((w) => w.length > 1))];
  const letters = words.length ? await noticesAbout(accountId, familyMemberId, ["insurer_letter", "other"], `\\m(${words.join("|")})\\M`) : [];
  const out = new Map<string, AddedLetter>();
  let own: Set<string | null> | null = null;
  for (const d of letters) {
    const sentence = addedSentence(d.pages, names), number = normalizedIdentifier(d.policy_number);
    if (!sentence) continue;
    if (other) {
      const from = dayOf(new RegExp(PRINTED_DATE, "iu").exec(sentence)?.[0]);
      if (!number || number.length < 5 || from == null || from < other.today - STILL_NEWS || (own ??= await ownPolicies(accountId, familyMemberId)).has(number)) continue;
    }
    if (letters.some((o) => o.id !== d.id && (!number || !o.policy_number || normalizedIdentifier(o.policy_number) === number) && maybeSameInsurer(o.insurer, d.insurer) && (o.day == null || d.day == null || o.day >= d.day) && addedTakenBack(o.pages, names))) continue;
    const to = letterGreets(d.pages, familyMemberId, family), title = lapseWarningTitle(d);
    if (!out.has(`${title}|${sentence.toLowerCase()}`)) out.set(`${title}|${sentence.toLowerCase()}`, { documentId: d.id, title, sentence, ...(to ? { to } : {}), added: true });
  }
  return [...out.values()];
}
