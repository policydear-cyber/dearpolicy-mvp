/** A paper about an application whose cover has not started: the insurer's "Acknowledgement of Application", or any page
 * that prints that the cover "has not started" or "is not yet in force" (TE2 round 91 #2/#3: a baby's acknowledgement,
 * printing "cover has NOT started", was counted as a personal policy, "Linked to your cover", and her Home invited "What
 * does her cover pay for?"). It is the household's paper, never cover: not counted as a policy, and Home says cover starts
 * once the insurer issues a schedule or certificate.
 *
 * Never when a page prints that the cover is in force now or has started ("Your policy is now in force"): a welcome letter
 * that thanks you for your application is about cover that exists. Nothing here names an insurer, product or market.
 *
 * One pattern for SQL (PostgreSQL ARE, case-insensitive; \m and \M are word edges) and for pure code (`applicationPrinted`),
 * so a page reads the same in both. */
export const APPLICATION_SQL = String.raw`\m(?:acknowledge?ment|receipt|confirmation)\s+of\s+(?:your\s+)?(?:insurance\s+)?(?:application|proposal)\M(?!\s+(?:fee|for\s+(?:a\s+|an\s+|the\s+)?(?:change|endorsement|alteration|withdrawal|surrender|claim|loan|nominee)))|(?<!claim\s)(?<!claims\s)\mapplication\s+(?:acknowledge?ment|received)\M|(?<!if\s)(?<!if\syour\s)(?<!if\sthe\s)(?<!when\s)(?<!when\syour\s)(?<!unless\s)(?<!unless\syour\s)\mcover(?:age)?\s+has\s+not\s+(?:yet\s+)?(?:started|commenced|begun|taken\s+effect)\M(?!\s+(?:renewal|processing))|(?<!if\s)(?<!if\syour\s)(?<!if\sthe\s)(?<!when\s)(?<!when\syour\s)\m(?:policy|cover(?:age)?|plan)\s+(?:is|are)\s+not\s+yet\s+in\s+force\M(?!\s+until)`;
/** Cover that exists now: "is (now) in force", "has (now) started/commenced/begun/taken effect", "is now effective". */
// Also a page that prints when its cover starts ("it begins on 1 January 2027", "Commencement date: 01/01/2027"): a policy,
// shown with its start (Critic on PR 1234: a schedule with no role was hidden as an application).
export const IN_FORCE_NOW_SQL = String.raw`\m(?:is|are)\s+(?:now\s+)?in\s+force\M|\mhas\s+(?:now\s+)?(?:started|commenced|begun|taken\s+effect)\M|\m(?:is|are)\s+now\s+effective\M|\m(?:begins?|starts?|commences?|effective|takes\s+effect)\s+(?:on|from)\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s)|\m(?:start|commencement|effective|inception)\s+date\s*:?\s*\d`;

const js = (pattern: string) => new RegExp(pattern.replace(/\\m/g, "\\b").replace(/\\M/g, "\\b"), "i");
const APPLICATION = js(APPLICATION_SQL), IN_FORCE_NOW = js(IN_FORCE_NOW_SQL);

/** Whether a document's pages make it an application paper whose cover has not started. Pure. */
export function applicationPrinted(pages: { text: string }[]): boolean {
  const texts = pages.map((p) => p.text.replace(/\s+/g, " "));
  return texts.some((t) => APPLICATION.test(t)) && !texts.some((t) => IN_FORCE_NOW.test(t));
}

/** Only a paper read with no kind of its own, or as a letter, can be one: a schedule or certificate whose cover starts on
 * a later date ("Your cover has not yet started; it begins on 1 January") is a policy, shown with its start date. */
export const APPLICATION_ROLES: readonly (string | null)[] = [null, "other", "insurer_letter"];
/** The same test in SQL, for a policies row aliased `p` (its role and stored pages). */
export const APPLICATION_PAPER_SQL = (p = "p") => `((${p}.document_role IS NULL OR ${p}.document_role IN ('other','insurer_letter')) AND EXISTS(SELECT 1 FROM policy_pages ap WHERE ap.policy_id=${p}.id AND ap.account_id=${p}.account_id AND regexp_replace(ap.text,'[[:space:]]+',' ','g') ~* '${APPLICATION_SQL}')
  AND NOT EXISTS(SELECT 1 FROM policy_pages ap WHERE ap.policy_id=${p}.id AND ap.account_id=${p}.account_id AND regexp_replace(ap.text,'[[:space:]]+',' ','g') ~* '${IN_FORCE_NOW_SQL}'))`;
