import { endedCardLine, endedKindOf } from "@/lib/policies/ended-card-line";
import type { PolicyDate } from "@/lib/policies/policy-dates";

/** Benefits lists what every document prints, also a policy that has ended or has yet to start: "S$75,000" stood there with
 * no word that the cover ran out in June or begins next February, while Home said both (TE2 round 157 #5). One line under
 * the policy's name says it, from the dates Home shows. Nothing is left out: a past policy may still be claimed on. Pure. */
type Dated = Pick<PolicyDate, "state" | "documentIds" | "endsText" | "startsText" | "noneStarted" | "openEnded" | "nextTerm" | "lapsed" | "maturesOnEnd" | "severalPolicies" | "endedPrinted">;

export function termNote(p: Dated): string | null {
  if (p.severalPolicies) return null;
  if (p.state === "ended") return p.endedPrinted ? endedCardLine(endedKindOf(p.endedPrinted)) : null;
  if (p.state === "not_renewed") return "Not renewed, so no longer in force.";
  if (p.state === "no_date") return p.lapsed ? `${p.lapsed}, as printed.` : null;
  // Another cover's date is not the policy's, and with its renewal on file the passed date alone would mislead.
  if (p.state === "renewal_due") return p.endsText && !p.openEnded && !p.nextTerm ? `Its printed ${p.maturesOnEnd ? "maturity" : "end"} date, ${p.endsText}, has passed.` : null;
  return p.startsText && p.noneStarted ? `Cover starts on ${p.startsText}.` : null;
}

/** The one line for a group of rows: only when every document of the group, for every person whose dates hold it, gives the
 * same one. A document in no one's dates, or two answers, says nothing. */
export function groupTermNote(documentIds: readonly string[], people: readonly (readonly Dated[])[]): string | null {
  const ids = [...new Set(documentIds)];
  const notes = ids.map((id) => { const held = people.flat().filter((p) => p.documentIds.includes(id)); const said = new Set(held.map(termNote)); return said.size === 1 ? [...said][0] : null; });
  return ids.length && notes[0] && notes.every((n) => n === notes[0]) ? notes[0] : null;
}
