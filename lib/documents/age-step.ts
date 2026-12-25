/** A schedule that prints a full sum and says every benefit pays a share of it from an age: "Accidental death: S$100,000 ...
 * From age 70, every benefit is 50% of the amount shown above." stood as S$100,000 for a person of 73 (TE2 round 157 #3).
 * For someone who has reached the age, the printed sum is not what the cover pays: it is shown with those words, never as
 * the cover's amount, in a total or as the base of a share. The share is never worked out here.
 *
 * Whole sentences in closed shapes only, about every benefit of the page and nothing narrower ("the sum insured of the
 * rider", "accident benefits"), with one age and one share. Anything after the shape ("unless …", "if …") and it says
 * nothing. Pure. */
export type AgeStep = { /** The age by which the lower share surely applies. */ age: number; percent: number; /** The sentence, as printed. */ words: string };

const ALL = String.raw`(?:(?:all|every|each)\s+(?:of\s+(?:the|your)\s+)?benefits?(?:\s+(?:amounts?|payable|shown|above|under\s+this\s+(?:policy|plan)))*|(?:the\s+)?benefits(?:\s+payable)?(?:\s+under\s+this\s+(?:policy|plan))?)`;
const OF = String.raw`(?:\s+of\s+(?:the\s+)?(?:amounts?|sums?(?:\s+insured|\s+assured)?|benefits?|limits?|figures?)(?:\s+(?:shown|stated|listed|printed|set\s+out))?(?:\s+(?:above|below|here|in\s+(?:this|the)\s+(?:schedule|table)))?)`;
const SHARE = String.raw`(?:(?:is|are|will\s+be|(?:is|are|will\s+be)\s+(?:reduced|cut)\s+to|(?:reduces?|falls?|drops?)\s+to|(?:is|are)\s+limited\s+to)\s+(\d{1,2})\s?(?:%|per\s?cent)${OF}?|(?:is|are|will\s+be)\s+(?:reduced|cut)\s+by\s+(\d{1,2})\s?(?:%|per\s?cent)|(?:(?:is|are|will\s+be)\s+)?(halved?)(?:s)?)`;
/** "From age 70", "from the 70th birthday"; or the policy anniversary after it, which is surely past a year later. */
const AGE = String.raw`(?:(?:from|after|at|once\s+(?:you|the\s+insured(?:\s+person)?)\s+(?:reach(?:es)?|turns?))\s+(?:the\s+)?(?:age\s+(?:of\s+)?(\d{2})(?:\s+(?:onwards|and\s+above|or\s+over))?|(\d{2})(?:th|st|nd|rd)\s+birthday)|(?:from|on|after)\s+the\s+policy\s+(?:anniversary|renewal)\s+(?:(?:on\s+or\s+)?(?:after|following)\s+)(?:(?:the\s+)?(?:insured(?:\s+person)?['’]s\s+)?(?:age\s+(?:of\s+)?(\d{2})|(\d{2})(?:th|st|nd|rd)\s+birthday)))`;
const FORMS = [{ re: new RegExp(String.raw`^${AGE},?\s+${ALL}\s+${SHARE}$`, "i"), age: 1, share: 5 }, { re: new RegExp(String.raw`^${ALL}\s+${SHARE},?\s+${AGE}$`, "i"), age: 4, share: 1 }];

/** The one step the page prints, or null: with two ("50% from age 70", "25% from age 80") nothing is said. */
export function ageStep(page: string | null | undefined): AgeStep | null {
  const found = new Map<string, AgeStep>();
  let others = 0;
  for (const raw of String(page ?? "").normalize("NFKC").replace(/\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.;])\s+/)) {
    const words = raw.replace(/\s+/g, " ").trim(), s = words.replace(/[.;]+$/, "");
    let hit = false;
    for (const f of FORMS) {
      const m = f.re.exec(s);
      if (!m) continue;
      const on = m[f.age] ?? m[f.age + 1], later = m[f.age + 2] ?? m[f.age + 3];
      const age = on ? Number(on) : Number(later) + 1, percent = m[f.share] ? Number(m[f.share]) : m[f.share + 1] ? 100 - Number(m[f.share + 1]) : 50;
      if (percent > 0 && percent < 100) { found.set(`${age}|${percent}`, { age, percent, words: s + "." }); hit = true; }
      break;
    }
    if (!hit && /\bbenefits?\b/i.test(s) && /\bage\s+(?:of\s+)?\d{2}\b|\bbirthday\b/i.test(s) && /%|\bper\s?cent\b|\bhalv/i.test(s)) others++;
  }
  return found.size === 1 && !others ? [...found.values()][0] : null;
}
export const ageStepNote = (words: string) => `The document says: “${words}” So its printed sum is not shown as this person's amount.`;
