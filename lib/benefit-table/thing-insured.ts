/** A benefit that covers a thing the insured people share, never a person: a joint home plan's "Contents: up to S$60,000" is for the
 * home. It was left out for both owners ("We couldn't tell who it is for") and its building sum "may be for" one or the other (TE2
 * round 208). The label is a closed set, whole, and nothing on the row may name a person, a kind of life or a share of one: "Contents, each
 * insured person" or "Ann Lee's contents" is read as before. A travel plan's own "contents" are each traveller's. Pure. */
export type ThingInsured = "home" | "vehicle" | "pet";

const flat = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const BUILDING = String.raw`(?:buildings?|house|home|flat|apartment|property|structure|premises)`;
const INSIDE = String.raw`(?:(?:household|home)\s+)?contents|renovations?|fixtures(?:\s+and\s+fittings)?|furniture(?:\s+and\s+fittings)?|household\s+goods`;
const CAR = String.raw`(?:car|vehicle|motor\s?car|motorcycle|motorbike|van)`;
const LABELS: [ThingInsured, RegExp][] = [
  ["home", new RegExp(String.raw`^(?:(?:loss\s+of\s+or\s+)?damage\s+to\s+(?:the\s+|your\s+)?(?:${BUILDING}|${INSIDE})|${BUILDING}\s+(?:cover|structure|damage|reinstatement)|buildings?|${INSIDE})(?:\s+and\s+(?:${BUILDING}|${INSIDE}))*(?:\s+(?:cover|limit|sum\s+insured))?$|^(?:removal\s+of\s+debris|debris\s+removal|loss\s+of\s+rent|(?:alternative|temporary)\s+accommodation)$`, "u")],
  ["vehicle", new RegExp(String.raw`^(?:(?:loss\s+of\s+or\s+)?damage\s+to\s+(?:the\s+|your\s+)?${CAR}|own\s+damage|windscreen(?:\s+(?:cover|damage|repair|replacement))?|(?:theft|loss)\s+of\s+(?:the\s+|your\s+)?${CAR}|towing(?:\s+(?:costs?|fees?))?)$`, "u")],
  ["pet", /^(?:vet(?:erinary)?\s+(?:fees?|bills?|costs?|treatment))$/u],
];
const PERSON = /\b(?:persons?|people|insureds?|members?|travell?ers?|owners?|co\s?owners?|tenants?|spouses?|wife|husband|partner|child(?:ren)?|employees?|each|every|per|shares?|shared|both|together|combined|half|halves|respectively|joint(?:ly)?)\b/u;
const TRIP = /\b(?:travel|trip|journey|holiday|tour)\b/u;

export function thingInsured(b: { benefit: string; section: string | null; column: string | null; conditions: string[]; line: string | null | undefined }, doc: { product: string | null; people: readonly string[] }): ThingInsured | null {
  const label = flat(b.benefit), said = flat([b.benefit, b.section, b.line, ...b.conditions].filter(Boolean).join(" "));
  if ((b.column ?? "").trim() || TRIP.test(flat(doc.product)) || TRIP.test(flat(b.section))) return null;
  const names = doc.people.flatMap((p) => flat(p).split(" ")).filter((w) => w.length > 1), words = new Set(said.split(" "));
  if (PERSON.test(said.replace(/\bper\s+(?:year|event|claim|item|day|month)\b|\b(?:each|every)\s+(?:year|event|claim|item|day|month|loss)\b/gu, " ")) || names.some((n) => words.has(n))) return null;
  return LABELS.find(([, re]) => re.test(label))?.[0] ?? null;
}
/** Beside a cover two people share, when every amount under it is the thing's. */
export const thingWords: Record<ThingInsured, string> = { home: "These amounts are for the home, not for each person.", vehicle: "These amounts are for the vehicle, not for each person.", pet: "These amounts are for the pet, not for each person." };
