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
export function premiumsNotShown(rows: readonly ChatRow[], carded: Iterable<string>): { plan: string; person: string }[] {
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
  for (const r of premiums) {
    if (!people.has(r.personId) || cardedPlans.has(keyOf(r)) || seen.has(keyOf(r))) continue;
    seen.add(keyOf(r));
    const plan = coverDisplayName(planOf(r));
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
