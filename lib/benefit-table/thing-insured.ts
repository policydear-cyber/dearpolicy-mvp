/** A benefit that covers a thing the insured people share, never a person: a joint home plan's "Contents: up to S$60,000" is for the
 * home. It was left out for both owners ("We couldn't tell who it is for") and its building sum "may be for" one or the other (TE2
 * round 208). Only on a home, vehicle or pet plan that insures one thing for
 * everyone it names, and only a row whose whole line is a label of a closed set and one limit; anything else is read as before. Pure. */
export type ThingInsured = "home" | "vehicle" | "pet";

const flat = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const BUILDING = String.raw`(?:buildings?|house|home|flat|apartment|property|structure|premises)`;
const INSIDE = String.raw`(?:(?:household|home)\s+)?contents|renovations?|fixtures(?:\s+and\s+fittings)?|furniture(?:\s+and\s+fittings)?|household\s+goods`;
const CAR = String.raw`(?:car|vehicle|motor\s?car|motorcycle|motorbike|van)`;
const LABELS: [ThingInsured, RegExp][] = [
  ["home", new RegExp(String.raw`^(?:(?:loss\s+of\s+or\s+)?damage\s+to\s+(?:the\s+|your\s+)?(?:${BUILDING}|${INSIDE})|${BUILDING}\s+(?:cover|structure|damage|reinstatement)|buildings?|${INSIDE})(?:\s+and\s+(?:${BUILDING}|${INSIDE}))*(?:\s+(?:cover|limit|sum\s+insured))?$|^(?:removal\s+of\s+debris|debris\s+removal|(?:loss\s+of|lost)\s+(?:rent|rental\s+income)|(?:alternative|temporary)\s+(?:accommodation|housing|lodging|stay)(?:\s+(?:elsewhere|costs?|expenses))?|injury\s+to\s+(?:a\s+|the\s+|your\s+)?(?:tenants?|visitors?|guests?))$`, "u")],
  ["vehicle", new RegExp(String.raw`^(?:(?:loss\s+of\s+or\s+)?damage\s+to\s+(?:the\s+|your\s+)?${CAR}|own\s+damage|windscreen(?:\s+(?:cover|damage|repair|replacement))?|(?:theft|loss)\s+of\s+(?:the\s+|your\s+)?${CAR}|towing(?:\s+(?:costs?|fees?))?)$`, "u")],
  ["pet", /^(?:vet(?:erinary)?\s+(?:fees?|bills?|costs?|treatment)|damage\s+(?:caused\s+by\s+your\s+(?:pet|dog|cat)|your\s+(?:pet|dog|cat)\s+causes))$/u],
];
const PERSON = /\b(?:persons?|people|insureds?|members?|travell?ers?|owners?|tenants?|spouses?|wife|husband|partner|child(?:ren)?|son|daughter|parents?|employees?|drivers?|helper|applicant|individuals?|shares?|shared|both|half|respectively|joint(?:ly)?)\b/u;
/** The plan is one for a home, a vehicle or a pet by its own name or its cover's: a travel or family plan prints the same labels per person. */
const PLAN: Record<ThingInsured, RegExp> = { home: /\b(?:homes?|house|household|homeowners?|contents|buildings?|property|fire|renovations?)\b/u, vehicle: /\b(?:cars?|motor|vehicles?|motorcycles?|motorbikes?|auto)\b/u, pet: /\b(?:pets?|dogs?|cats?)\b/u };
/** The kind a paper prints on a line of its own near its title: "Motor", "Private Car Insurance", "Type of policy: Pet" (TE2 round 221: "Moss
 * Drive Plan"). */
