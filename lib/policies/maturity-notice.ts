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
/** A payout line that is a rule or an example, not this notice's figure. */
// A projected, estimated or rate-based value, or one as at another date, is not what the notice says will be paid: never
// quoted under "Matures on" (Critic on PR 1349: "Projected maturity value S$80,000 at 4.75% p.a.").
const NOT_A_FIGURE = /\b(?:if|unless|example|e\.g\.|illustrat\w*|sample|hypothetical|would|could|may|surrender\w*|project\w*|estimat\w*|indicative|current(?:ly)?|assum\w*|based\s+on|lower|higher|rates?|p\.\s?a\.?|per\s+annum|investment\s+returns?|as\s+at|as\s+of)\b|\d\s*%/i;

/** What a notice prints about the policy's coming maturity, or null. One date only: two different maturity dates on one
 * notice leave which one stands unknown, so none is said. Pure. */
export function maturityNoticeOf(pages: { page: number; text: string }[]): MaturityNotice | null {
  const sentences = pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/))
    .map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const found: { on: string; sentence: string }[] = [];
  for (const sentence of sentences) {
    // "Policy no." is a label, never a "no maturity".
    if (sentence.length > 260 || NOT_THIS_PLAN.test(sentence.replace(/\b(?:policy|certificate|contract|plan)\s+no\.?/gi, " "))) continue;
    for (const d of printedDateMatches(sentence)) if (MATURES_ON.test(sentence.slice(0, d.index))) found.push({ on: d.iso, sentence });
  }
  if (!found.length || new Set(found.map((f) => f.on)).size !== 1) return null;
  const lines = pages.flatMap((p) => p.text.split("\n")).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const payout = lines.filter((l) => PAYOUT_LINE.test(l) && MONEY.test(l) && !NOT_A_FIGURE.test(l) && l.length <= 200);
  // A line that says part of the payout is not guaranteed is kept with it, wherever it stands (a qualifier is never dropped).
  const qualifiers = lines.filter((l) => /\bnot\s+guaranteed\b|\bnon-guaranteed\b/i.test(l) && !payout.includes(l) && l.length <= 200 && !NOT_A_FIGURE.test(l.replace(/\bnot\s+guaranteed\b/gi, "")));
  // Every line or none: a cap that keeps some lines could cut the one that says a figure is not guaranteed (Critic on PR 1349).
  const all = [...new Set([...payout, ...qualifiers])];
  return { ...found[0], payout: all.length <= 8 ? all : [] };
}

export type MaturityNoticeDoc = MaturityNotice & { id: string; product_name: string | null; insurer: string | null; policy_number: string | null };

/** A notice's maturity date (ISO) is today or later (`today` in whole days since 1970): a date that has passed is a
 * maturity already paid, and Life stages never lists it as coming (TE2 on PR 1349). */
export function stillComing(on: string, today: number): boolean {
  const day = Date.parse(`${on}T00:00:00Z`) / 86_400_000;
  return Number.isFinite(day) && day >= today;
}

/** The person's own insurer letters and notices (linked to them, current, read) that print a maturity date from `today`
 * on (a Singapore day number). Notices are short: only the first three pages are read. */
export async function maturityNoticesFor(accountId: string, familyMemberId: string, today: number): Promise<MaturityNoticeDoc[]> {
  const docs = await query<Omit<MaturityNoticeDoc, keyof MaturityNotice>>(
    `SELECT p.id::text AS id,p.product_name,p.insurer,p.policy_number FROM policies p
      WHERE p.account_id=$1 AND p.document_role IN ('other','insurer_letter') AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
        AND EXISTS(SELECT 1 FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number<=3 AND pg.text ~* 'matur')
      ORDER BY p.created_at DESC LIMIT 12`, [accountId, familyMemberId]);
  if (!docs.rows.length) return [];
  const pages = await query<{ policy_id: string; page_number: number; text: string }>(
    `SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number`,
    [accountId, docs.rows.map((d) => d.id)]);
  return docs.rows.flatMap((d) => {
    const n = maturityNoticeOf(pages.rows.filter((p) => p.policy_id === d.id).map((p) => ({ page: p.page_number, text: p.text ?? "" })));
    return n && stillComing(n.on, today) ? [{ ...d, ...n }] : [];
  });
}
