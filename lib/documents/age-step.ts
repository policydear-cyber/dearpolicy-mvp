/** A schedule that prints a full sum and says every benefit pays a share of it from an age: "Accidental death: S$100,000 ...
 * From age 70, every benefit is 50% of the amount shown above." stood as S$100,000 for a person of 73 (TE2 round 157 #3).
 * For someone who has reached the age, the printed sum is not what the cover pays: it is shown with those words, never as
 * the cover's amount, in a total or as the base of a share. The share is never worked out here.
 *
 * Whole sentences in closed shapes only, about every benefit of the page and nothing narrower ("the sum insured of the
 * rider", "accident benefits"), with one age and one share. Anything after the shape ("unless …", "if …") and it says
 * nothing. So does anything beside it that may narrow or undo it (a rider's or one life's heading above it, "This does not
 * apply to accidental death." below it, another line about a reduction): a correct sum must not be taken away (Critic on
 * #1480). Pure. */
export type AgeStep = { /** The age by which the lower share surely applies. */ age: number; percent: number; /** The sentence, as printed. */ words: string };

const ALL = String.raw`(?:(?:all|every|each)\s+(?:of\s+(?:the|your)\s+)?benefits?(?:\s+(?:amounts?|payable|shown|above|under\s+this\s+(?:policy|plan)))*|(?:the\s+)?benefits(?:\s+payable)?(?:\s+under\s+this\s+(?:policy|plan))?|(?:the|your)\s+sums?\s+(?:insured|assured))`;
const OF = String.raw`(?:\s+of\s+(?:the\s+)?(?:amounts?|sums?(?:\s+insured|\s+assured)?|benefits?|limits?|figures?)(?:\s+(?:shown|stated|listed|printed|set\s+out))?(?:\s+(?:above|below|here|in\s+(?:this|the)\s+(?:schedule|table)))?)`;
const SHARE = String.raw`(?:(?:is|are|will\s+be|(?:is|are|(?:will|shall)\s+be)\s+(?:reduced|cut)\s+to|(?:(?:will|shall)\s+)?(?:reduces?|falls?|drops?)\s+to|(?:is|are)\s+limited\s+to)\s+(\d{1,2})\s?(?:%|per\s?cent)${OF}?|(?:(?:is|are|(?:will|shall)\s+be)\s+(?:reduced|cut)|(?:(?:will|shall)\s+)?(?:reduces?|falls?|drops?))\s+by\s+(\d{1,2})\s?(?:%|per\s?cent)|(?:(?:is|are|(?:will|shall)\s+be)\s+)?(halved?|(?:reduced|cut)\s+(?:by|to)\s+half)(?:s)?)`;
/** "From age 70", "from the 70th birthday"; or the policy anniversary after it, which is surely past a year later. */
const AGE = String.raw`(?:(?:from|after|at|for\s+(?:all\s+|any\s+)?(?:insured\s+persons?|persons?(?:\s+insured)?|lives\s+insured)(?:\s+who\s+(?:is|are))?|(?:up)?on\s+(?:reaching|attaining|turning)|(?:once|when)\s+(?:you|the\s+(?:insured(?:\s+person)?|life\s+(?:insured|assured)))\s+(?:reach(?:es)?|turns?|attains?))\s+(?:the\s+)?(?:(?:aged?\s+(?:of\s+)?)?(\d{2})(?!\d|\s*(?:%|days?|months?|years?|(?:th|st|nd|rd)\b))(?:\s+(?:onwards|(?:and|or)\s+(?:above|over|older)))?|(\d{2})(?:th|st|nd|rd)\s+birthday)|(?:from|on|after)\s+the\s+policy\s+(?:anniversary|renewal)\s+(?:(?:on\s+or\s+)?(?:after|following)\s+)(?:(?:the\s+)?(?:insured(?:\s+person)?['’]s\s+)?(?:age\s+(?:of\s+)?(\d{2})|(\d{2})(?:th|st|nd|rd)\s+birthday)))`;
const FORMS = [{ re: new RegExp(String.raw`^${AGE},?\s+${ALL}\s+${SHARE}$`, "i"), age: 1, share: 5 }, { re: new RegExp(String.raw`^${ALL}\s+${SHARE},?\s+${AGE}$`, "i"), age: 4, share: 1 }];
/** The same said of the reader or as a label: "If you are aged 70 or over, we pay 50% of the benefits shown", "Age 70 and
 * above: 50% of all benefits" (TE2 on #1480). */
const WHOLE = String.raw`(?:(?:all|every|each)\s+(?:of\s+the\s+)?(?:benefits?|sums?\s+(?:insured|assured)|amounts?|limits?)|(?:the|your)\s+(?:benefits|sums\s+(?:insured|assured)|amounts|limits|(?<one>benefit|sum\s+(?:insured|assured)|amount|limit)))(?:\s+(?:shown|stated|listed|printed|payable))?(?:\s+(?:above|below|here|in\s+(?:this|the)\s+(?:schedule|table)))?`;
const OTHER_FORMS = [
  new RegExp(String.raw`^if\s+(?:you|the\s+(?:insured(?:\s+person)?|life\s+(?:insured|assured)))\s+(?:are|is)\s+(?:aged?\s+)?(?<age>\d{2})\s+(?:or|and)\s+(?:over|above|older),?\s+we\s+(?:will\s+)?(?:only\s+)?pay\s+(?<share>\d{1,2})\s?(?:%|per\s?cent)\s+of\s+${WHOLE}$`, "i"),
  new RegExp(String.raw`^(?:from\s+)?age[sd]?\s+(?<age>\d{2})\s+(?:or|and)\s+(?:over|above|older)\s*[:\u2013-]\s*(?<share>\d{1,2})\s?(?:%|per\s?cent)\s+of\s+${WHOLE}$`, "i"),
];

