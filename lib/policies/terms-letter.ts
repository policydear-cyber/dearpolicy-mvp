/**
 * An insurer's letter that changes a policy's excess, limit or cover from a printed day: "Your excess will change from S$600
 * to S$900 each claim from 10/03/2027." It was said nowhere (TE2 round 169). The letter is quoted whole on that policy's
 * card, as a coming premium is on Premiums; the schedule's figures stay as printed and nothing is worked out.
 *
 * The latest letter that speaks of these terms is the one read; one that can't be read stops an earlier one. A schedule
 * that starts on or after the day already prints the change.
 *
 * A letter that adds an exclusion is quoted the same way (TE2 round 171: "We will not pay for death caused by scuba diving"
 * was said nowhere): each one, whatever the schedule's start, until a later letter takes an exclusion off.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { letterIsFor } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const DATE = PRINTED_DATE.replace(/^\(/, "(?<day>"), AMOUNT = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)\d[\d,]*(?:\.\d{1,2})?|\d{1,3}(?:\.\d+)?\s?%)`;
const TERM = String.raw`(?:excess|deductible|co-?payment|co-?insurance|(?:sum\s+(?:assured|insured))|limit|cover(?:age)?|benefit)`;
const SUBJECT = String.raw`(?:your|the)\s+(?:(?!premium)[\p{L}-]+\s+){0,3}${TERM}(?:\s+(?:for|on|under)\s+(?:this|your|the)\s+(?:policy|plan))?`;
const EACH = String.raw`(?:\s+(?:(?:for\s+)?(?:each|every|per|an?)\s+(?:claim|year|policy\s+year|day|month|visit|accident|event)))?`;
const CHANGES = String.raw`will\s+(?:be\s+(?:changed|increased|raised|reduced|lowered|revised)|change|increase|rise|go\s+up|go\s+down|decrease|fall|reduce)(?:\s+from\s+${AMOUNT}${EACH})?\s+to\s+${AMOUNT}${EACH}|will\s+be\s+${AMOUNT}${EACH}`;
const FROM = String.raw`(?:from|with\s+effect\s+from|starting(?:\s+(?:from|on))?|as\s+from|on)\s+(?:the\s+)?${DATE}`;
const SHAPES = [String.raw`${SUBJECT}\s+(?:${CHANGES})\s+${FROM}`, String.raw`${FROM},?\s+${SUBJECT}\s+(?:${CHANGES})`].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** A choice, a condition or a letter taken back is no plain change. */
const NOT_PLAIN = /\b(?:if|unless|once|provided|subject\s+to|accept\w*|agree\w*|choose|option\w*|propos\w*|quotation|quote|estimat\w*|illustrat\w*|for\s+example|may|would|could|in\s+error|by\s+mistake|disregard|ignore|withdrawn|draft|will\s+not|riders?)\b/iu;
const ABOUT = new RegExp(String.raw`\b(?:${TERM}s?|terms|cancel\w*|terminat\w*|surrender\w*|laps\w*)\b`, "iu");

/** The whole letter where it gives one day for its changes, or null. Pure. */
export function termsLetterOf(pages: { text: string }[]): { words: string[]; from: number } | null {
  const body = letterBody(pages);
  if (!body || body.some((s) => NOT_PLAIN.test(s))) return null;
  const days = new Set(body.flatMap((s) => { const d = dayOf(SHAPES.map((re) => re.exec(s)?.groups?.day).find(Boolean)); return d == null ? [] : [d]; }));
  return days.size === 1 ? { words: body, from: [...days][0] } : null;
}

