/** A certificate whose plan has started and whose own words start this person's cover later: "Your cover starts after 3 months
 * of work, on 1 March 2027." under a plan dated from 1 December (TE2 round 198 #2: Home said "Covered" in December). The
 * printed day is the start, as a schedule dated ahead already is (not-started.ts). Pure.
 *
 * Fails toward the paper's own date: the whole sentence, about all the cover ("Your dental cover starts on ..." is a part of
 * it), one day in the document, and, where the sentence gives no months of work, no word of a renewal or an earlier cover. */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";

export const COVER_START_SQL = String.raw`\m(your|the)[[:space:]]+(insurance[[:space:]]+)?cover(age)?[^.]*\m(starts?|begins?|commences?|takes[[:space:]]+effect|effective)\M|\mcovered[[:space:]]+(from|after)\M|\mstart[[:space:]]+date[[:space:]]+(for|of)\M|\myour[[:space:]]+cover(age)?[[:space:]]+start`;
const PLAN = String.raw`(?:\s+(?:under|on)\s+(?:this|the|your)\s+(?:group\s+)?(?:plan|policy|scheme|certificate))?`;
const SERVED = String.raw`(?:\s*,?\s+(?:after|once\s+you\s+have\s+completed|when\s+you\s+(?:have\s+)?complete)\s+(?:your\s+|a\s+)?(?:(?:\d{1,3}|one|two|three|six|twelve)[\s-]+(?:days?|weeks?|months?)(?:['’]s?)?\s+)?(?:of\s+)?(?:continuous\s+)?(?:work|service|employment|probation|probation\s+period)\s*,?|\s*,?\s+(?:when|once|after)\s+(?:your|the)\s+probation(?:\s+period)?\s+(?:ends|is\s+over|has\s+ended)\s*,?)`;
const ON = String.raw`\s+(?:on|from|with\s+effect\s+from)\s+(?:the\s+)?${PRINTED_DATE}`;
const STARTS = String.raw`(?:starts?|begins?|commences?|takes\s+effect|will\s+(?:start|begin|commence|take\s+effect)|is\s+effective)`;
const SAID = [
  String.raw`(?:your|the)\s+(?:insurance\s+)?cover(?:age)?${PLAN}\s+${STARTS}(?<served>${SERVED})?${ON}`,
  String.raw`(?:your|the)\s+(?:insurance\s+)?cover(?:age)?${PLAN}\s+${STARTS}${ON}(?<served>${SERVED})`,
  String.raw`you\s+(?:are|will\s+be)\s+covered${PLAN}(?<served>${SERVED})?${ON}`,
  // A row of its own, for the one person: "Cover start date for this employee: 1 March 2027".
  String.raw`(?:your\s+cover(?:age)?\s+start\s+date|(?:your\s+)?(?:cover(?:age)?\s+)?start\s+date\s+(?:for\s+(?:this|the)\s+(?:employee|member)|of\s+your\s+cover(?:age)?))\s*:\s*${PRINTED_DATE}`,
].map((s) => new RegExp(`^${s}\\s*[.!]?$`, "iu"));
const NOT_FIRST = /\brenew\w*|\bprevious\w*|\bcontinu\w*|\bexisting\b|\bextend\w*|\bextension\b|\balready\b|\bsince\b|\breinstat\w*/i;

/** Some cover has begun, or begins sooner: "You are covered for accidents from 1 December 2026.", "Accident cover starts at once."
 * The paper's own particulars ("Period of cover: 1 December 2026 to ...") are the plan's days, not this. */
const SPEAKS_OF_COVER = /\b(?:cover\w*|insured|protected)\b/i, AT_ONCE = /\b(?:immediately|at\s+once|straight\s*away|right\s+away|(?:from|on)\s+(?:day\s+(?:one|1)|(?:the|your)\s+first\s+day))\b/i;
/** The start printed for somebody or something else, in a row beside this one: "Start date for spouse: 1 December 2026", "Dental start
 * date: 1 December 2026". That cover has begun. The plan's own start and the first day of the job say nothing of it. */
const ANOTHER_START = /^(?:(?:cover(?:age)?\s+)?start\s+date\s+(?:for|of)\s+(?!(?:(?:this|the|your)\s+)?(?:employee|member|cover|policy|plan|certificate|group|scheme|employment|job|work|service)\b)|(?!(?:start|original|first|policy|plan|group|scheme|certificate|contract|insurance|cover|coverage|employment|employee|job|work|service|your|the|this)\b)[\p{L}'\u2019-]+\s+(?:[\p{L}'\u2019-]+\s+){0,3}?start\s+date\b)/iu;
const PARTICULARS = /^(?:period|cover(?:age)?\s+(?:period|dates?)|policy|plan|certificate|group|scheme|effective|commencement|start|date|insurance)\b[^.:]{0,40}:/i;
/** A heading right above ("Dental benefits", "Your spouse", "Example") makes the sentence about that alone. */
const OWN_HEADING = /^(?:(?:about\s+)?(?:your|the)\s+(?:insurance\s+)?cover(?:age)?|cover(?:age)?|when\s+(?:your|the)?\s*cover(?:age)?\s+(?:starts|begins)|start\s+(?:of\s+(?:your\s+)?cover(?:age)?|date)|eligibility|(?:important\s+)?(?:notes?|information)|general(?:\s+\w+)?|(?:(?:group|employee|insurance|benefits?|policy|membership)\s+)*(?:certificate|schedule)(?:\s+of\s+(?:insurance|cover(?:age)?|benefits?))?)\s*:?$/i;
const isHeading = (l: string) => l.length <= 70 && !/\d/.test(l) && !/[.;,!?]$/.test(l) && !/:\s*\S/.test(l);

/** The day count the document says the cover starts, when it is later than `from`; else null. */
export function coverStartsLater(text: string | null | undefined, from: string | null): number | null {
  const start = dayOf(from);
  if (!text || start == null) return null;
  const lines = text.replace(/(?<!\n)\n(?=[ \t]*[a-z\d])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  let part = false;
  const hits = lines.flatMap((l, i) => {
    const m = SAID.map((re) => re.exec(l)).find(Boolean);
    if (!m) {
      const soonest = [...l.matchAll(new RegExp(PRINTED_DATE, "g"))].map((d) => dayOf(d[1].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1")));
      part ||= SPEAKS_OF_COVER.test(l) && !PARTICULARS.test(l) && (AT_ONCE.test(l) || soonest.some((d) => d != null && d <= start));
      part ||= ANOTHER_START.test(l) && soonest.some((d) => d != null && d <= start);
      return [];
    }
    const above = lines[i - 1];
    part ||= !!above && ((isHeading(above) && !OWN_HEADING.test(above)) || /^(?:riders?|benefits?|section|part|spouse|child|dependants?|dependents?)\b[^:]*:/i.test(above));
    return [{ day: dayOf(m.slice(1).find((x) => x && /\d{4}|\d-\d/.test(x) && x !== m.groups?.served)?.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1") ?? null), served: !!m.groups?.served }];
  });
  if (part) return null;
  const days = new Set(hits.map((h) => h.day));
  if (days.size !== 1 || hits[0].day == null || hits[0].day <= start) return null;
  return hits.some((h) => h.served) || !NOT_FIRST.test(text) ? hits[0].day : null;
}
