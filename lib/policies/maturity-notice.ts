/**
 * An insurer's notice that a policy will mature on a printed date ("Your policy will mature on 15 January 2027"). Reading
 * files such a notice as a letter from the insurer, never as cover, so a coming maturity printed only there showed nowhere:
 * not on Life stages, whose page promises maturity payouts (TE2 round 143 #1). The notice proves the date it prints and
 * its own lines about the maturity payout, quoted as printed with every qualifier ("not guaranteed"); nothing is added up
 * or worked out, and an amount is never taken out of its line.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { printedDateMatches } from "@/lib/documents/evidence";
import { turnedRound, writesMonthFirst } from "@/lib/documents/plain-dates";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";

export type MaturityNotice = { /** ISO day the policy matures, as printed. */ on: string; /** The sentence that says so. */ sentence: string;
  /** The notice's own lines about the maturity payout, as printed (a total with its guaranteed and non-guaranteed parts). */ payout: string[] };

/** The words right before the date that say this policy matures then: "will mature on", "is due to mature on", "matures on",
 * "Maturity date:", "Date of maturity:". Never "matured on" (that one has ended: printed-ended.ts). */
const MATURES_ON = /(?:\bwill\s+mature|\b(?:is|are)\s+(?:due|set|scheduled)\s+to\s+mature|\bmatures|\bmaturity\s+date(?:\s+(?:is|of\s+(?:your|the|this)\s+(?:policy|plan)\s+is))?|\bdate\s+of\s+maturity(?:\s+is)?)\s*[:\-\u2013]?\s*(?:on\s+)?$/i;
/** A sentence that explains maturity as a rule, an example, another person's or a part's, or says there is none. */
const NOT_THIS_PLAN = /\b(?:if|unless|when|whenever|should|example|e\.g\.|illustrat\w*|sample|specimen|hypothetical|may|might|would|could|no|not|nil|none|without|surrender\w*|riders?|supplementary|spouse|wife|husband|son|daughter|child|children|parent|mother|father)\b/i;
const MONEY = /(?:S\$|SGD|US\$|USD|RM|MYR|HK\$|HKD|A\$|AUD|£|€|\$)\s?\d[\d,]*(?:\.\d{1,2})?/i;
/** A line about the maturity payout: its total, its guaranteed part, a bonus paid with it. */
const PAYOUT_LINE = /\bmaturity\s+(?:value|benefit|amount|payout|proceeds|sum)\b|\b(?:amount|sum|total)\s+payable\s+(?:at|on|upon)\s+maturity\b|\b(?:guaranteed|non-guaranteed|terminal|reversionary)\s+(?:maturity\s+)?(?:bonus(?:es)?|value|benefit|amount)\b/i;
/** The payout said to the household, a whole line with nothing else in it: "We will pay you S$42,380.00." (TE2 round 199 #2). */
const WE_PAY = new RegExp(String.raw`^we\s+(?:will|shall)\s+pay\s+you\s+(?:a\s+(?:total|sum)\s+of\s+)?${MONEY.source}(?:\s+(?:at|on|upon)\s+maturity)?\.?$`, "i");
/** "Death benefit" right above "We will pay you S$100,000." makes it that benefit's sum, not the maturity's (Critic 2). */
const otherTitle = (above: string | undefined) => !!above && !/[.!?,;]$/.test(above) && !/\bmatur\w*|^(?:dear|to|what|how|your\s+(?:payout|money|payment))\b/i.test(above);
/** A payout line that is a rule or an example, not this notice's figure. */
// A projected, estimated or rate-based value, or one as at another date, is not what the notice says will be paid: never
// quoted under "Matures on" (Critic on PR 1349: "Projected maturity value S$80,000 at 4.75% p.a.").
const NOT_A_FIGURE = /\b(?:if|unless|example|e\.g\.|illustrat\w*|sample|hypothetical|would|could|may|surrender\w*|project\w*|estimat\w*|indicative|current(?:ly)?|assum\w*|based\s+on|lower|higher|rates?|p\.\s?a\.?|per\s+annum|investment\s+returns?|as\s+at|as\s+of)\b|\d\s*%/i;

/** What a notice prints about the policy's coming maturity, or null. One date only: two different maturity dates on one
 * notice leave which one stands unknown, so none is said. Pure. */
