import { lapseWarningLine } from "@/lib/policies/lapse-notice-line";
import { lapseWarningsFor, lapseWarningTitle, maybeSameInsurer, type LapseWarningDoc } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { payAsksFor, type PayAskDoc } from "@/lib/policies/pay-asks";

type Item = { policy_number?: string | null; insurer?: string | null };
type Holder = { id: string; display_name?: string; premiums: { items: readonly Item[] } };

/** Whose block on Premiums says each warning: a notice reaches everyone on its policy, so it is said once, with the person
 * the policy's premium is counted for, else the first it reached. The same notice uploaded twice is one line. Pure. */
export function placeLapses(people: readonly Holder[], found: readonly (readonly (LapseWarningDoc | PayAskDoc)[])[]): string[][] {
  const pays = (p: Holder, w: LapseWarningDoc | PayAskDoc) => { const n = normalizedIdentifier(w.policy_number); return !!n && n.length >= 5 && p.premiums.items.some((i) => normalizedIdentifier(i.policy_number) === n && maybeSameInsurer(i.insurer, w.insurer)); };
  // One letter can say both: the day it tries again, and the day the policy lapses (TE2 round 214 #1).
  const key = (w: LapseWarningDoc | PayAskDoc) => `${"line" in w ? "ask" : "lapse"}|${w.id}`;
  const out = people.map(() => new Set<string>());
  for (const w of new Map(found.flat().map((x) => [key(x), x])).values()) {
    const reached = people.flatMap((_, i) => (found[i].some((x) => key(x) === key(w)) ? [i] : []));
    const at = reached.find((i) => pays(people[i], w)) ?? reached[0];
    // Their own copy of the warning: it carries the name their policy is on file under (Critic).
    const own = found[at].find((x) => key(x) === key(w))!;
    out[at].add("line" in own ? own.line : lapseWarningLine(lapseWarningTitle(own), own.lapsesOn));
  }
  return out.map((s) => [...s]);
}

/** Premiums says what Home says of a premium not received: someone who opens Premiums to pay it saw only the monthly figure
 * (TE2 round 174 #2). The same warnings as Home's (lapse-warning.ts), never an amount. */
export async function withPremiumLapses<P extends Holder>(accountId: string, people: P[], today: number): Promise<(P & { lapses?: string[] })[]> {
  const placed = placeLapses(people, await Promise.all(people.map(async (p) => [
    ...await lapseWarningsFor(accountId, p.id, today).catch(() => []),
    // A payment or an instalment a letter asks for by a day, as Home says it (TE2 round 180 #1).
    ...await payAsksFor(accountId, { id: p.id, name: p.display_name ?? "" }, today).catch(() => [])])));
  return people.map((p, i) => (placed[i].length ? { ...p, lapses: placed[i] } : p));
}
