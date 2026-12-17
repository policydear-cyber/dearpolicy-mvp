/** A premium answer that shows some of a person's premiums and leaves out others the documents print: the left-out plans
 * are named in one note, so a printed premium is never silently missing (live 17 Dec, recheck-17dec-1044 and -1047: "What
 * do we pay in premiums each month?" twice showed AIA and READYBUILDER 10 cards for one spouse and nothing at all for her
 * two Prudential plans, whose schedules print premiums with no frequency). The model chooses the cards; the server only
 * names what it left out. Never a figure in the note: a plan name's numbers are taken out (coverDisplayName). */
import { type ChatRow, coverDisplayName } from "@/lib/benefit-table/chat";
import { NOT_STARTED } from "./current-premium";

export const PREMIUMS_NOT_SHOWN_ID = "premiums-not-shown";

const andList = (items: string[]) => items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

/** For each person with a premium card, the plans of theirs with a current printed premium row and no premium card. */
/** Words that name a plan: four letters or more, no digit, not a word any plan may have. */
const GENERIC = /^(?:plan|plans|policy|policies|premium|premiums|regular|single|cover|coverage|insurance|assurance|protection|protector|benefit|benefits|series|edition|life|health|basic|term|group|the|and|with|for|your)$/i;
const planWords = (name: string) => (name.toLowerCase().match(/\p{L}[\p{L}]{3,}/gu) ?? []).filter((w) => !GENERIC.test(w));
/** A plan name as shown: a bracket whose number was taken out with nothing named left ("(7th Series)") goes whole; a code
 * glued to letters ("(EJ7)") stays (live 17 Dec, recheck-17dec-1052: "PruFlexiCash Protection Plus ( Series) (EJ7)"). */
function shownName(raw: string): string {
  const cleaned = raw.replace(/\(([^()]*)\)/g, (all, inner: string) => /\d/.test(inner) && !/^\s*[\p{L}]+\d+\s*$/u.test(inner) ? " " : all);
  return coverDisplayName(cleaned).replace(/\(\s*\)/g, " ").replace(/\s+/g, " ").trim();
}

/** `said`: the answer's own words. A plan they already name by a word of its own is not named again, nor one sharing such a
 * word with a carded plan of the same person ("ReadyBuilder Regular Premium" beside the "READYBUILDER 10" card; live 17 Dec,
 * recheck-17dec-1052). */
export function premiumsNotShown(rows: readonly ChatRow[], carded: Iterable<string>, said = ""): { plan: string; person: string }[] {
  const shown = new Set(carded);
  const planOf = (r: ChatRow) => (r.product || r.cover || "").trim();
  const keyOf = (r: ChatRow) => `${r.personId}|${planOf(r).toLowerCase()}`;
  const premiums = rows.filter((r) => r.premium && !r.notInForce && !r.coverEnded && !r.benefit.includes(NOT_STARTED) && planOf(r)
    && (r.figure.kind === "printed" || r.figure.kind === "worked_out"));
  const cardedRows = premiums.filter((r) => shown.has(r.id));
  const people = new Set(cardedRows.map((r) => r.personId));
  const cardedPlans = new Set(cardedRows.map(keyOf));
  const out: { plan: string; person: string }[] = [];
  const seen = new Set<string>();
  // Each carded plan's own words, per person: an uncarded plan is the same plan only when its own words are one
  // carded plan's ("ReadyBuilder Regular Premium" and "READYBUILDER 10"); one shared brand word never is ("Singlife Flexi
  // Life" beside a "Singlife Shield" card; TE2 #1055).
  const cardedWords = new Map<string, { words: Set<string>; codes: Set<string> }[]>();
  // The same words, not fewer ("Hospital Cash" beside a "Hospital Cash Plus" card is another plan), and no code or number of
  // its own the card lacks ("PruLink PW7" beside "PruLink PW9", "Orion Saver 10" beside "Orion Saver 20"; Critic #1055).
  const codes = (name: string) => (name.toLowerCase().match(/[\p{L}\d]*\d[\p{L}\d]*/gu) ?? []);
  for (const r of cardedRows) { const name = `${r.product ?? ""} ${r.cover ?? ""}`; cardedWords.set(r.personId, [...(cardedWords.get(r.personId) ?? []), { words: new Set(planWords(name)), codes: new Set(codes(name)) }]); }
  // Named by the answer only when its own words stand in the answer's words: "monthly" or "accident" said of other
  // things never names "Monthly Critical Illness Cover" or "Accident Guard" (TE2 #1055).
  // In the order the name has them, side by side ("PruLink Enhanced Protector"; "cash for each day in hospital" never names
  // "Hospital Cash Plus").
  const saidText = ` ${planWords(said).join(" ")} `;
  for (const r of premiums) {
    if (!people.has(r.personId) || cardedPlans.has(keyOf(r)) || seen.has(keyOf(r))) continue;
    seen.add(keyOf(r));
    const own = planWords(planOf(r));
    if (own.length && (saidText.includes(` ${own.join(" ")} `) || (cardedWords.get(r.personId) ?? []).some((c) => c.words.size === new Set(own).size && own.every((w) => c.words.has(w)) && codes(planOf(r)).every((k) => c.codes.has(k))))) continue;
    const plan = shownName(planOf(r));
    if (plan) out.push({ plan, person: r.person.replace(/\s*\([^)]*\)\s*$/, "").trim() });
  }
  return out;
}

/** One sentence per person, in the order met. */
export function premiumsNotShownNote(items: readonly { plan: string; person: string }[]): string | null {
  if (!items.length) return null;
  const byPerson = new Map<string, string[]>();
  for (const { plan, person } of items) {
    const plans = byPerson.get(person) ?? [];
    if (!plans.some((p) => p.toLowerCase() === plan.toLowerCase())) plans.push(plan);
    byPerson.set(person, plans);
  }
  const parts = [...byPerson].map(([person, plans]) => `${andList(plans)} (${person})`);
  return `Premiums also printed in your documents, not shown in this answer: ${parts.join("; ")}. Ask about ${items.length > 1 ? "each" : "it"} by name to see the amount.`;
}
