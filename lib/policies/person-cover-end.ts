import { activePredicate } from "@/lib/lifecycle/scopes";
import { query } from "@/lib/db/client";
import { printedDay } from "@/lib/benefit-table/dates";
import { REFERENCE_ROLES } from "@/lib/documents/intelligence";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maturityDay, maturityDayCame } from "@/lib/policies/printed-ended";

/**
 * An insurer's letter that ends one insured person's cover while the policy goes on for the others: "Cover for Kiran under
 * this policy was cancelled on 30/11/2026. Cover for your other dependants continues." (TE2 round 156: the child still
 * showed as covered). It ends nothing for anyone else and never the policy (printed-ended.ts reads that).
 *
 * Closed shapes, whole sentences only: the person is named in full, or is "your son" on a letter linked to that one child;
 * a date is printed; nothing else but the policy's reference and a reason may follow. A part of the cover ("dental cover"),
 * a condition, two different dates, or a sentence saying the person's cover goes on or came back gives nothing.
 */
export type PersonCoverEnd = { memberId: string; /** The printed day, ISO. */ on: string; /** That day has come: the cover is no longer current. */ passed: boolean;
  /** The last day the letter prints for converting to a personal plan, ISO. */ convertBy: string | null; /** The insurer's own sentence. */ sentence: string; /** The letter. */ documentId: string };
export type CoverEndPerson = { id: string; names: string[]; relationship: string | null; /** The letter is linked to this person and no one else. */ only?: boolean };

const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const NUMBERED = String.raw`(?:\s+(?:number\s+|no\.?\s*)?(?=[\w/-]*\d)[\w/-]+)?`;
const POLICY = String.raw`(?:this|the|your)\s+(?:group\s+)?(?:policy|plan|scheme)${NUMBERED}`;
const UNDER = String.raw`(?:\s+(?:under|on|by)\s+${POLICY})?`;
const COVER = String.raw`(?:insurance\s+)?cover(?:age)?`;
const PAST = String.raw`(?:(?:has\s+)?ended|has\s+(?:now\s+)?ceased|ceased|stopped|(?:was|has\s+(?:now\s+)?been)\s+(?:cancell?ed|terminated|ended|stopped))`;
const COMING = String.raw`(?:ends|ceases|stops|(?:will|is\s+(?:due\s+)?to)\s+(?:end|cease|stop|be\s+(?:cancell?ed|terminated|ended|stopped)))`;
const ON = String.raw`\s+(on|after|from|with\s+effect\s+from|effective(?:\s+from)?|w\.?e\.?f\.?)\s+(${DATE})`;
/** A reason may follow, never a condition, a part of the cover or an exception. */
const REASON = String.raw`(?:\s*,?\s+(?:as|because|due\s+to|since|following|at\s+your\s+request)\b(?:(?!\b(?:if|unless|until|except|only|provided|may|might)\b)[^;?!]){0,120})?`;
const LEAD = String.raw`^(?:(?:we\s+(?:write|are\s+writing|wish|would\s+like)\s+to\s+(?:confirm|inform\s+you|let\s+you\s+know|advise\s+you)|we\s+confirm|please\s+note)(?:\s+that)?\s+)?`;
const END = String.raw`\s*[.!]?\s*$`;

const escaped = (s: string) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, String.raw`\s+`);
const TITLE = String.raw`(?:(?:mr|mrs|ms|miss|mdm|madam|master|dr)\.?\s+)?`;
/** The words for this relation in a letter to the policyholder. */
const RELATION: [RegExp, string][] = [[/^(?:child|son|daughter)$/i, "(?:son|daughter|child|dependant|dependent)"], [/^(?:spouse|husband|wife|partner)$/i, "(?:spouse|husband|wife|partner|dependant|dependent)"]];