const KIND_LINE = /^(?:(?:type|class)\s+of\s+(?:policy|insurance|cover)\s+|(?:policy|insurance)\s+type\s+)?(?:(?:private|comprehensive)\s+)?(?<kind>home|household|home\s+contents|homeowners?|car|motor|motor\s?car|vehicle|motorcycle|pet|dog|cat)(?:\s+(?:insurance|policy|plan|cover|schedule|certificate)){0,3}$/u;
const OTHER_PLAN = /travel|\btrip|\bholiday|\bjourney|\btours?\b|\bloan|mortgage|\blife\b|\bfamily\b|\bpersonal\b|\baccident/u;
/** A line that opens one insured thing: "Vehicle: SGA1234B", "Pet: Milo", "Address of property: 1 Palm Road". */
const THING_ROW = /^(?:(?:the\s+)?(?:insured|covered)\s+)?(?:(?:risk\s+)?(?:address|location|situation)(?:\s+\d{1,2})?(?:\s+of\s+(?:the\s+)?(?:insured\s+)?(?:property|home|premises|risk))?|(?:property|premises|home|vehicle|car|motorcycle|pet|dog|cat)(?:\s+(?:address|insured|covered|name|number|no\.?|registration(?:\s+(?:number|no\.?))?|\d{1,2}))?|name\s+of\s+(?:the\s+)?pet|registration(?:\s+(?:number|no\.?|mark))?|make\s+and\s+model|breed)\s*[:\t]\s*\S|^(?:vehicle|car|pet|property|home)\s+(?=[\w-]*\d)[\w-]{1,10}\b/iu;
/** Two things said in one line, or counted: "Vehicles insured: SGA1234B, SGB5678C", "Second car: …". */
const TWO_THINGS = /^(?:(?:insured|covered)\s+)?(?:vehicles|cars|motorcycles|pets|dogs|cats|homes|properties|addresses)\b[^:\t]{0,30}[:\t]|^(?:first|second|third|other|both)\s+(?:insured\s+)?(?:vehicle|car|motorcycle|pet|dog|cat|home|property|address)\b/iu;
/** The document's limits work by person or share: "The limits above apply to each insured person separately", "Each co-owner is paid half".
 * A row with its own label and limit ("Accidental injury, each person: S$5,000") speaks of itself only. */
const BY_PERSON = /\b(?:each|every|per|any\s+one|either)\s+(?:\p{L}+\s+){0,2}(?:persons?|insureds?|owners?|members?|policyholders?|holders?|individuals?|spouses?|adults?)\b|\b(?:separately|respectively|half|halves|(?:equal|own)\s+shares?|shared\s+(?:by|between|among))\b/u;
const OWN_ROW = new RegExp(String.raw`^\p{L}[^:\t]{2,60}[:\t]\s*(?:up\s+to\s+)?(?:[A-Z]{2,3}\s?|[A-Z]{0,3}\p{Sc}\s?)\d`, "iu");
const PERSON_WORDS = /\b(?:(?:for|to|of)\s+)?(?:each|every|per|any\s+one|either)\s+(?:\p{L}+\s+){0,2}?(?:persons?|insureds?|owners?|members?|policyholders?|holders?|individuals?|spouses?|adults?)(?:\s+(?:insured|persons?|members?|owners?))?\b/gu;
/** Labels whose limit speaks of itself only: "Injury to a tenant: up to S$5,000 per person" is each person hurt, never each owner
 * (Critic on the rows of TE2 round 213). */
