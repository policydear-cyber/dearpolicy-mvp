/**
 * Whether an insurer's letter on file says, as a fact, that this person has died ("We are sorry for the loss of Omar
 * Haddad, who died on 12/11/2026."). Home then lists no gaps to consider and Life stages no ages or stages to come: "Gaps
 * to consider: Disability Income" and a timeline to age 66 were shown to a widow (TE2 round 158 #4). It hides only what
 * looks ahead: every cover, amount, premium and policy date stays as it was, since a claim may still rest on them. Only
 * the person's full name counts, and only a sentence with no condition in it; anything less changes nothing.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";

const TITLE = String.raw`(?:(?:mr|mrs|ms|miss|mdm|madam|dr)\.?\s+)?`;
/** "in the event of the death of", "if", "upon the death of": a rule, not news. */
const CONDITION = /\b(?:if|in\s+the\s+event|event\s+of|should|upon|whether|unless|until|(?<!\d\s)may(?!\s+\d)|might|would|could|assuming|example|e\.g\.|sample|specimen|illustrat\w*|not)\b/i;

/** The full name as printed, its words in order, whatever the case and spacing; never part of a longer name. */
function namePattern(name: string): string | null {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const body = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]")).join(String.raw`\s+`);
  return String.raw`(?<![\p{L}\p{N}])${body}(?![\p{L}\p{N}])`;
}

/** Words that may stand right before or after a full name without being part of a longer one. */
const NOT_A_NAME_WORD = /^(?:mr|mrs|ms|miss|mdm|madam|dr|of|the|late|your|our|that|husband|wife|spouse|father|mother|son|daughter|parent|brother|sister|insured|assured|life|person|policyholder|member|who|has|had|sadly|died|passed|on|under|and|nric|policy|dear|we|in|at)$/i;
/** The name stands on its own: "Adam Omar Haddad" and "Omar Haddad Rahman" are other people than Omar Haddad. */
function standsAlone(sentence: string, name: RegExp): boolean {
  return [...sentence.matchAll(name)].some((m) => {
    // "Nadia Haddad, wife of Omar Haddad, died": it was the wife.
    if (/\b(?:wife|husband|spouse|widow|widower|father|mother|parent|son|daughter|child|brother|sister|dependant|employee|beneficiary)\s+of\s+(?:(?:the\s+late|mr|mrs|ms|miss|mdm|madam|dr)\.?\s+)*$/i.test(sentence.slice(0, m.index))) return false;
    const before = /(\p{Lu}[\p{L}'’-]*)\.?\s+$/u.exec(sentence.slice(0, m.index))?.[1], after = /^\s+(\p{Lu}[\p{L}'’-]*)/u.exec(sentence.slice(m.index + m[0].length))?.[1];
    return (!before || NOT_A_NAME_WORD.test(before)) && (!after || NOT_A_NAME_WORD.test(after));
  });
}

/** Pure. */
export function saysDied(pages: { text: string }[], fullName: string | null | undefined): boolean {
  const name = namePattern(fullName ?? "");
  if (!name) return false;
  const N = `${TITLE}${name}`;
  const said = [
    new RegExp(String.raw`${name},?\s+(?:who\s+)?(?:(?:has|had|have|sadly|recently|since)\s+)*(?:died|passed\s+away)\b`, "iu"),
    new RegExp(String.raw`\b(?:sorry|saddened|sad|condolences?|sympath(?:y|ies))\b.*\b(?:death|loss|passing)\s+of\s+(?:(?:your|the)\s+(?:late\s+)?(?:\p{L}+,?\s+)?)?${N}(?!['’]s\b)`, "iu"),
    new RegExp(String.raw`\bclaim\s+(?:for|following|arising\s+from|on|after)\s+the\s+death\s+of\s+(?:(?:your|the)\s+(?:late\s+)?(?:\p{L}+,?\s+)?)?${N}(?!['’]s\b)`, "iu"),
    new RegExp(String.raw`\b(?:the|your)\s+late\s+(?:(?:husband|wife|spouse|father|mother|son|daughter|parent|brother|sister),?\s+)?${N}`, "iu"),
  ];
  const own = new RegExp(name, "giu");
  return pages.flatMap((p) => p.text.replace(/\s+/g, " ").split(/(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|Mdm|No)\.)\s+/))
    .some((s) => s.length <= 400 && !CONDITION.test(s) && said.some((re) => { const m = re.exec(s); return !!m && standsAlone(s, own); }));
}

/** The person's own letters, claim decisions and notices (linked to them, current, read): only the first three pages. */
export async function personSaidDied(accountId: string, familyMemberId: string, fullName: string | null | undefined): Promise<boolean> {
  if (!namePattern(fullName ?? "")) return false;
  const pages = await query<{ id: string; text: string }>(
    `SELECT p.id::text AS id,pg.text FROM policies p JOIN policy_pages pg ON pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number<=3
      WHERE p.account_id=$1 AND p.document_role IN ('insurer_letter','claim_decision','other') AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
        AND pg.text ~* 'died|passed[[:space:]]+away|death[[:space:]]+of|passing[[:space:]]+of|loss[[:space:]]+of|[[:<:]]late[[:>:]]'
      ORDER BY p.created_at DESC,pg.page_number LIMIT 60`, [accountId, familyMemberId]);
  return pages.rows.some((r) => saysDied([{ text: r.text ?? "" }], fullName));
}
