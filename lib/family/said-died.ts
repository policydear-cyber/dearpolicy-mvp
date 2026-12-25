/**
 * Whether an insurer's letter on file says, as a fact, that this person has died ("We are sorry for the loss of Omar
 * Haddad, who died on 12/11/2026."). Home then lists no gaps to consider and Life stages no ages or stages to come: "Gaps
 * to consider: Disability Income" and a timeline to age 66 were shown to a widow (TE2 round 158 #4). It hides only what
 * looks ahead: every cover, amount, premium and policy date stays as it was, since a claim may still rest on them. Only
 * the person's full name counts, and only a sentence with no condition in it; anything less changes nothing.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { singaporeDay } from "@/lib/benefit-table/dates";
import { dayOf } from "@/lib/policies/policy-dates";
import { PRINTED_DATE } from "@/lib/documents/letter-date";

const TITLE = String.raw`(?:(?:mr|mrs|ms|miss|mdm|madam|dr)\.?\s+)?`;
/** "in the event of the death of", "if", "upon the death of", "when": a rule, not news. "Wrongly", "please confirm", "no claim":
 * not said as a fact either. */
const CONDITION = /\b(?:if|in\s+the\s+event|event\s+of|should|upon|whether|unless|until|(?<!\d\s)may(?!\s+\d)|might|would|could|assuming|example|e\.g\.|sample|specimen|illustrat\w*|not|never|no\s+claim|wrong(?:ly)?|incorrect(?:ly)?|(?:in|by|an|our)\s+(?:error|mistake)|mistaken(?:ly)?|apologi[sz]e\w*|(?:please|to)\s+(?:confirm|verify)|alive|beneficiar(?:y|ies)\s+(?:on|upon|after|following)|payable\s+(?:on|upon|after|following))\b|^(?:when(?:ever)?|once|where|after|before|has|did)\b|\?$/i;

/** The full name as printed, its words in order, whatever the case and spacing; never part of a longer name. */
function namePattern(name: string): string | null {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const body = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]")).join(String.raw`\s+`);
  return String.raw`(?<![\p{L}\p{N}])${body}(?![\p{L}\p{N}])`;
}

/** Words that may stand right before or after a full name without being part of a longer one. */
const NOT_A_NAME_WORD = /^(?:mr|mrs|ms|miss|mdm|madam|dr|of|the|late|your|our|that|husband|wife|spouse|father|mother|son|daughter|parent|brother|sister|insured|assured|life|person|policyholder|member|who|has|had|sadly|died|passed|deceased|on|under|and|nric|policy|date|claim|dear|we|in|at)$/i;
/** Stands in for the person's name once it is known to be theirs. */
const HERE = "\u0001";
/** The page with the name marked where it stands on its own: "Adam Omar Haddad" and "Omar Haddad Rahman" are other people. */
function marked(text: string, name: string): string {
  return text.replace(new RegExp(name, "giu"), (m, ...rest) => {
    const at = rest[rest.length - 2] as number;
    const before = /(\p{Lu}[\p{L}'’-]*)\.?\s+$/u.exec(text.slice(Math.max(0, at - 60), at))?.[1], after = /^\s+(\p{Lu}[\p{L}'’-]*)/u.exec(text.slice(at + m.length, at + m.length + 60))?.[1];
    return (!before || NOT_A_NAME_WORD.test(before)) && (!after || NOT_A_NAME_WORD.test(after)) ? HERE : m;
  });
}