const OWN_LABEL = /^(?:injury\s+to\b|(?:loss\s+of|lost)\s+rent|(?:alternative|temporary)\s|damage\s+(?:caused\s+by\s+)?your\s+(?:pet|dog|cat)\b)/u;
/** That row's own name, without its person words, is a benefit of its own: not "Maximum for each insured person", nor "Contents, each person". */
const ownRow = (l: string) => { const left = OWN_ROW.test(l) ? flat(flat(l.split(/[:\t]/)[0]).replace(PERSON_WORDS, " ")) : ""; return left.split(" ").some((w) => w.length > 2 && !/^(?:max(?:imum)?|limits?|most|totals?|amounts?|sums?|cover(?:ed)?|benefits?|insured|assured|overall|the|all|and|for|any|payable|paid|pays?|payouts?|shares?|claims?|annual|yearly)$/u.test(w)) && (OWN_LABEL.test(left) || !LABELS.some(([, re]) => re.test(left))); };
/** Who owns how much of the home says nothing of what the plan pays: "You each own half of the property." */
const OWNING = /^(?:you|both|the\s+(?:insured|owners?))\b[\p{L} ]{0,30}\bown\s+(?:(?:an?\s+)?(?:half|equal\s+shares?)(?:\s+share)?)\s+(?:of|in)\s+(?:the|this|your)\s+(?:property|home|house|flat|apartment|car|vehicle)$/u;
/** What may follow a name in the insured block: "born 2 May 1984", "age 42", "NRIC S1234567A". */
const PARTICULARS = /(?:\s+(?:born|date\s+of\s+birth|dob|aged?|nric|fin|passport|id)(?:\s+(?:on|no|number))*(?:\s+(?:\p{L}*\d[\p{L}\d]*|jan\p{L}*|feb\p{L}*|mar\p{L}*|apr\p{L}*|may|june?|july?|aug\p{L}*|sep\p{L}*|oct\p{L}*|nov\p{L}*|dec\p{L}*))+)+$/u;
/** A line that may name one of the two without giving that person a thing of their own. */
const NAMES_ONE = /^(?:dear\b|signed\s+(?:for\s+)?by\b|(?:policy\s*(?:holder|owner)|proposer|(?:premium\s+)?payer|(?:(?:giro|bank)\s+)?account\s+(?:holder|name)|premium\s+paid\s+by|correspondence|postal|mailing)\b)/iu;
const LIMIT = String.raw`(?:up\s+to\s+)?(?:[A-Z]{2,3}\s?|[A-Z]{0,3}\p{Sc}\s?)\d[\d,]*(?:\.\d{1,2})?(?:\s+(?:a|an|per|each|every)\s+(?:(?:policy\s+)?year|month|week|day))?(?:,?\s+(?:for\s+)?up\s+to\s+\d{1,3}\s+(?:days|weeks|months))?`;

type Row = { benefit: string; section: string | null; column: string | null; conditions: string[]; rowText?: string; prevLine?: string; nextLine?: string; source: { excerpt: string } };
type Cover = { person: string | null; product: string | null; cover: string | null; plan: string | null; policyNumber: string | null; sumInsured: number | null; source: { excerpt: string } };

/** The one thing this document insures for everyone it names, or null: one plan, policy number, sum and cover line, and at most one address,
 * registration or pet on its pages (two cars in one file are two people's; Critic on #1630). */