function shapes(person: CoverEndPerson): { subject: string; past: RegExp[]; coming: RegExp[] } | null {
  const names = person.names.map((n) => n.trim()).filter((n) => n.split(/\s+/).length > 1).map((n) => TITLE + escaped(n));
  const relation = person.relationship ? RELATION.find(([re]) => re.test(person.relationship!))?.[1] : undefined;
  const alone = person.only && relation ? [String.raw`your\s+${relation}`] : [];
  // "your son Kiran Rao", "your son, Kiran Rao,"
  const named = names.map((n) => String.raw`(?:your\s+${relation ?? "(?:dependant|dependent)"},?\s+)?${n}(?:,(?=\s))?`);
  if (!named.length && !alone.length) return null;
  const who = `(?:${[...named, ...alone].join("|")})`;
  const both = (verb: string) => [String.raw`(?:your\s+)?${COVER}\s+(?:for|of)\s+${who}${UNDER}\s+${verb}${ON}${UNDER}`, String.raw`${who}['’]s?\s+${COVER}${UNDER}\s+${verb}${ON}${UNDER}`];
  const full = (body: string) => new RegExp(LEAD + body + REASON + END, "i");
  return { subject: who,
    past: [...both(PAST), String.raw`${who}\s+(?:was|has\s+been)\s+removed\s+from\s+${POLICY}${ON}`, String.raw`we\s+(?:have\s+)?removed\s+${who}\s+from\s+${POLICY}${ON}`].map(full),
    coming: [...both(COMING), String.raw`${who}\s+(?:is|was|will)\s+(?:no\s+longer(?:\s+be)?|not\s+be)\s+(?:covered|insured)${UNDER}${ON}${UNDER}`, String.raw`${who}\s+(?:will|is\s+to)\s+be\s+removed\s+from\s+${POLICY}${ON}`,
      String.raw`${who}['’]s?\s+last\s+day\s+of\s+${COVER}${UNDER}\s+(on|is|was|will\s+be)\s+(${DATE})`].map(full) };
}
/** Any word that the end was taken back, or is not settled yet. */
const TAKEN_BACK = /\b(?:in\s+error|by\s+mistake|disregard|ignore\s+(?:this|our|the)|withdrawn|reinstat\w*|restored|re-?instated|added\s+back|re-?added|put\s+back|re-?joined)\b/i;
const GOES_ON = /\b(?:continues?|remains?|stays?|still|resum\w+|will\s+be\s+(?:covered|insured))\b/i;
/** Before the day comes, an offer that keeps the person on ("send proof of full-time study", "to extend his cover"). */
const MAY_STAY = /\b(?:unless|extend\w*|extension|full[\s-]?time|proof\s+of|to\s+(?:keep|continue|renew|maintain))\b/i;
const PART_LETTER = /\b(?:riders?|supplementary|add-?on|optional\s+benefits?)\b/i;
const CONVERT_WITHIN = /\bconvert\b[^.;]{0,80}?\bwithin\s+(\d{1,3})\s+days\s+(?:of|after|from)\s+(?:that|this)\s+date\b/i;
const CONVERT_BY = new RegExp(String.raw`\bconvert\b[^.;]{0,80}?\b(?:by|before|no\s+later\s+than)\s+(${DATE})`, "i");
const isoOf = (day: number) => new Date(day * 86_400_000).toISOString().slice(0, 10);
const dayFrom = (printed: string) => maturityDay(printed.replace(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/, "$2 $1 $3"));

/** Pure. `today` is a day count (singaporeDay). */
export function printedPersonCoverEnds(pages: { page: number; text: string }[], people: readonly CoverEndPerson[], today: number, documentId = ""): PersonCoverEnd[] {
  const heading = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3);
  if (heading.some((l) => PART_LETTER.test(l))) return [];
  const clean = (x: string) => x.replace(/\s+/g, " ").trim();
  // Line by line, and with up to three lines run together for a sentence wrapped before a name.
  const byLine = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/)).map(clean).filter(Boolean);
  const run = pages.flatMap((p) => { const lines = p.text.split("\n").map(clean).filter(Boolean); return lines.flatMap((_, i) => clean(lines.slice(i, i + 3).join(" ")).split(/(?<=[.!?])\s+/)); });
  const sentences = [...new Set([...byLine, ...run])];
  if (sentences.some((s) => TAKEN_BACK.test(s))) return [];
  const out: PersonCoverEnd[] = [];
  for (const person of people) {
    const shape = shapes(person);
    if (!shape) continue;
    const hits = sentences.flatMap((sentence) => {
      for (const [coming, list] of [[false, shape.past], [true, shape.coming]] as const) for (const re of list) {
        const m = re.exec(sentence);
        if (!m) continue;
        const printed = m[2].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1"), day = dayFrom(printed);
        // "from 30/11/2026" is the first day without cover; "on" or "after" it is the last day with it.
        const first = /^(?:from|with|effective|w)/i.test(m[1]);
        return [{ sentence, coming, day, printed, first }];
      }
      return [];
    });
    if (!hits.length || new Set(hits.map((h) => h.day)).size !== 1 || hits[0].day == null) continue;
    const { day, printed, first } = hits[0], coming = hits.some((h) => h.coming);
    const about = new RegExp(shape.subject, "i"), ends = new Set(hits.map((h) => h.sentence));
    // The person's own cover said to go on, anywhere on the letter.
    if (byLine.some((s) => !ends.has(s) && !/\bconvert\b/i.test(s) && (about.test(s) || /^(?:he|she|they|his|her|their)\b/i.test(s)) && GOES_ON.test(s) && !/\b(?:not|no\s+longer)\b/i.test(s))) continue;
    if (coming && sentences.some((s) => MAY_STAY.test(s) && !/\bother\b/i.test(s))) continue;
    const passed = maturityDayCame(printed.replace(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/, "$2 $1 $3"), first ? today : today - 1);
    const within = sentences.map((s) => CONVERT_WITHIN.exec(s)).find(Boolean), by = sentences.map((s) => CONVERT_BY.exec(s)).find(Boolean);
    const last = within ? day! + Number(within[1]) : by ? dayFrom(by[1]) : null;
    out.push({ memberId: person.id, on: isoOf(day!), passed, convertBy: last == null ? null : isoOf(last), sentence: hits[0].sentence, documentId });
  }
  return out;
}

