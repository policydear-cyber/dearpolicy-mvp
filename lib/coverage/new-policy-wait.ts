import { namedCover } from "@/lib/coverage/named-cover";
import { dayOf } from "@/lib/policies/policy-dates";

/** A policy that has just started often prints a waiting period that runs from its start: "Waiting period: 30 days from the
 * start date for any illness". Home said Covered with no word of it on day 20, and a claim inside those days may be refused
 * (TE2 round 159 #3). While the days run, the tile repeats the document's own line.
 *
 * It never changes Covered and never works out a last day: a schedule sent at each renewal still prints the waiting period,
 * its start date is only this year's, and it may not say so. The words shown are true either way, and the household knows
 * when it first took the policy. Said only where nothing points to an earlier start: a schedule or certificate, no word of a renewal, a transfer or an earlier start in it, and no earlier paper of the same policy number. The line must be a
 * whole one in a closed shape, name what the wait is for, and be the only thing the document says about a waiting period. */

/** PostgreSQL patterns (~*) on policy_pages.text. */
export const WAIT_SQL = String.raw`\mwaiting[[:space:]-]+period|\mwaived\M|\mfirst[[:space:]]+([0-9]{1,3}[[:space:]]+(days|months)|([0-9]|two|three)[[:space:]]+years?|year)\M|\m(not?|only)\M[^.]{0,100}\m(before|until)[[:space:]]+[0-9]|\mwithin[[:space:]]+[0-9]{1,3}[[:space:]]+(days|months)[[:space:]]+(of|from|after)|\mcover(age)?[[:space:]]+for[^.]{0,60}\m(start|begin)|\m(maternity|pregnancy|childbirth)\M[^.]{0,60}\mafter[[:space:]]+(the[[:space:]]+first[[:space:]]+)?[0-9]`;
export const DATING_ROLES = ["personal_schedule", "schedule", "certificate"];

const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?[ /.-](?:\d{1,2}|[A-Za-z]{3,9}\.?)[ /.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const LENGTH = String.raw`(\d{1,3})[\s-](?:calendar\s+)?(days?|months?)`;
const START = String.raw`(?:from|after|of)\s+(?:the\s+)?(?:(?:policy|cover(?:age)?|plan)(?:'s)?\s+)?(?:start(?:\s+date)?|commencement(?:\s+date)?|effective\s+date|inception(?:\s+date)?|date\s+of\s+(?:commencement|issue)|policy\s+date)(?:\s+of\s+(?:the|this|your)\s+(?:policy|cover|plan))?`;
const SCOPE = String.raw`(?:for|applies\s+to|on)\s+([a-z][a-z ,/&-]{2,60}?)`;
const SHAPES: { re: RegExp; days: number; scope: number }[] = [
  { re: new RegExp(String.raw`^waiting\s+period\s*[:\-–]?\s*(?:of\s+)?${LENGTH}\s+${START},?\s+${SCOPE}$`, "i"), days: 1, scope: 3 },
  { re: new RegExp(String.raw`^waiting\s+period\s*[:\-–]?\s*(?:of\s+)?${LENGTH}\s+${SCOPE},?\s+${START}$`, "i"), days: 1, scope: 3 },
  { re: new RegExp(String.raw`^waiting\s+period\s+for\s+([a-z][a-z ,/&-]{2,60}?)\s*[:\-–]\s*${LENGTH}\s+${START}$`, "i"), days: 2, scope: 1 },
  { re: new RegExp(String.raw`^(?:a|the)\s+waiting\s+period\s+of\s+${LENGTH}\s+${START}\s+applies\s+(?:to|for)\s+([a-z][a-z ,/&-]{2,60}?)$`, "i"), days: 1, scope: 3 },
];
/** A scope that carries its own condition isn't repeated without the rest. */
const SCOPE_VETO = /\b(?:except|unless|if|when|other|each|every|per|not|only|waived?|covered|excluding|from|after|until|within|claims?|benefits?\s+payable)\b/i;
/** The start may not be the first, or the cover carries over from an earlier policy. "Renewal date: 30 Nov 2027",
 * "renewable yearly" and "guaranteed renewal" say what comes next, not what came before. */
const CAME_BEFORE = /\brenewed\b|(?<!guaranteed\s)\brenewal\b(?!\s+(?:date|is\s+guaranteed))|(?<!pre-)\b(?:previous|prior|earlier|existing|original|old|current|last)\s+(?:policy|plan|cover(?:age)?|insurers?|schedule|start|commencement|inception|issue)\b|\b(?:replaces?|replacing|supersedes?)\s+(?:the|your|any|all|policy)\b|\btransferred\b|\b(?:transfer|switch(?:ed)?|upgraded?|convert(?:ed)?)\s+(?:from|to|on)\b|\bportab\w*|\bcontinu(?:ous|ously|ation|ed)\b|\breinstat(?:ed|ement)\b|\b(?:insured|member|covered|customer|joined)\s+(?:since|in)\b|\b(?:first|originally)\s+(?:issued|insured|covered|joined|commenced|started|taken)\b|\bdate\s+first\b|\bpolicy\s+year\s*(?:no\.?|number)?\s*[:.]?\s*(?:[2-9]|[1-9]\d)\b|\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d{1,2}(?:nd|rd|th))\s+(?:policy\s+)?year\b/i;
/** "This policy replaces your policy FE-3301-8 with Fern Health.": another insurer's policy, so this one's start is its first
 * and its wait is as printed. The insurer must be printed nowhere else on the document; the same insurer's older policy may
 * have served the wait already (TE2 round 196 #2). The sentence is taken out before CAME_BEFORE is asked. Pure. */
