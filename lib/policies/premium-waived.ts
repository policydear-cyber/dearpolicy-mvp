import { normalizedIdentifier } from "@/lib/policies/document-name";
import { noticesAbout } from "@/lib/policies/lapse-warning";
import { sentencesOf } from "@/lib/policies/age-limit-rules";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";

/**
 * An insurer's letter that says no premium is asked while a claim is paid: "Premiums stop from 1 October 2026 while the claim is
 * paid." (TE2 rounds 184 #3 and 206 #3: Premiums said no premium could be confirmed, and asked for a paper). The letter's own
 * sentence is quoted on Premiums; no amount and no verdict changes.
 */
const PREMIUMS = String.raw`(?:(?:your|the|all|any|further|future)\s+){0,2}premiums?(?:\s+(?:for|on|under)\s+(?:this|the|your)\s+(?:policy|plan|cover))?`;
const FROM = String.raw`(?:\s+(?:from|since|with\s+effect\s+from)\s+(?:the\s+)?(?<from>${PRINTED_DATE}))`;
/** "while the claim is paid", "for as long as we pay your benefit", "while you are claiming". */
const WHILE = String.raw`(?:\s+(?:while|whilst|(?:for\s+)?as\s+long\s+as|during\s+the\s+time)\s+(?:(?:the|your|this)\s+(?:[\p{L}-]+\s+){0,2}?(?:claim|benefit|payments?|income)\s+(?:is|are)\s+(?:being\s+)?paid|we\s+(?:pay|are\s+paying)\s+(?:you|(?:the|your|this)\s+(?:[\p{L}-]+\s+){0,2}?(?:claim|benefit|payments?|income))|you\s+are\s+(?:claiming|receiving\s+(?:the|your|this)\s+(?:[\p{L}-]+\s+){0,2}?(?:benefit|payments?|income))))`;
const SHAPES = [String.raw`${PREMIUMS}\s+(?:(?:will\s+)?(?:stop|cease)|(?:has|have)\s+(?:now\s+)?(?:stopped|ceased))${FROM}?${WHILE}`,
  String.raw`${PREMIUMS}\s+(?:is|are|will\s+be|has\s+been|have\s+been)\s+(?:now\s+)?waived${FROM}${WHILE}?`, String.raw`${PREMIUMS}\s+(?:is|are|has\s+been|have\s+been)\s+(?:now\s+)?waived${WHILE}`,
  String.raw`you\s+(?:do|will)\s+not\s+(?:need|have)\s+to\s+pay\s+${PREMIUMS}(?:${FROM}?${WHILE})`,
  String.raw`we\s+(?:will\s+waive|have\s+(?:now\s+)?waived|are\s+waiving|waive)\s+${PREMIUMS}(?:${FROM}${WHILE}?|${WHILE})`]
  .map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** The claim is being paid, in the letter's own words, and not only that it might be. */
const PAID = /\bwe\s+(?:have\s+(?:now\s+)?(?:approved|accepted)|(?:will|are\s+going\s+to|now)\s+pay|are\s+paying|pay)\b|\bclaim\s+(?:has\s+been|is|was)\s+(?:now\s+)?(?:approved|accepted)\b/i, IF = /\b(?:if|once|when|unless|until|not|cannot|could|may|might|example|sample|specimen)\b/i;
const BOUNDS_IT = /^(?:this|it|that|however|but|unless|except\w*|provided|only\s+if|if|subject\s+to)\b/i;
/** A later letter that may take it back: premiums asked for again, or the claim over. */
const TAKES_BACK = /\bpremiums?\b[^.]{0,80}\b(?:again|resum\w*|restart\w*|start|due|payable|overdue|outstanding|arrears)\b|\b(?:resum\w*|restart\w*)\b[^.]{0,60}\bpremiums?\b|\b(?:claim|benefit|payments?)\b[^.]{0,60}\b(?:ended|ends?|stopped|stops?|closed|declined|cease[sd]?|suspended)\b/i;

/** The one sentence of a letter, once its day has come; null when it has none, or two. Pure. */
export function premiumWaivedOf(pages: readonly { text: string }[], today: number): string | null {
  const every = pages.flatMap((p) => sentencesOf(p.text));
  if (!every.some((s) => /\b(?:claim|benefit)\b/i.test(s)) || !every.some((s) => PAID.test(s) && !IF.test(s))) return null;
  const said = every.flatMap((s, i) => {
    const m = s.length <= 200 ? SHAPES.map((re) => re.exec(s)).find(Boolean) : null;
    if (!m) return [];
    const from = m.groups?.from ? dayOf(m.groups.from) : today;
    return [from == null || from > today || BOUNDS_IT.test(every[i + 1] ?? "") ? null : s];
  });
  return said.length && said.every((s) => s === said[0]) ? said[0]?.replace(/[.!]$/, "") ?? null : null;
}
export const letterAsksPremiumsAgain = (pages: readonly { text: string }[]) => pages.flatMap((p) => sentencesOf(p.text)).some((s) => TAKES_BACK.test(s) && !SHAPES.some((re) => re.test(s)));

export type WaivedPremium = { number: string; insurer: string | null; sentence: string };
/** This person's policies whose newest word is such a letter, by policy number. */
export async function waivedPremiumsFor(accountId: string, familyMemberId: string, today: number): Promise<WaivedPremium[]> {
  const letters = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "claim_decision", "renewal_statement"], "premium|claim");
  const number = (l: (typeof letters)[number]) => normalizedIdentifier(l.policy_number) ?? "";
  const waived = letters.flatMap((l) => {
    const sentence = number(l).length >= 5 ? premiumWaivedOf(l.pages, today) : null;
    if (!sentence || l.day == null || letters.some((o) => o !== l && number(o) === number(l) && (o.day == null || o.day >= l.day!) && letterAsksPremiumsAgain(o.pages))) return [];
    return [{ number: number(l), insurer: l.insurer, sentence, day: l.day }];
  });
  if (!waived.length) return [];
  // A receipt printed later: a premium was paid after all.
  const receipts = await noticesAbout(accountId, familyMemberId, ["premium_receipt"], null);
  return waived.filter((w) => !receipts.some((r) => number(r) === w.number && (r.day == null || r.day >= w.day))).map(({ day: _day, ...w }) => w);
}
