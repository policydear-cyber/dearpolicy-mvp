import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { sentencesOf } from "@/lib/policies/age-limit-rules";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { namesAnother, saysNotRenewing } from "@/lib/policies/renewal-pay-by";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";

/**
 * An insurer's letter that says a cover goes on past the end its paper prints: "Your cover continues from 1 January 2027 to
 * 31 December 2027." beside "Cover until 31 Dec 2026 · in 5 days" (TE2 round 204 #1: a group life cover counted down to its
 * last day, and the letter's sentence was on no page). The letter's own sentence is quoted beside the date; the date, the
 * state and every verdict stay as they were. Home and Life stages only.
 */
const COVER = String.raw`(?:your|this|the)\s+(?:[\p{L}-]+\s+){0,4}?(?:policy|plan|cover(?:age)?|insurance)`;
const GOES_ON = String.raw`(?:(?:(?:will|shall)\s+)?continues?|(?:has|have)\s+(?:now\s+)?been\s+(?:renewed|extended)|(?:is|was|will\s+be)\s+(?:now\s+)?(?:renewed|extended))`;
const FROM = String.raw`(?:\s+(?:from|starting|for\s+the\s+period(?:\s+from)?)\s+(?:the\s+)?${PRINTED_DATE})`, TO = String.raw`\s*(?:to|until|till|through|up\s+to|-|–)\s*(?:and\s+including\s+)?(?:the\s+)?${PRINTED_DATE}`;
const SHAPES = [new RegExp(String.raw`^${COVER}\s+${GOES_ON}${FROM}?${TO}[.!]?$`, "iu"),
  new RegExp(String.raw`^(?:we|your\s+employer|the\s+company)\s+(?:have\s+|has\s+)?(?:now\s+)?(?:renewed|extended)\s+${COVER}${FROM}?${TO}[.!]?$`, "iu")];
/** What bounds or takes back the sentence before it. */
const BOUNDS_IT = /^(?:this|it|that|however|but|unless|except\w*|provided|only\s+if|if|subject\s+to|as\s+long\s+as)\b/i, CONDITION = /\b(?:if|unless|subject\s+to|provided|once|until\s+(?:we|you)|only|except\w*|depends?|as\s+long\s+as|not)\b/i;

/** The letter still waits for the money, or for an answer, whatever else it says: the cover goes on only once it comes. */
const STILL_WAITS = /\b(?:please|you\s+(?:must|need\s+to|should|have\s+to)|to\s+(?:renew|keep|continue|confirm|accept))\b[^.!?]{0,80}\b(?:pay(?:ment)?|premium|remit|accept|confirm|sign|return)\b|\b(?:once|when|if|unless|until|provided|subject\s+to|after)\b[^.!?]{0,60}\b(?:pay(?:ment)?|paid|premium|receiv\w+|accept\w*|confirm\w*|approv\w*)\b|\b(?:premium|payment|amount)\s+(?:is\s+)?(?:due|payable|outstanding)\b/i;
const NOT_MINE = /\b(?:example|sample|specimen|proposal|quotation|offer(?:ed)?)\b/i;

/** The one sentence saying the cover runs on past `endsOn`, and its new last day; null when there is none, or two days. Pure. */
export function coverContinuesOf(pages: readonly { text: string }[], endsOn: number): { sentence: string; until: number } | null {
  const every = pages.flatMap((p) => sentencesOf(p.text));
  if (every.some((s) => STILL_WAITS.test(s) || (s.length <= 60 && NOT_MINE.test(s)))) return null;
  const said = pages.flatMap((p) => { const all = sentencesOf(p.text); return all.flatMap((s, i) => {
    const m = s.length <= 220 ? SHAPES.map((re) => re.exec(s)).find(Boolean) : null;
    if (!m) return [];
    const from = m[1] ? dayOf(m[1]) : endsOn + 1, until = dayOf(m[2]), next = all[i + 1] ?? "";
    if (from == null || until == null || Math.abs(from - endsOn - 1) > 1 || until <= endsOn || (BOUNDS_IT.test(next) && CONDITION.test(next))) return [];
    return [{ sentence: s, until }];
  }); });
  return said.length && new Set(said.map((x) => x.until)).size === 1 ? said[0] : null;
}

const WORDS = String.raw`\m(continues?|renewed|extended|cancell?ed|terminated|not[[:space:]]+(be[[:space:]]+)?(offer|renew)|not[[:space:]]+to[[:space:]]+renew|unable|cannot)\M`;
type Paper = { id: string; policy_number: string | null; insurer: string | null; product_name: string | null };

/** The policies with that sentence, from a letter of the same number and insurer that no later letter takes back. */
export async function withCoverContinues(accountId: string, familyMemberId: string, policies: PolicyDate[]): Promise<PolicyDate[]> {
  const asked = policies.filter((p) => p.endsOn && (p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due") && !p.nextTerm && !p.maturesOnEnd && !p.shortTerm && !p.severalPolicies && !p.lapsed && !p.personEnd && !p.startsText);
  if (!asked.length) return policies;
  const letters = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "other"], WORDS);
  if (!letters.length) return policies;
  const papers = (await query<Paper>(`SELECT p.id::text AS id,p.policy_number,p.insurer,p.product_name FROM policies p WHERE p.account_id=$1 AND p.id::text=ANY($2::text[]) AND ${activePredicate("p")}`, [accountId, [...new Set(asked.flatMap((p) => p.documentIds))]])).rows;
  return policies.map((p) => {
    if (!asked.includes(p)) return p;
    const mine = papers.filter((x) => p.documentIds.includes(x.id)), own = { insurer: p.insurer ?? "", plan: [p.name, ...mine.map((x) => x.product_name ?? "")].join(" ") };
    const its = letters.filter((l) => normalizedIdentifier(l.policy_number).length >= 5 && mine.some((x) => normalizedIdentifier(x.policy_number) === normalizedIdentifier(l.policy_number) && maybeSameInsurer(x.insurer, l.insurer)));
    const found = its.flatMap((l) => { const c = coverContinuesOf(l.pages, dayOf(p.endsOn)!); return c && !namesAnother(c.sentence, own) && !saysNotRenewing(l.pages, own) ? [{ ...c, day: l.day, id: l.id }] : []; });
    if (!found.length || new Set(found.map((f) => f.until)).size > 1) return p;
    // A letter printed later, or with no day to tell, that ends it: which one holds is not known.
    if (its.some((l) => saysNotRenewing(l.pages, own) && (l.day == null || found.some((f) => f.day == null || l.day! >= f.day)))) return p;
    // Once the printed end has gone, only the new schedule is left to ask for.
    return { ...p, continues: found[0].sentence, ...(p.state === "renewal_due" ? { renewalPaymentOnFile: true as const } : {}) };
  });
}