/** A heading that makes what stands under it one part's or one life's. */
const PART_HEAD = /\b(?:riders?|optional|supplementary|add-?ons?|additional\s+benefits?|spouse|child(?:ren)?|dependa?nts?|employees?|plan\s+[a-z\d]\b|option\s+[a-z\d]\b|section\s+[a-z\d]+)\b/i;
const HAS_MONEY = /(?:\p{Sc}|\b[A-Z]{3}\s?)\s?\d/u;
/** Any other line that speaks of a reduction, or of what applies, may change the step. */
const CHANGES_IT = /\breduc\w*|\bhalv\w*|\balready\b|\b(?:not|never|no\s+longer|only)\s+appl\w*|\bappl(?:y|ies)\s+(?:only|to)\b|\bin\s+full\b|\bunreduced\b|\b(?:stays?|remains?)\s+(?:at|the\s+same|unchanged)\b/i;
/** A line on another page that takes the step back, or part of it: it names the step itself ("The age reduction does not apply
 * to accidental death.", "Benefits are not reduced at any age."). An ordinary condition about a reduction ("reduced by any
 * loan not repaid") doesn't, and the full sum stays withheld (Critic on #1494). */
const NAMES_STEP = /\bage(?:[\s-](?:based|related))?\s+(?:reduction|limit\s+on\s+benefits)\b|\breduction\s+(?:from|at|after|for|because\s+of|due\s+to)\s+(?:the\s+)?age\b|\b(?:reduc(?:ed|es?|tion)|halved)\b[^.]{0,40}\b(?:at\s+any\s+age|because\s+of\s+(?:your\s+|their\s+)?age|(?:from|at|after)\s+age\s+\d{2}|whatever\s+(?:your|the\s+(?:insured(?:\s+person)?|life\s+(?:insured|assured))['’]s)\s+age)\b/i;
const TAKES_BACK = (l: string) => NAMES_STEP.test(l) && /\b(?:not|never|no|no\s+longer|only|except\w*|unless|waived?|removed)\b/i.test(l) && !/\bpremiums?\b|\bclaims?\b/i.test(l);
export const takesStepBack = (page: string | null | undefined): boolean => linesOf(page).some(TAKES_BACK);
const linesOf = (page: string | null | undefined) => String(page ?? "").normalize("NFKC").replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.;])\s+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
/** Whether a page with no step of its own says something that may change one printed elsewhere in the document. */
export const mayChangeStep = (page: string | null | undefined): boolean => linesOf(page).some((l) => CHANGES_IT.test(l));

/** Under a rider's, a section's or one life's heading it is that part's; what starts with "This" below it speaks of it. */
const alone = (lines: readonly string[], i: number) => !lines.slice(0, i).some((l) => PART_HEAD.test(l) && !HAS_MONEY.test(l)) && !/^(?:this|these|those|that|it|they|\()/i.test(lines[i + 1] ?? "");
/** The one step the page prints, or null: with two ("50% from age 70", "25% from age 80") nothing is said. */
export function ageStep(page: string | null | undefined): AgeStep | null {
  const found = new Map<string, AgeStep>();
  const lines = linesOf(page);
  let others = 0;
  for (const [i, words] of lines.entries()) {
    const s = words.replace(/[.;]+$/, "");
    let hit = false;
    const other = OTHER_FORMS.map((re) => re.exec(s)?.groups).find(Boolean);
    // "Age 70 and above: 50% of the benefit" under one of several amounts is that benefit's own line (Critic on #1494).
    if (other?.one && lines.filter((l) => HAS_MONEY.test(l)).length > 1) { others++; continue; }
    if (other && Number(other.share) > 0) { if (!alone(lines, i)) return null; found.set(`${Number(other.age)}|${Number(other.share)}`, { age: Number(other.age), percent: Number(other.share), words: s + "." }); continue; }
    for (const f of FORMS) {
      const m = f.re.exec(s);
      if (!m) continue;
      const on = m[f.age] ? (/\bafter\s+(?:the\s+)?age\b/i.test(s) ? String(Number(m[f.age]) + 1) : m[f.age]) : m[f.age + 1], later = m[f.age + 2] ?? m[f.age + 3];
      const age = on ? Number(on) : Number(later) + 1, percent = m[f.share] ? Number(m[f.share]) : m[f.share + 1] ? 100 - Number(m[f.share + 1]) : 50;
      if (percent > 0 && percent < 100) {
        if (!alone(lines, i)) return null;
        found.set(`${age}|${percent}`, { age, percent, words: s + "." }); hit = true;
      }
      break;
    }
    if (!hit && /\bbenefits?\b/i.test(s) && /\bage\s+(?:of\s+)?\d{2}\b|\bbirthday\b/i.test(s) && /%|\bper\s?cent\b|\bhalv/i.test(s) || !hit && CHANGES_IT.test(s)) others++;
  }
  return found.size === 1 && !others ? [...found.values()][0] : null;
}
export const ageStepNote = (words: string) => `The document says: “${words}” So its printed sum is not shown as this person's amount.`;