const LETTER_ROLES = ["other", "insurer_letter", "endorsement"];
/** For SQL: a page worth reading with the rule above (a cheap first pass). */
const PERSON_END_SQL = "(cover|coverage)[^.]{0,120}(ended|ends|ceased?s?|stop|end|terminated|cancell?ed)|no[[:space:]]+longer[^.]{0,20}(covered|insured)|not[[:space:]]+be[[:space:]]+(covered|insured)|removed|last[[:space:]]+day[[:space:]]+of";

/** Each schedule or certificate whose cover a letter of the same policy ends for one person, by document id. The letter must
 * print the policy's number; where two products share that number, the letter's own product decides, else nothing is ended.
 * A schedule or certificate that starts after that day, or after the letter, and names the person puts them back on. One
 * read when no letter may say so. */
export async function personCoverEnds(accountId: string, today: number): Promise<Map<string, PersonCoverEnd[]>> {
  const out = new Map<string, PersonCoverEnd[]>();
  const pages = (await query<{ id: string; page_number: number; text: string }>(
    `SELECT pg.policy_id::text AS id,pg.page_number,pg.text FROM policy_pages pg WHERE pg.account_id=$1 AND pg.policy_id IN (
       SELECT d.id FROM policies d JOIN policy_pages x ON x.policy_id=d.id AND x.account_id=d.account_id
        WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL AND d.document_role=ANY($2::text[]) AND d.policy_number IS NOT NULL AND x.text ~* $3)
      ORDER BY pg.policy_id,pg.page_number`, [accountId, LETTER_ROLES, PERSON_END_SQL])).rows;
  if (!pages.length) return out;
  const docs = (await query<{ id: string; policy_number: string | null; insurer: string | null; product_name: string | null; document_role: string | null; effective_date: string | null; people: string[] | null }>(
    `SELECT d.id::text AS id,d.policy_number,d.insurer,d.product_name,d.document_role,d.effective_date::text AS effective_date,
            ARRAY(SELECT pm.family_member_id::text FROM policy_members pm WHERE pm.policy_id=d.id AND pm.account_id=d.account_id AND pm.source<>'scheme_reference_match' UNION SELECT d.family_member_id::text WHERE d.family_member_id IS NOT NULL) AS people
       FROM policies d WHERE d.account_id=$1 AND ${activePredicate("d")} AND d.processing_status='ready' AND d.superseded_at IS NULL AND d.policy_number IS NOT NULL`, [accountId])).rows;
  const family = (await query<{ id: string; display_name: string; preferred_name: string | null; relationship: string | null }>(
    `SELECT id::text AS id,display_name,preferred_name,relationship FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  const same = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase().replace(/\s+/g, " ") === (b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const either = (a: string | null, b: string | null) => !a?.trim() || !b?.trim() || same(a, b);
  const names = (m: (typeof family)[number]) => [m.display_name, m.preferred_name ?? ""].filter((n) => n.trim() && family.filter((o) => same(o.display_name, n) || same(o.preferred_name, n)).length === 1);
  for (const id of new Set(pages.map((p) => p.id))) {
    const letter = docs.find((d) => d.id === id), number = normalizedIdentifier(letter?.policy_number ?? null);
    if (!letter || !number || number.length < 5) continue;
    const people = family.map((m) => ({ id: m.id, names: names(m), relationship: m.relationship, only: letter.people?.length === 1 && letter.people[0] === m.id }));
    for (const end of printedPersonCoverEnds(pages.filter((p) => p.id === id).map((p) => ({ page: p.page_number, text: p.text ?? "" })), people, today, id)) {
      const papers = docs.filter((d) => d.id !== id && !LETTER_ROLES.includes(d.document_role ?? "") && !REFERENCE_ROLES.has(d.document_role ?? "")
        && d.people?.includes(end.memberId) && normalizedIdentifier(d.policy_number) === number && either(d.insurer, letter.insurer));
      const products = [...new Set(papers.map((d) => (d.product_name ?? "").trim().toLowerCase()))];
      const mine = products.length < 2 ? papers : papers.filter((d) => letter.product_name?.trim() && same(d.product_name, letter.product_name));
      const sent = letter.effective_date ? printedDay(letter.effective_date.slice(0, 10)) : null, ends = printedDay(end.on)!;
      const started = (d: (typeof docs)[number]) => d.effective_date ? printedDay(d.effective_date.slice(0, 10)) : null;
      if (mine.some((d) => { const s = started(d); return s != null && (s > ends || (sent != null && s > sent)); })) continue;
      // Two letters about one person: the later day stands.
      for (const d of mine) {
        const others = (out.get(d.id) ?? []).filter((e) => e.memberId !== end.memberId), before = (out.get(d.id) ?? []).find((e) => e.memberId === end.memberId);
        out.set(d.id, [...others, before && before.on >= end.on ? before : end]);
      }
    }
  }
  return out;
}
/** The documents whose cover has ended for this person alone. */
export async function personEndedDocumentIds(accountId: string, memberId: string, today: number): Promise<Set<string>> {
  return new Set([...await personCoverEnds(accountId, today)].filter(([, ends]) => ends.some((e) => e.memberId === memberId && e.passed)).map(([id]) => id));
}