const REPLACES_ANOTHERS = /^(?:this|your)\s+(?:new\s+)?(?:policy|plan)\s+replaces\s+(?:your|the)\s+(?:(?:old|previous|existing|earlier|current)\s+)?(?:policy|plan|cover)(?:\s+(?:number\s+|no\.?\s*)?[A-Z]{0,4}[-/]?\d[\w/-]*)?\s+(?:with|from)\s+([A-Z][\p{L}&'’.-]*(?:\s+[A-Z&][\p{L}&'’.-]*){0,4})\.?$/iu;
const AN_INSURER = /\b(?:health|healthcare|life|insurance|insurers?|assurance|general|mutual|takaful|ltd|limited|pte)\.?$/i;
/** Time served with the other insurer may count ("Waits already served are honoured."): the sentence then stays. */
const TIME_COUNTS = /\b(?:served|honou?r(?:s|ed)?|credit(?:s|ed)?\s+(?:for\s+)?(?:the|your|any)|recogni[sz]\w*|carr(?:y|ies|ied)\s+(?:over|forward)|(?:no|without(?:\s+(?:a|any))?)\s+(?:break|gap|interruption)|uninterrupted|moratorium|switch\w*|transfer\w*|taken\s+into\s+account)\b/i;
export function withoutOthersPolicy(text: string): string {
  if (TIME_COUNTS.test(text)) return text;
  const lines = text.replace(/\r/g, "").split("\n");
  return lines.filter((l, i) => {
    const name = REPLACES_ANOTHERS.exec(l.replace(/\s+/g, " ").trim())?.[1];
    const word = name && /^\p{Lu}/u.test(name) && AN_INSURER.test(name) ? name.split(" ")[0].toLowerCase() : null;
    return !word || lines.some((o, k) => k !== i && o.toLowerCase().split(/[^\p{L}\p{N}&'’.-]+/u).includes(word));
  }).join("\n");
}
/** A rider's wait, or a part's, isn't the policy's: with a rider on the document, or the line under a heading that names one
 * benefit or one person, nothing is said (Critic on #1487). */
const RIDER = /\briders?\b|\badd-?\s?ons?\b|\bsupplementary\b|\boptional\s+(?:benefits?|cover)\b/i;
const OWN_HEAD = /^(?:(?:policy|benefits?|cover(?:age)?)\s+(?:schedule|details|particulars|information|summary|terms)|(?:schedule|summary|table|details)\s+of\s+(?:benefits?|cover(?:age)?|insurance)|benefits?|cover(?:age)?|general(?:\s+(?:terms|conditions|notes|information))?|(?:important\s+)?(?:notes?|information)|terms(?:\s+and\s+conditions)?|conditions|waiting\s+periods?|main\s+(?:benefits?|cover))\s*:?$/i;
/** A heading without its number and a closing bracket: "Section 3 Dental benefits", "3. Dental benefits", "Part B: Dental
 * benefits", "Benefit 4 - Cancer Plus", "Dental benefits (S$500 a year)". */
const NUMBERED = /^(?:(?:section|part|benefit|item|clause|schedule|table|annex|appendix)\s+(?:\d{1,2}(?:\.\d{1,2})*|[A-Z]|[IVX]{1,4})\b\s*[:.)\-–—]*|\(?(?:\d{1,2}(?:\.\d{1,2})*|[A-Z]|[ivx]{1,4})[.)](?!\d)|\d{1,2}(?:\.\d{1,2})+)\s*(?=\S)/i;
const bareHeading = (l: string) => { const s = l.replace(NUMBERED, "").replace(/\s*\([^()]*\)\s*[:.]?$/, ""); return s.split(" ").length <= 3 ? s.replace(/\.$/, "") : s; };
const isHeading = (l: string) => !!l && l.length <= 70 && !/\d/.test(l) && !/[.;,]$/.test(l) && !/:\s*\S/.test(l);
/** The line right above names one person, or a person and their plan: the wait may be theirs alone. */
const ONE_PERSON = /^(?:(?:insured|covered)(?:\s+(?:persons?|members?|adult|child))?|(?:life|lives)\s+(?:assured|insured)|members?|dependants?|spouse|child|name)(?:\s+(?:\d{1,2}|name))?\s*[:\-–]|^[A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){1,4}\s*[:\-–]\s*(?:plan|class|option|tier)\b/iu;
/** "Insured person: Selby Corrin" right above, on a paper that names nobody else as covered: the policy's own particulars, so the
 * wait is everybody's (TE2 on #1600). */
const THE_INSURED = /^(?:(?:insured|covered)(?:\s+(?:person|member))?|life\s+(?:assured|insured)|(?:member|name)(?:\s+name)?)\s*:\s*(\p{L}[\p{L}\s'’.-]*)$/iu, FAMILY_TOO = /\b(?:spouse|partner|husband|wife|sons?|daughters?|bab(?:y|ies)|newborn|dependants?|dependents?|child(?:ren)?|family|(?:insured|covered)\s+persons|members|lives|(?:main|primary|principal|first|second|third|joint|additional|other|another|also|each)\s+(?:insured|covered|life|person|member))\b/i;
/** "A newborn is covered free for the first 30 days after birth.", "You can add your baby within 60 days of birth.": what a plan
 * with maternity cover says of a child to come, who is nobody it covers now (TE2 on #1623). */
const A_CHILD_TO_COME = /^(?:(?:an?|your|the|any|each|every)\s+)?(?:new[\s-]?born(?:\s+(?:child(?:ren)?|bab(?:y|ies)))?|bab(?:y|ies))\s+(?:is|are|will\s+be|can\s+be|may\s+be)\b|^you\s+(?:can|may)\s+add\s+(?:your|an?|the)\s+(?:new[\s-]?born|new\s+baby|baby)\b|^we\s+(?:will\s+)?cover\s+(?:your|an?|the|any)\s+(?:new[\s-]?born|new\s+baby|baby)\b/i;
const namesFamily = (l: string) => FAMILY_TOO.test(l) && !(A_CHILD_TO_COME.test(l) && !FAMILY_TOO.test(l.replace(/\b(?:new[\s-]?born\s+child(?:ren)?|bab(?:y|ies)|new[\s-]?borns?)\b/gi, " ")));
/** "Insured person: Theo Vance" and "Insured person: Anya Vance", one under the other and nobody named anywhere else: the paper's own
 * list of everyone it covers, so what stands under it is the whole policy's (TE2 rounds 204 and 205). */
function allInOneList(lines: readonly string[], above: string): boolean {
  const full = lines.filter(Boolean), first = full.findIndex((l) => ONE_PERSON.test(l)), last = full.length - 1 - [...full].reverse().findIndex((l) => ONE_PERSON.test(l));
  const list = full.slice(first, last + 1), names = list.map((l) => THE_INSURED.exec(l)?.[1].toLowerCase());
  return list.length > 1 && full[last] === above && names.every((n) => n && !/\band\b/.test(n)) && new Set(names).size === names.length && new Set(list.map((l) => l.split(":")[0].toLowerCase().trim())).size === 1
    && !full.some((l, i) => (i < first || i > last) && namesFamily(l));
}
function forOnePerson(lines: readonly string[], above: string): boolean {
  if (!ONE_PERSON.test(above)) return false;
  if (allInOneList(lines, above)) return false;
  const name = THE_INSURED.exec(above)?.[1].toLowerCase();
  return !name || /\band\b/.test(name) || lines.some((l) => namesFamily(l) || (ONE_PERSON.test(l) && THE_INSURED.exec(l)?.[1].toLowerCase() !== name));
}
/** The policy's own particulars: headings printed above the first of these are its title, however many lines it takes. */
const PARTICULARS = /^(?:policy|certificate|contract|membership)\s*(?:no\.?|number|holder|owner)\b|^(?:policy\s?holder|insured|life\s+(?:assured|insured)|proposer)\b[^:]{0,20}:/i;
/** Any other printed date before the start may be the policy's real first day. A birth date is not, nor an issue date shortly
 * before it. */
const ANY_DATE = new RegExp(String.raw`(?<!\d)${DATE}(?!\d)`, "gi");
const NEAR = 60;
const startedBefore = (lines: readonly string[], start: number) => lines.some((l) => !/\bbirth\b|\bborn\b|\bd\.?o\.?b\b/i.test(l) && [...l.matchAll(ANY_DATE)].some((m) => { const d = cleanDate(m[0]); return d == null || (d < start && !(d >= start - NEAR && /\bissued?\b|\bdated?\b|\bprinted\b|\bsigned\b|\bproposal\b|\bapplication\b/i.test(l))); }));
const cleanDate = (d: string) => dayOf(d.replace(/(\d)(?:st|nd|rd|th)/, "$1"));

export type NewPolicyWait = { said: string; from: number; until: number; scope: string };

/** The waiting period a document prints from its own start, or null. `text`: every page. `start`: its printed start. */
export function newPolicyWait(text: string, start: number | null): NewPolicyWait | null {
  text = withoutOthersPolicy(text);
  if (start == null || CAME_BEFORE.test(text) || RIDER.test(text)) return null;
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  if (startedBefore(lines, start)) return null;
  const said = lines.flatMap((l, i) => (/waiting[\s-]+period|\bwaived\b|\bwaiting\s*$/i.test(l) ? [i] : []));
  if (said.length !== 1) return null;
  // The nearest heading above it, past the document's own title lines, must be one of the whole policy's.
  const head = lines.slice(0, said[0]).map((l, i) => [bareHeading(l), i] as const).filter(([l]) => isHeading(l)).pop();
  const particulars = lines.slice(0, said[0]).findIndex((l) => PARTICULARS.test(l));
  if (head && head[1] > 2 && head[1] > particulars && !OWN_HEAD.test(head[0])) return null;
  if (forOnePerson(lines, lines.slice(0, said[0]).filter(Boolean).pop() ?? "")) return null;
  const line = lines[said[0]], next = lines[said[0] + 1] ?? "";
  // A line that runs on may carry its exception on the next one.
  if (!/[.!]$/.test(line) && /^(?:[a-z(,;&*]|except|unless|provided|if|this|it|does|but|and|or)\b|^[(,;&*]/i.test(next) && !/^[A-Z][\w /-]{1,30}:/.test(next)) return null;
  // The sentence after it may too: "This does not apply to accidents."
  if (/^(?:this|it|the\s+waiting|except|however|accidents?|no\s+wait\w*|unless|provided|does)\b/i.test(next)) return null;
  const flat = line.replace(/[.!]$/, "");
  for (const s of SHAPES) {
    const m = s.re.exec(flat);
    if (!m) continue;
    const scope = m[s.scope].trim().replace(/^(?:any|all)\s+/i, (x) => x.toLowerCase()), n = Number(m[s.days]), unit = m[s.days + 1].toLowerCase().replace(/s$/, "");
    if (!n || SCOPE_VETO.test(scope)) return null;
    const until = unit === "day" ? start + n : (() => { const d = new Date(start * 86_400_000); d.setUTCMonth(d.getUTCMonth() + n); return Math.floor(d.getTime() / 86_400_000); })();
    return { said: flat.replace(/^(?:(?:a|the)\s+)?waiting\s+period\s*[:\-–]?\s*(?:of\s+)?/i, ""), from: start, until, scope };
  }
  return null;
}

/** The same said as a sentence: "No benefit is paid for an illness found before 10/03/2027.", "We do not pay for any illness
 * found in the first 90 days." (TE2 round 185 #1: a critical illness plan 16 days old said Covered and nothing of it). The
 * days run from the policy's start only when it is plainly not a stay's or a claim's first days, so a fortnight at least. */
const WHAT = String.raw`(?:an?\s+|any\s+|all\s+)?([a-z][a-z ,/&-]{2,60}?)`;
const FOUND = String.raw`(?:\s+(?:that\s+(?:is|are)\s+|which\s+(?:is|are)\s+)?(?:found|diagnosed|first\s+diagnosed|that\s+(?:starts?|begins?)))?`;
const NONE = String.raw`(?:no\s+(?:benefits?|claims?|payments?)\s+(?:is|are|will\s+be)\s+(?:paid|payable|made)|no\s+(?:payments?|benefits?|cover)|we\s+(?:do|will)\s+not\s+(?:pay(?:\s+(?:an?|any)\s+(?:claims?|benefits?))?|cover)|you\s+are\s+not\s+covered|there\s+is\s+no\s+cover)`;
const FIRST = String.raw`(?:in|during|within|for)\s+the\s+first\s+${LENGTH}(?:\s+(?:${START}|of\s+(?:the|this|your)\s+(?:policy|cover|plan)))?`;
/** "diagnosed within 90 days of the start date": the start is named, so any length is the policy's first days. */
const WITHIN_START = String.raw`(?:in|during|within)\s+${LENGTH}\s+${START}`;
const SAID_AS_SENTENCE: { re: RegExp; dated: boolean; scope: number }[] = [
  { re: new RegExp(String.raw`^${NONE}\s+for\s+${WHAT}${FOUND}\s+(before|until)\s+(${DATE})$`, "i"), dated: true, scope: 1 },
  { re: new RegExp(String.raw`^${WHAT}\s+(?:is|are)\s+not\s+covered\s+(before|until)\s+(${DATE})$`, "i"), dated: true, scope: 1 },
  { re: new RegExp(String.raw`^${NONE}\s+for\s+${WHAT}${FOUND}\s+${FIRST}$`, "i"), dated: false, scope: 1 },
  { re: new RegExp(String.raw`^${NONE}\s+for\s+${WHAT}${FOUND}\s+${WITHIN_START}$`, "i"), dated: false, scope: 1 },
  { re: new RegExp(String.raw`^cover(?:age)?\s+for\s+${WHAT}\s+(starts|begins|will\s+start|will\s+begin)\s+on\s+(${DATE})$`, "i"), dated: true, scope: 1 },
  { re: new RegExp(String.raw`^we\s+(?:do|will)\s+not\s+cover\s+${WHAT}${FOUND}\s+${FIRST}$`, "i"), dated: false, scope: 1 },
  { re: new RegExp(String.raw`^${WHAT}\s+(?:is|are)\s+not\s+covered\s+${FIRST}$`, "i"), dated: false, scope: 1 },
  // "Maternity benefits start after 10 months of cover." (TE2 round 204 #3).
  { re: new RegExp(String.raw`^((?:maternity|pregnancy|childbirth)(?:\s+(?:and|or)\s+(?:maternity|pregnancy|childbirth|delivery))?)(?:\s+(?:benefits?|cover(?:age)?|claims?))?\s+(?:starts?|begins?|(?:is|are)\s+(?:only\s+)?(?:covered|payable|paid))\s+(?:only\s+)?after\s+(?:the\s+first\s+)?${LENGTH}(?:\s+(?:of\s+(?:continuous\s+|unbroken\s+)?(?:cover(?:age)?|insurance)|${START}))?$`, "i"), dated: false, scope: 1 },
];
/** Care of a pregnancy is the hospital plan's: said on that card, and not on a child's. */
const MATERNITY = /^(?:(?:maternity|pregnancy|childbirth)(?:\s+(?:and|or)\s+(?:maternity|pregnancy|childbirth|delivery))?)$/i;
/** A life or funeral plan that pays back premiums instead of its benefit at first: "In the first 2 years we return the premiums you
 * paid instead of the funeral benefit.", "If you die in the first year, we only refund the premiums paid." (TE2 round 201 #3). */
const FIRST_YEARS = String.raw`(?:in|during|within)\s+the\s+first\s+(?:(\d{1,2}|two|three)\s+(months?|years?)|(year))(?:\s+of\s+(?:the|this|your)\s+(?:policy|cover|plan))?`;
const PAY_BACK = String.raw`we\s+(?:will\s+)?(?:only\s+)?(?:return|refund|pay\s+back|give\s+back)\s+(?:only\s+)?(?:all\s+)?(?:the\s+|your\s+)?premiums?(?:\s+(?:that\s+)?(?:you\s+)?(?:have\s+)?(?:been\s+)?paid)?`;
const INSTEAD = String.raw`(?:\s*,?\s+(?:instead\s+of|and\s+not|rather\s+than)\s+(?:the|any|your)\s+(?:(?:funeral|death|full|life|main|burial)\s+)*(?:benefits?|cover|sum\s+(?:assured|insured)|payment))`;
const PREMIUMS_BACK = [new RegExp(`^${FIRST_YEARS},?\\s+${PAY_BACK}${INSTEAD}$`, "i"),
  new RegExp(String.raw`^(?:if|for)\s+(?:death|you\s+die|the\s+(?:insured|life\s+assured|life\s+insured)(?:\s+person)?\s+dies)(?:\s+(?:happens|occurs))?(?:\s+(?:from|of|by)\s+(?:an\s+illness|illness|natural\s+causes|any\s+cause\s+other\s+than\s+an\s+accident))?\s+${FIRST_YEARS},?\s+${PAY_BACK}${INSTEAD}?$`, "i")];
function premiumsBack(flat: string): number | null {
  const m = PREMIUMS_BACK.map((re) => re.exec(flat)).find(Boolean);
  if (!m) return null;
  const n = m[3] ? 1 : /^two$/i.test(m[1]) ? 2 : /^three$/i.test(m[1]) ? 3 : Number(m[1]);
  const months = m[3] || /^y/i.test(m[2]) ? n * 12 : n;
  return months >= 1 && months <= 60 ? months : null;
}
/** "Waiting period: no payment for cancer found in the first 90 days." (TE2 round 199 #3): the label, then the sentence. */
const WAIT_LABEL = /^waiting\s+period\s*[:\-–]\s*(?=\p{L})/iu;
/** "Waiting period: 90 days from the start date", naming no benefit: only for a document with one kind of cover. */
const UNNAMED = new RegExp(String.raw`^waiting\s+period\s*[:\-–]?\s*(?:of\s+)?${LENGTH}\s+${START}$`, "i");
/** A sentence that bounds or takes back the one before it. */
const BOUNDS_IT = /^(?:this|it|the\s+waiting|except|however|but|accidents?|no\s+wait\w*|unless|provided|does)\b/i;

export type PrintedWait = { said: string; until: number; /** "" when the line names no benefit. */ scope: string; sentence: boolean; /** What the line above is about, for a line that names no benefit. */ under: string };
/** Anywhere on the document, a line that takes a wait back or bounds it (Critic). */
const TAKES_BACK = /^(?:except|unless|however|but|provided)\b|\b(?:do(?:es)?|shall|will)\s+not\s+apply\b|\bnot\s+applicable\s+(?:to|for|if|when)\b|\b(?:covered|cover\s+(?:starts|begins))\s+(?:from|on)\s+(?:the\s+)?(?:day\s+(?:one|1)|first\s+day|start)\b|\bfrom\s+day\s+(?:one|1)\b|\bimmediate(?:ly)?\s+cover/i;
/** The line above says whom or what the wait is for (Critic). */
const FOR_SOME = /^(?:if|where|when|for|under|members?|persons?|people|anyone|adults?|children)\b(?!\s*:\s*\S)|\bages?\b(?!\s*:)|\baged\b|\bonly\s*:?$/i;
/** A line above that names a benefit or a condition, and not the policy's own particulars. */
const A_BENEFIT = /\b(?:benefits?|cover(?:age|ed)?|maternity|pregnan\w*|dental|optical|vision|conditions?|illness\w*|diseases?|cancer|hospital\w*|surg\w*|outpatient|specialists?|physio\w*|psych\w*|mental|hernia|cataracts?|joints?|treatments?|therapy|screening|accident\w*|death|disab\w*|cash|allowance)\b/i;
const PARTICULAR = /\b(?:date|start|end|number|insured|assured|premium)\b/i;

/** The commonest exception, a whole sentence about accidents and nothing else, right after the wait: quoted with it, so the
 * card tells the whole of it (TE2 on #1552). Any other wording of an exception still says nothing. */
const ACCIDENTS = String.raw`(?:accidents?|accidental\s+injur(?:y|ies)|injur(?:y|ies)\s+(?:caused\s+by|from|due\s+to)\s+(?:an\s+)?accidents?)`;
const BUT_ACCIDENTS = new RegExp(String.raw`^(?:(?:(?:this|the)\s+)?(?:waiting\s+period|exclusion|limit|rule)\s+does\s+not\s+apply\s+to\s+${ACCIDENTS}|this\s+does\s+not\s+apply\s+to\s+${ACCIDENTS}|${ACCIDENTS}\s+(?:is|are)\s+covered\s+(?:immediately|from\s+(?:day\s+(?:one|1)|the\s+(?:first\s+day|start(?:\s+date)?)))|(?:there\s+is\s+)?no\s+waiting\s+period\s+(?:applies\s+)?(?:for|to)\s+${ACCIDENTS}|except\s+for\s+${ACCIDENTS})[.!]?$`, "i");
const EXCEPT_ACCIDENTS = new RegExp(String.raw`^([ \t]*waiting[ \t]+period[^\n.]*?)(,?[ \t]+)(except(?:ing)?[ \t]+for[ \t]+${ACCIDENTS})[.!]?[ \t]*$`, "gim");

/** Each whole line of the document that prints what is not paid yet, read as strictly as newPolicyWait; empty when any other
 * line about a waiting period is not understood. */
export function printedWaits(text: string, start: number | null): PrintedWait[] {
  // "30 days from the start date, except for accidents.": the exception on the wait's own line.
  let inline = "";
  text = withoutOthersPolicy(text).replace(EXCEPT_ACCIDENTS, (_, a: string, gap: string, b: string) => { inline ||= gap.includes(",") ? ", " : " "; return `${a}.\n${b}.`; });
  const lines = text.split("\n").flatMap((l) => { const [, a, b] = /^(.*?[.!])\s+([^.!]+[.!]?)$/.exec(l.trim()) ?? []; return b && BUT_ACCIDENTS.test(b.replace(/\s+/g, " ")) ? [a, b] : [l]; });
  const at = lines.flatMap((l, i) => (BUT_ACCIDENTS.test(l.replace(/\s+/g, " ").trim()) ? [i] : []));
  if (at.length !== 1) return plainWaits(text, start);
  // "Accidents are covered immediately / if you tell us within 30 days." goes on (Critic).
  if (/^\s*[a-z(,;*]/.test(lines[at[0] + 1] ?? "") || /^\s*(?:if|provided|only|unless|when|however|but)\b/i.test(lines[at[0] + 1] ?? "")) return [];
  // Read without the sentence: exactly one wait on the document, and it stands right before the sentence.
  const waits = plainWaits(lines.filter((_, i) => i !== at[0]).join("\n"), start), before = lines.slice(0, at[0]).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).pop() ?? "";
  if (waits.length !== 1 || !before.replace(/[.!]$/, "").endsWith(waits[0].said)) return [];
  if (inline) return [{ ...waits[0], said: `${waits[0].said}${inline}${lines[at[0]].replace(/\s+/g, " ").trim().replace(/[.!]$/, "")}` }];
  return [{ ...waits[0], said: `${waits[0].said}. ${lines[at[0]].replace(/\s+/g, " ").trim().replace(/[.!]$/, "")}` }];
}
function plainWaits(text: string, start: number | null): PrintedWait[] {
  // "Not covered in the first 30 days" is no "covered in 2019".
  if (start == null || CAME_BEFORE.test(text.replace(/\bnot\s+covered\s+in\s+the\s+first\b/gi, "not covered during the first").replace(/\bafter\s+\d{1,3}\s+(?:days|months)\s+of\s+continuous\s+cover(?:age)?\b/gi, "after a time")) || RIDER.test(text)) return [];
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  if (startedBefore(lines, start) || lines.some((l) => TAKES_BACK.test(l))) return [];
  const after = (n: number, unit: string) => { if (/^d/i.test(unit)) return start + n; const d = new Date(start * 86_400_000); d.setUTCMonth(d.getUTCMonth() + n); return Math.floor(d.getTime() / 86_400_000); };
  const particulars = lines.findIndex((l) => PARTICULARS.test(l));
  const out: PrintedWait[] = [];
  for (const [i, line] of lines.entries()) {
    const flat = line.replace(/[.!]$/, ""), next = lines[i + 1] ?? "";
    let found: PrintedWait | null = null;
    for (const s of SAID_AS_SENTENCE) {
      const m = s.re.exec(flat.replace(WAIT_LABEL, ""));
      if (!m) continue;
      const scope = m[s.scope].trim();
      if (SCOPE_VETO.test(scope)) break;
      if (s.dated) { const day = cleanDate(m[3]); if (day != null) found = { said: flat, until: /^until$/i.test(m[2]) ? day : day - 1, scope, sentence: true, under: "" }; }
      else if (Number(m[2]) >= (/^d/i.test(m[3]) ? 14 : 1)) found = { said: flat, until: after(Number(m[2]), m[3]), scope, sentence: true, under: "" };
      break;
    }
    const back = found ? null : premiumsBack(flat);
    // What is paid after an accident, said next, is quoted with it.
    if (back) found = { said: /\baccident/i.test(next) && /[.!]$/.test(line) && /[.!]$/.test(next) && next.length <= 160 ? `${flat}. ${next.replace(/[.!]$/, "")}` : flat, until: after(back, "months"), scope: "death", sentence: true, under: "" };
    const unnamed = found ? null : UNNAMED.exec(flat);
    if (unnamed && Number(unnamed[1])) found = { said: flat.replace(/^waiting\s+period\s*[:\-–]?\s*(?:of\s+)?/i, ""), until: after(Number(unnamed[1]), unnamed[2]), scope: "", sentence: false, under: (lines.slice(0, i).filter(Boolean).pop() ?? "").replace(/^.*[.!]$/, "").split(/[:\t]|\s(?=[A-Z]{0,3}\$|\d)/)[0] };
    if (!found) {
      // Any other word of a wait, but its own heading, may change what the lines read say.
      if (/waiting[\s-]+period|\bwaived\b|\bwaiting\s*$/i.test(line) && !/^waiting\s+periods?\s*:?$/i.test(line)) return [];
      continue;
    }
    const above = lines.slice(0, i), head = above.map((l, k) => [bareHeading(l), k] as const).filter(([l, k]) => isHeading(l) && !SAID_AS_SENTENCE.some((s) => s.re.test(above[k].replace(/[.!]$/, "")))).pop();
    if (head && head[1] > 2 && head[1] > particulars && !OWN_HEAD.test(head[0])) return [];
    const right = above.filter(Boolean).pop() ?? "";
    if (forOnePerson(lines, right) || FOR_SOME.test(right) || (BOUNDS_IT.test(next) && !(back && found.said !== flat))) return [];
    if (!/[.!]$/.test(line) && /^(?:[a-z(,;&*]|except|unless|provided|if|and|or)\b|^[(,;&*]/i.test(next) && !/^[A-Z][\w /-]{1,30}:/.test(next) && !/^[A-Z]/.test(next)) return [];
    out.push(found);
  }
  return out;
}

const ILLNESS = /^(?:any |all )?(?:illness(?:es)?|sickness(?:es)?|diseases?|medical conditions?|non-accidental (?:illness|claims?))$/i;
const ILLNESS_TILES = new Set(["Hospitalisation", "Hospital Cash", "Outpatient"]);
/** Never a disability income benefit: its waiting period is the wait of each claim. */
const WAITS_FOR_ILLNESS = new Set([...ILLNESS_TILES, "Critical Illness"]);

/** Is this the tile for a document's wait that names no benefit? Its one kind of cover, or, for a hospital plan that also
 * pays cash or clinic visits, the first of them: the wait is the whole plan's, and is said once (TE2 round 196 #2). Pure. */
export function waitsOnTile(kinds: readonly string[], category: string): boolean {
  return kinds.length === 1 ? kinds[0] === category : kinds.every((k) => ILLNESS_TILES.has(k)) && [...ILLNESS_TILES].find((k) => kinds.includes(k)) === category;
}

export type WaitDocument = { id: string; document_role: string | null; effective_date: string | null; policy_number: string | null; wait_text?: string | null };
const numberKey = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The tile's line while the wait runs: "Waiting period printed on this policy: 30 days from the start date for any illness". Only on a tile the wait
 * is about, held up by that document alone (another policy may already pay), and with no earlier paper of the same number. */
export function newPolicyWaitNote(category: string, tileDocs: readonly WaitDocument[], sameNumber: readonly WaitDocument[], today: number, /** The documents with no other kind of cover on Home. */ only: ReadonlySet<string> = new Set(), /** The person shown is a child of the household. */ child = false): string | null {
  const dated = tileDocs.filter((d) => DATING_ROLES.includes(d.document_role ?? ""));
  if (dated.length !== 1 || tileDocs.some((d) => d !== dated[0] && numberKey(d.policy_number) !== numberKey(dated[0].policy_number))) return null;
  const doc = dated[0], start = dayOf(doc.effective_date), key = numberKey(doc.policy_number);
  const wait = doc.wait_text ? newPolicyWait(doc.wait_text, start) : null;
  if (start == null || start > today) return null;
  if (key && sameNumber.some((o) => o.id !== doc.id && numberKey(o.policy_number) === key && (dayOf(o.effective_date) ?? start) < start)) return null;
  if (!wait) {
    // The sentence before the plain period: it says what is not paid, and until when.
    if (category === "Disability Income") return null;
    const single = only.has(doc.id) && WAITS_FOR_ILLNESS.has(category);
    const about = doc.wait_text ? printedWaits(doc.wait_text, start).filter((w) => w.until >= today && (!w.scope ? single && (OWN_HEAD.test(w.under) || PARTICULAR.test(w.under) || !A_BENEFIT.test(w.under) || namedCover(w.under) === category) : MATERNITY.test(w.scope) ? category === "Hospitalisation" && !child : ILLNESS.test(w.scope) ? ILLNESS_TILES.has(category) || single : (/^cancer$/i.test(w.scope) && category === "Critical Illness") || namedCover(w.scope) === category)) : [];
    // Each sentence still running: "cancer, 90 days" is not said without "critical illness, 30 days". Two periods that name nothing say nothing.
    const sentences = [...new Set(about.filter((w) => w.sentence).map((w) => w.said))], periods = [...new Set(about.map((w) => w.said))];
    return sentences.length ? `Printed on this policy: ${sentences.join(". ")}` : periods.length === 1 ? `Waiting period printed on this policy: ${periods[0]}` : null;
  }
  if (wait.until < today) return null;
  if (ILLNESS.test(wait.scope) ? !ILLNESS_TILES.has(category) : namedCover(wait.scope) !== category) return null;
  return `Waiting period printed on this policy: ${wait.said}`;
}