const EXCLUSION = String.raw`(?:(?:an?|the|this|these|two|three|new|further|additional|following|special|permanent)\s+){0,3}exclusions?(?:\s+(?:for|of|on)\s+[^.]{2,80}?)?`, POLICY = String.raw`(?:to|on|in|under)\s+(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,4}(?:policy|plan|cover|rider)`;
const ADDS = new RegExp(String.raw`^(?:(?:from|with\s+effect\s+from)\s+${PRINTED_DATE},?\s+)?(?:we\s+(?:have|will|are)\s+(?:now\s+)?(?:add(?:ed|ing)?|appl(?:ied|y|ying)|plac(?:ed|e|ing)|includ(?:ed|e|ing)|put)\s+${EXCLUSION}\s+${POLICY}|${EXCLUSION}\s+(?:has|have|will)\s+(?:now\s+)?(?:been|be)\s+(?:added|applied|placed|included|put)\s+${POLICY})(?:\s+(?:from|with\s+effect\s+from|as\s+from|starting|on)\s+(?:the\s+)?${PRINTED_DATE})?[^.]*[.!:]?$`, "iu");
/** An offer still to be accepted, or a letter taken back, adds nothing. */
const NOT_ADDED = /\b(?:accept\w*|agree\w*|propos\w*|quotation|offer\w*|application|would|in\s+error|by\s+mistake|disregard|ignore|withdrawn|draft|for\s+example)\b/iu;
const TAKES_OFF = /\bexclusions?\b[^.]*\b(?:remov\w*|lift\w*|delet\w*|withdr\w*|cancel\w*|end(?:s|ed)|no\s+longer|taken\s+(?:off|out))\b|\b(?:remov\w*|lift\w*|delet\w*|withdr\w*|cancel\w*|taken\s+(?:off|out))\b[^.]*\bexclusions?\b|\b(?:are\s+now\s+covered|now\s+(?:cover|pay))\b/iu;

/** What a letter says of an exclusion: its words where it adds one, "off" where one is taken off, or null. Pure. */
export function exclusionLetterOf(pages: { text: string }[]): { words: string[]; whole: boolean } | "off" | null {
  const all = letterSentences(pages.map((p) => p.text).join("\n\n"));
  if (all.some((s) => TAKES_OFF.test(s))) return "off";
  const adds = all.find((s) => ADDS.test(s));
  if (!adds || all.some((s) => NOT_ADDED.test(s))) return null;
  const body = letterBody(pages, 8);
  return body?.includes(adds) ? { words: body, whole: true } : { words: [adds], whole: false };
}

type Cover = { coverKey: string; policyNumber: string | null; riderOf?: string | null; notInForce?: string | null; startDate: string | null; source: { documentId: string } };
/** What the latest letter about a policy's terms says, by cover key: once for each policy, on its first card. */
export async function termsLetters(accountId: string, person: { id: string; name: string; covers: Cover[] }, insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string>): Promise<Map<string, string>> {
  const out = new Map<string, string>(), covers = person.covers.filter((c) => !c.notInForce && !c.riderOf && (normalizedIdentifier(c.policyNumber) ?? "").length >= 5);
  if (!covers.length) return out;
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "renewal_statement", "other"], "will[[:space:]]|excess|deductible|cancel|terminat|surrender|laps|exclusion|now cover"))
    .filter((d) => letterIsFor(d.pages, person.name, shared.has(normalizedIdentifier(d.policy_number) ?? "")))
    .sort((a, b) => (b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity));
  const about = letters.filter((d) => d.pages.some((p) => p.text.split("\n").some((l) => ABOUT.test(l) && !/^(?:dear\b|[^:]{2,40}:)/iu.test(l.trim()))));
  const done = new Set<string>();
  for (const c of covers) {
    const number = normalizedIdentifier(c.policyNumber)!, start = dayOf(c.startDate?.slice(0, 10));
    if (done.has(number)) continue;
    done.add(number);
    const ofIt = (d: (typeof letters)[number]) => normalizedIdentifier(d.policy_number) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer);
    const quote = (day: number | null, words: string[]) => `The insurer’s letter${day == null ? "" : ` of ${dayText(day)}`} says: “${words.join(" ")}”`, notes: string[] = [];
    for (const d of letters.filter(ofIt)) {
      const added = exclusionLetterOf(d.pages);
      if (added === "off") break;
      if (added) notes.push(`${quote(d.day, added.words)}${added.whole ? "" : " Read the whole letter for what is not covered."}`);
    }
    const latest = about.find(ofIt);
    const said = latest ? termsLetterOf(latest.pages) : null;
    if (said && (start == null || start < said.from) && !(exclusionLetterOf(latest!.pages))) notes.unshift(quote(latest!.day, said.words));
    if (notes.length) out.set(c.coverKey, notes.join("\n"));
  }
  return out;
}