export function maturityNoticeOf(pages: { page: number; text: string }[]): MaturityNotice | null {
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/))
    .map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const found: { on: string; sentence: string }[] = [], monthFirst = writesMonthFirst(pages.map((p) => p.text).join("\n"));
  for (const sentence of sentences) {
    // "Policy no." is a label, never a "no maturity".
    if (sentence.length > 260 || NOT_THIS_PLAN.test(sentence.replace(/\b(?:policy|certificate|contract|plan)\s+no\.?/gi, " "))) continue;
    for (const d of printedDateMatches(monthFirst ? turnedRound(sentence) : sentence)) if (MATURES_ON.test(sentence.slice(0, d.index))) found.push({ on: d.iso, sentence });
  }
  if (!found.length || new Set(found.map((f) => f.on)).size !== 1) return null;
  const lines = pages.flatMap((p) => p.text.split("\n")).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const payout = lines.filter((l, i) => (PAYOUT_LINE.test(l) || (WE_PAY.test(l) && !otherTitle(lines[i - 1]))) && MONEY.test(l) && !NOT_A_FIGURE.test(l) && l.length <= 200);
  // A line that says part of the payout is not guaranteed is kept with it, wherever it stands (a qualifier is never dropped).
  const qualifiers = lines.filter((l) => /\bnot\s+guaranteed\b|\bnon-guaranteed\b/i.test(l) && !payout.includes(l) && l.length <= 200 && !NOT_A_FIGURE.test(l.replace(/\bnot\s+guaranteed\b/gi, "")));
  // "A policy loan of S$2,000.00 will be taken off this.", right after the payout: the sum alone is not what will be paid (TE2).
  const less = lines.filter((l, i) => WE_PAY.test(lines[i - 1] ?? "") && payout.includes(lines[i - 1]) && l.length <= 200 && /\b(?:tak(?:e|en)\s+off|deduct\w*|less|minus|owe[ds]?|owing|loans?|subject\s+to)\b/i.test(l));
  // Every line or none: a cap that keeps some lines could cut the one that says a figure is not guaranteed (Critic on PR 1349).
  const all = [...new Set([...payout, ...less, ...qualifiers])];
  return { ...found[0], payout: all.length <= 8 ? all : [] };
}

export type MaturityNoticeDoc = MaturityNotice & { id: string; product_name: string | null; insurer: string | null; policy_number: string | null;
  /** The day the notice prints as its own, when it prints one. */ day?: number | null };

/** A notice's maturity date (ISO) is today or later (`today` in whole days since 1970): a date that has passed is a
 * maturity already paid, and Life stages never lists it as coming (TE2 on PR 1349). */
export function stillComing(on: string, today: number): boolean {
  const day = Date.parse(`${on}T00:00:00Z`) / 86_400_000;
  return Number.isFinite(day) && day >= today;
}

/** The person's own insurer letters and notices that print a maturity date from `today` on (a Singapore day number): linked
 * to them, or carrying the number of a policy of theirs, as a letter's requests are found (noticesAbout). A notice addressed
 * to the parent who owns the policy showed only on the parent's page, never on the child's, whose policy it is (TE2 round
 * 161 #1). Notices are short: only the first three pages are read. */
export async function maturityNoticesFor(accountId: string, familyMemberId: string, today: number): Promise<MaturityNoticeDoc[]> {
  return (await noticesAbout(accountId, familyMemberId, ["other", "insurer_letter"], "matur")).flatMap((d) => {
    // The same number on another insurer's policy is another policy.
    if (!maybeSameInsurer(d.insurer, d.policy_name_insurer)) return [];
    const n = maturityNoticeOf(d.pages);
    return n && stillComing(n.on, today) ? [{ id: d.id, product_name: d.product_name, insurer: d.insurer, policy_number: d.policy_number, day: d.day, ...n }] : [];
  });
}

type Maturing = { key: string; insurer: string | null; on: string; numbers: readonly (string | null)[] };
/** Where each notice is said: with the policy it is about, when that policy is listed and matures on the same day (its own
 * payout lines were dropped there, so only the schedule's older figure was left), else on its own. A notice for a day some
 * listed policy matures on, with no number on one side to tell them apart, is not said a second time. Pure. */
export function placeMaturityNotices<N extends Pick<MaturityNoticeDoc, "on" | "payout" | "policy_number" | "insurer" | "day">>(notices: readonly N[], policies: readonly Maturing[]): { withPolicy: Map<string, string[]>; alone: N[] } {
  const alone: N[] = [], about = new Map<string, N[]>();
  const key = (x: string | null | undefined) => { const n = normalizedIdentifier(x); return n && n.length >= 5 ? n : null; };
  for (const n of notices) {
    const day = policies.filter((p) => p.on === n.on), number = key(n.policy_number);
    const own = number ? day.filter((p) => maybeSameInsurer(p.insurer, n.insurer) && p.numbers.some((x) => key(x) === number)) : [];
    if (own.length === 1) {
      about.set(own[0].key, [...(about.get(own[0].key) ?? []), n]);
    } else if (!day.length || (number && day.every((p) => p.numbers.some((x) => key(x))))) alone.push(n);
  }
  const withPolicy = new Map<string, string[]>();
  for (const [policy, said] of about) {
    // Two notices with other figures: the one printed last counts, never the one uploaded last. With a day missing, or both of
    // one day, which stands is not known and neither figure is said.
    const latest = Math.max(...said.map((n) => n.day ?? Infinity));
    const last = said.filter((n) => (n.day ?? Infinity) === latest), dated = said.every((n) => n.day != null);
    const same = (list: N[]) => new Set(list.map((n) => n.payout.join("\n"))).size === 1;
    const payout = same(said) || (dated && same(last)) ? last[0].payout : [];
    if (payout.length) withPolicy.set(policy, payout);
  }
  return { withPolicy, alone };
}

/** The policy number each of these documents prints. */
export async function numbersOfDocuments(accountId: string, ids: string[]): Promise<Map<string, string | null>> {
  if (!ids.length) return new Map();
  const r = await query<{ id: string; policy_number: string | null }>(`SELECT p.id::text AS id,p.policy_number FROM policies p WHERE p.account_id=$1 AND p.id::text=ANY($2::text[]) AND ${activePredicate("p")}`, [accountId, ids]);
  return new Map(r.rows.map((x) => [x.id, x.policy_number]));
}
