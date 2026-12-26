/** A certificate whose plan has started and whose own words start this person's cover later: "Your cover starts after 3 months
 * of work, on 1 March 2027." under a plan dated from 1 December (TE2 round 198 #2: Home said "Covered" in December). The
 * printed day is the start, as a schedule dated ahead already is (not-started.ts). Pure.
 *
 * Fails toward the paper's own date: the whole sentence, about all the cover ("Your dental cover starts on ..." is a part of
 * it), one day in the document, and, where the sentence gives no months of work, no word of a renewal or an earlier cover. */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";

export const COVER_START_SQL = String.raw`\m(your|the)[[:space:]]+(insurance[[:space:]]+)?cover(age)?[^.]*\m(starts?|begins?|commences?|takes[[:space:]]+effect|effective)\M|\mcovered[[:space:]]+(from|after)\M`;
const PLAN = String.raw`(?:\s+(?:under|on)\s+(?:this|the|your)\s+(?:group\s+)?(?:plan|policy|scheme|certificate))?`;
const SERVED = String.raw`(?:\s*,?\s+(?:after|once\s+you\s+have\s+completed|when\s+you\s+(?:have\s+)?complete)\s+(?:your\s+|a\s+)?(?:(?:\d{1,3}|one|two|three|six|twelve)[\s-]+(?:days?|weeks?|months?)(?:['’]s?)?\s+)?(?:of\s+)?(?:continuous\s+)?(?:work|service|employment|probation|probation\s+period)\s*,?)`;
const ON = String.raw`\s+(?:on|from|with\s+effect\s+from)\s+(?:the\s+)?${PRINTED_DATE}`;
const STARTS = String.raw`(?:starts?|begins?|commences?|takes\s+effect|will\s+(?:start|begin|commence|take\s+effect)|is\s+effective)`;
const SAID = [
  String.raw`(?:your|the)\s+(?:insurance\s+)?cover(?:age)?${PLAN}\s+${STARTS}(?<served>${SERVED})?${ON}`,
  String.raw`(?:your|the)\s+(?:insurance\s+)?cover(?:age)?${PLAN}\s+${STARTS}${ON}(?<served>${SERVED})`,
  String.raw`you\s+(?:are|will\s+be)\s+covered${PLAN}(?<served>${SERVED})?${ON}`,
].map((s) => new RegExp(`^${s}\\s*[.!]?$`, "iu"));
const NOT_FIRST = /\brenew\w*|\bprevious\w*|\bcontinu\w*|\bexisting\b|\bextend\w*|\bextension\b|\balready\b|\bsince\b|\breinstat\w*/i;

/** The day count the document says the cover starts, when it is later than `from`; else null. */
export function coverStartsLater(text: string | null | undefined, from: string | null): number | null {
  const start = dayOf(from);
  if (!text || start == null) return null;
  const hits = text.replace(/(?<!\n)\n(?=[ \t]*[a-z\d])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/).flatMap((l) => {
    const m = SAID.map((re) => re.exec(l.replace(/\s+/g, " ").trim())).find(Boolean);
    return m ? [{ day: dayOf(m.slice(1).find((x) => x && /\d{4}|\d-\d/.test(x) && x !== m.groups?.served)?.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1") ?? null), served: !!m.groups?.served }] : [];
  });
  const days = new Set(hits.map((h) => h.day));
  if (days.size !== 1 || hits[0].day == null || hits[0].day <= start) return null;
  return hits.some((h) => h.served) || !NOT_FIRST.test(text) ? hits[0].day : null;
}