export function oneThing(pages: readonly { text: string }[], covers: readonly Cover[], product: string | null, named: readonly string[]): ThingInsured | null {
  if (covers.length < 2 || new Set(covers.map((c) => [flat(c.product), flat(c.cover), flat(c.plan), flat(c.policyNumber), c.sumInsured, flat(c.source.excerpt)].join("|"))).size !== 1) return null;
  const held = new Set(covers.map((c) => flat(c.person)));
  if (named.some((n) => !held.has(flat(n)))) return null;
  const name = flat(`${product ?? ""} ${covers[0].product ?? ""}`), kindsIn = (t: string) => (Object.keys(PLAN) as ThingInsured[]).filter((k) => PLAN[k].test(t)), own = kindsIn(name).length ? kindsIn(name) : kindsIn(flat(covers[0].cover).replace(/\bthird[\s-]party\s+property\b/gu, " "));
  // Neither name says: the paper's own line of what kind it is, above everything else it prints.
  const kinds = own.length ? own : [...new Set(String(pages[0]?.text ?? "").split("\n").map(flat).filter(Boolean).slice(0, 8).flatMap((l) => (KIND_LINE.test(l) ? kindsIn(l) : [])))];
  if (kinds.length !== 1 || OTHER_PLAN.test(name)) return null;
  // Proof that they share it: they stand together on one line, or on lines of one block, and no other line names just one of them ("SGA1234B
  // Toyota Corolla, Noor Aziz"). However two things are written, each one's owner is then named apart (Critic on #1630).
  const lines = pages.flatMap((p) => String(p.text ?? "").normalize("NFKC").split("\n")).map((l) => l.trim()).filter(Boolean), people = [...new Set([...held, ...named.map(flat)])].filter(Boolean);
  const words = people.map((p) => p.split(" ").filter((w) => w.length > 1 && people.every((q) => q === p || !q.split(" ").includes(w))));
  if (words.some((w) => !w.length)) return null;
  const who = lines.map((l) => { const printed = new Set(flat(l).split(" ")); return words.flatMap((w, i) => (w.some((x) => printed.has(x)) ? [i] : [])); });
  const bare = (i: number) => flat(lines[i]).replace(/^(?:names?\s+of\s+)?(?:the\s+)?(?:(?:joint\s+)?(?:insured|owners?|policy\s?holders?|policyowners?|persons?|names?|and|\d)\s*)*/u, "").replace(PARTICULARS, "") === people[who[i][0]];
  let together = false;
  for (let i = 0; i < lines.length; i++) {
    if (!who[i].length) continue;
    if (who[i].length === people.length) { together = true; continue; }
    let end = i; const seen = new Set<number>();
    // "Policyholder: Marcus Holloway", then both as insured, one below the other: one block, though it names one of them twice (TE2 round 211).
    while (end < lines.length && who[end].length === 1 && bare(end)) seen.add(who[end++][0]);
    if (seen.size === people.length) { together = true; i = end - 1; } else if (!NAMES_ONE.test(lines[i])) return null;
  }
  if (!together || lines.some((l) => TWO_THINGS.test(l) || (BY_PERSON.test(flat(l)) && !ownRow(l) && !OWNING.test(flat(l))))) return null;
  const opened = new Map<string, Set<string>>();
  for (const line of lines) if (THING_ROW.test(line)) {
    const label = flat(line.split(/[:\t]/)[0]).split(" ").filter((w) => !/\d/.test(w)).join(" ");
    opened.set(label, (opened.get(label) ?? new Set()).add(flat(line)));
  }
  return [...opened.values()].some((x) => x.size > 1) ? null : kinds[0];
}
/** Whether this row is the thing's: its whole line is the label and one limit, and nothing above or below it speaks of people. */
export function thingRow(b: Row, thing: ThingInsured, people: readonly string[]): boolean {
  if ((b.column ?? "").trim() || !LABELS.some(([kind, re]) => kind === thing && re.test(flat(b.benefit)))) return false;
  const line = (b.rowText ?? b.source.excerpt).trim(), names = new Set(people.flatMap((p) => flat(p).split(" ")).filter((w) => w.length > 1));
  const about = (t: string | null | undefined) => PERSON.test(flat(t)) || flat(t).split(" ").some((w) => names.has(w));
  if (!line.toLowerCase().startsWith(b.benefit.trim().toLowerCase()) || !new RegExp(String.raw`^\s*[:\t\u2013-]\s*${LIMIT}\s*\.?$`, "iu").test(line.slice(b.benefit.trim().length))) return false;
  // The line above may name the insured people themselves ("Insured: Ann Lee and Ben Lee"), never head a part for some of them.
  const above = (b.prevLine ?? "").trim(), below = (b.nextLine ?? "").trim();
  if (about(b.section) || b.conditions.some(about) || (about(above) && !(OWN_LABEL.test(flat(above)) && ownRow(above)) && !/^(?:names?\s+of\s+)?(?:the\s+)?(?:insured(?:\s+(?:persons?|names?))?|policy\s?(?:holders?|owners?)|owners?)\s*[:\t]/iu.test(above))) return false;
  return !/^[\p{Ll}(*]/u.test(below) && !/^(?:only|not|except|excluding|unless|if|when|while|provided|subject|applies|payable)\b/iu.test(below) && !(about(below) && !ownRow(below));
}
/** Beside a cover two people share, when every amount under it is the thing's. */
export const thingWords: Record<ThingInsured, string> = { home: "These amounts are for the home, not for each person.", vehicle: "These amounts are for the vehicle, not for each person.", pet: "These amounts are for the pet, not for each person." };