const RELATION = String.raw`(?:husband|wife|spouse|father|mother|son|daughter|parent|child|brother|sister)`;
const LIFE = String.raw`(?:life\s+(?:assured|insured)|insured(?:\s+person|\s+member)?|assured|policyholder|member)`;
/** "your late husband, Mr <name>". */
const WHO = String.raw`(?:(?:your|the)\s+(?:late\s+)?(?:(?:${RELATION}|${LIFE}),?\s+)?)?${TITLE}${HERE}`;
const DAY = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2}|[a-z]{3,9}\s+\d{1,2},?\s+\d{4})`;
/** Nothing more is said of the name: "the loss of <name> baggage", "<name>'s wife" and "<name>, Jr." go on. */
const END = String.raw`(?:\s*(?:[.;!)]|$)|\s*,(?!\s*(?:jr|sr|junior|senior|i{1,3})\b)|\s+and\b)`;
const GONE = String.raw`(?:(?:has|had|have|sadly|recently)\s+)*(?:died|passed\s+away)(?=\s*(?:[.;,!]|$)|\s+(?:on|in|at|peacefully|suddenly|and|from|following)\b)`;
/** The only ways a letter is read as saying so. Anything else says nothing: a living person said to have died is the worse error. */
const SAID = [
  // "We are sorry for the loss of <name>", "Our condolences on the death of your husband, <name>, on 12/11/2026."
  String.raw`\b(?:sorry|saddened|sad|condolences?|sympath(?:y|ies))\b.*\b(?:death|loss|passing)\s+of\s+${WHO}(?:\s*,?\s+who\s+${GONE}|(?:\s+on\s+${DAY})?${END})`,
  // "<name> died on ...", "The life assured, <name>, has passed away", "We were sorry to hear that <name> has died".
  String.raw`(?:^|\b(?:hear|learn|understand|note|informed|told|regret)\s+that\s+)(?:(?:the|your)\s+(?:late\s+)?(?:${RELATION}|${LIFE}),?\s+)?${TITLE}${HERE}(?:\s*\([^()]{1,40}\))?(?:\s*,\s*(?:the\s+)?${LIFE}\s*,)?,?\s+(?:who\s+)?${GONE}`,
  // "We have accepted your claim for the death of <name>": a claim made, not a rule about claims.
  String.raw`\bwe\s+(?:have\s+(?:now\s+)?|are\s+)?(?:received|accepted|approved|assessed|assessing|reviewed|reviewing|processed|processing|settled|paid|declined)\s+(?:your|the|this|a)\s+(?:death\s+)?claim\s+(?:for|following|arising\s+from|on|after)\s+the\s+death\s+of\s+${WHO}(?:\s+on\s+${DAY})?${END}`,
  // "Following the death of <name> on 12/11/2026": a death with its day has happened.
  String.raw`\bdeath\s+of\s+${WHO}\s+on\s+${DAY}`,
  String.raw`\bdate\s+of\s+death\s+of\s+${WHO}\s*:?\s*${DAY}`,
  // "the late Mr <name> was insured".
  String.raw`\b(?:the|your)\s+late\s+(?:${RELATION},?\s+)?${TITLE}${HERE}(?:${END}|\s+(?:was|held|had|who)\b)`,
  // "Name of deceased: <name>", "<name> (deceased)", "The deceased, <name>, ...".
  String.raw`^(?:name\s+of\s+)?(?:the\s+)?deceased(?:\s+${LIFE})?\s*[:,]?\s*${TITLE}${HERE}${END}`,
  String.raw`${HERE}\s*\((?:the\s+)?deceased\)`,
].map((x) => new RegExp(x, "iu"));

/** Its sentences. A line is its own unless the next goes on in lower case or with a figure, or breaks just before the name. */
const sentencesOf = (text: string) => text.replace(/[ \t]+/g, " ")
  .replace(new RegExp(String.raw`(\b(?:of|that|late|${RELATION}|mr|mrs|ms|miss|mdm|madam|dr)[.,]?) ?\n ?(?=(?:(?:mr|mrs|ms|miss|mdm|madam|dr)\.? )?${HERE})`, "giu"), "$1 ")
  .replace(/ ?\n ?(?=[\p{Ll}\d])/gu, " ").split(/\n|(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms|Mdm|No)\.)\s+/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** A sentence that prints a day still to come is a term, not news ("Beneficiary on the death of <name> on 31/12/2050"; TE2). */
const printsLaterDay = (s: string, today: number) => [...s.matchAll(new RegExp(PRINTED_DATE, "g"))].some((m) => (dayOf(m[1]) ?? today) > today);

/** Pure. `today`: a Singapore day number. */
export function saysDied(pages: { text: string }[], fullName: string | null | undefined, today: number): boolean {
  const name = namePattern(fullName ?? "");
  if (!name) return false;
  return pages.some((p) => sentencesOf(marked(p.text, name)).some((s) => s.length <= 400 && s.includes(HERE) && !CONDITION.test(s) && !printsLaterDay(s, today) && SAID.some((re) => re.test(s))));
}

/** The person's own letters, claim decisions and notices (linked to them, current, read): only the first three pages. */
export async function personSaidDied(accountId: string, familyMemberId: string, fullName: string | null | undefined): Promise<boolean> {
  if (!namePattern(fullName ?? "")) return false;
  const today = singaporeDay(new Date());
  // Two people here of one full name (a grandfather and a grandson): the letter does not say which.
  const same = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")} AND f.id<>$2 AND regexp_replace(lower(btrim(f.display_name)),'[[:space:]]+',' ','g')=regexp_replace(lower(btrim($3::text)),'[[:space:]]+',' ','g')`,
    [accountId, familyMemberId, fullName]);
  if ((same.rows[0]?.n ?? 0) > 0) return false;
  const pages = await query<{ id: string; text: string }>(
    `SELECT p.id::text AS id,pg.text FROM policies p JOIN policy_pages pg ON pg.policy_id=p.id AND pg.account_id=p.account_id AND pg.page_number<=3
      WHERE p.account_id=$1 AND p.document_role IN ('insurer_letter','claim_decision','other') AND p.processing_status='ready' AND p.superseded_at IS NULL AND ${activePredicate("p")}
        AND EXISTS(SELECT 1 FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id AND pm.family_member_id=$2 AND pm.source<>'scheme_reference_match')
        AND pg.text ~* 'died|deceased|passed[[:space:]]+away|death[[:space:]]+of|passing[[:space:]]+of|loss[[:space:]]+of|[[:<:]]late[[:>:]]'
      ORDER BY p.created_at DESC,pg.page_number LIMIT 60`, [accountId, familyMemberId]);
  return pages.rows.some((r) => saysDied([{ text: r.text ?? "" }], fullName, today));
}
