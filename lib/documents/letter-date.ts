import { dayOf, dayText } from "@/lib/policies/policy-dates";

/** A printed date: "31 December 2026", "31 Dec 2026", "31/12/2026", "31-12-2026", "2026-12-31". */
export const PRINTED_DATE = String.raw`(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const LABELLED = new RegExp(String.raw`^(?:our\s+)?(?:(?:letter|notice)\s+)?date(?:\s+of\s+(?:this\s+)?(?:letter|notice|issue))?\s*[:.]?\s*${PRINTED_DATE}$`, "i");
const OWN_LABEL = /^(?:our\s+)?(?:(?:letter|notice)\s+)?date(?:\s+of\s+(?:this\s+)?(?:letter|notice|issue))?\s*[:.]?$/i;
const ALONE = new RegExp(String.raw`^${PRINTED_DATE}$`);

/** "September 2, 2026" as "2 September 2026", and a place before a day standing alone ("Singapore, 2 September 2026") left out (TE2 on #1476). */
const dayFirst = (line: string) => line.replace(/^([A-Z][a-z]{2,8})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/, "$2 $1 $3").replace(/^((?:letter |notice )?date\s*[:.]?\s*)([A-Z][a-z]{2,8})\.?\s+(\d{1,2}),?\s+(\d{4})$/i, "$1$3 $2 $4")
  .replace(/^(?!(?:born|due|issued|expires?|expiry|died|from|until|ends?|starts?|valid|effective|paid|admi\w+|discharged?|birth\w*|matur\w+|renew\w*|lapsed?|commenc\w+|signed|hospital|surgery|accident|loss|received|payment)\b)\p{Lu}\p{L}+(?: \p{Lu}\p{L}+)?,\s+(?=\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}$)/iu, "");

/** The day a letter prints as its own, near the top of its first page: "Date: 02/09/2026", or a line that is only a date.
 * Two lapse and reinstatement letters about one policy had identical cards on Documents (TE2 round 158 #3). A date with any
 * other label ("Date of birth", "Due date") is not the letter's, and two different dates standing alone say nothing. Pure. */
export function letterDay(page: string | null | undefined): number | null {
  const lines = (page ?? "").split(/\n/).map((l) => dayFirst(l.trim())).filter(Boolean).slice(0, 20);
  const days = (re: RegExp, from: string[]) => new Set(from.flatMap((l) => { const day = dayOf(re.exec(l)?.[1]?.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(",", "")); return day == null ? [] : [day]; }));
  // "Date of birth" on one line and the day on the next: the day is the label's, not the letter's.
  const alone = lines.filter((l, i) => ALONE.test(l) && !(i && /\b(?:date|day|birth|dob|from|to|until|expiry|period)\b|:$/i.test(lines[i - 1]) && !OWN_LABEL.test(lines[i - 1])));
  for (const found of [days(LABELLED, lines), days(ALONE, alone)]) if (found.size) return found.size === 1 ? [...found][0] : null;
  return null;
}

/** "2 Sep 2026", or null when the letter prints no day of its own. */
export function letterDateText(page: string | null | undefined): string | null {
  const day = letterDay(page);
  return day == null ? null : dayText(day);
}
