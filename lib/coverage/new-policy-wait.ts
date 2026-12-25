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
export const WAIT_SQL = String.raw`\mwaiting[[:space:]-]+period|\mwaived\M`;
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
  if (start == null || CAME_BEFORE.test(text) || RIDER.test(text)) return null;
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  if (startedBefore(lines, start)) return null;
  const said = lines.flatMap((l, i) => (/waiting[\s-]+period|\bwaived\b|\bwaiting\s*$/i.test(l) ? [i] : []));
  if (said.length !== 1) return null;
  // The nearest heading above it, past the document's own title lines, must be one of the whole policy's.
  const head = lines.slice(0, said[0]).map((l, i) => [bareHeading(l), i] as const).filter(([l]) => isHeading(l)).pop();
  const particulars = lines.slice(0, said[0]).findIndex((l) => PARTICULARS.test(l));
  if (head && head[1] > 2 && head[1] > particulars && !OWN_HEAD.test(head[0])) return null;
  if (ONE_PERSON.test(lines.slice(0, said[0]).filter(Boolean).pop() ?? "")) return null;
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

const ILLNESS = /^(?:any |all )?(?:illness(?:es)?|sickness(?:es)?|diseases?|medical conditions?|non-accidental (?:illness|claims?))$/i;
const ILLNESS_TILES = new Set(["Hospitalisation", "Hospital Cash", "Outpatient"]);

export type WaitDocument = { id: string; document_role: string | null; effective_date: string | null; policy_number: string | null; wait_text?: string | null };
const numberKey = (n: string | null) => (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** The tile's line while the wait runs: "Waiting period printed on this policy: 30 days from the start date for any illness". Only on a tile the wait
 * is about, held up by that document alone (another policy may already pay), and with no earlier paper of the same number. */
export function newPolicyWaitNote(category: string, tileDocs: readonly WaitDocument[], sameNumber: readonly WaitDocument[], today: number): string | null {
  const dated = tileDocs.filter((d) => DATING_ROLES.includes(d.document_role ?? ""));
  if (dated.length !== 1 || tileDocs.some((d) => d !== dated[0] && numberKey(d.policy_number) !== numberKey(dated[0].policy_number))) return null;
  const doc = dated[0], start = dayOf(doc.effective_date), key = numberKey(doc.policy_number);
  const wait = doc.wait_text ? newPolicyWait(doc.wait_text, start) : null;
  if (!wait || wait.from > today || wait.until < today) return null;
  if (key && sameNumber.some((o) => o.id !== doc.id && numberKey(o.policy_number) === key && (dayOf(o.effective_date) ?? wait.from) < wait.from)) return null;
  if (ILLNESS.test(wait.scope) ? !ILLNESS_TILES.has(category) : namedCover(wait.scope) !== category) return null;
  return `Waiting period printed on this policy: ${wait.said}`;
}
