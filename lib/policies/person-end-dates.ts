import { ENDS_SOON_DAYS, dayOf, dayText, type PolicyDate } from "@/lib/policies/policy-dates";

/** One person's cover on a policy that goes on for others: the insurer's letter says that child's or spouse's cover ends or
 * has ended (TE2 round 156 #1, #2: "Cover for Kiran Rao under this policy ends on 31/03/2027. Cover for your other
 * dependants continues."; Kiran's Home and Life stages were the same as the younger child's). */
export type PersonEnd = {
  /** Whose cover the letter ends, as Home names them. */ name: string;
  on: string; onText: string; passed: boolean;
  /** The last day to take up a personal plan instead, as the letter gives it; only while that day has not passed. */
  convertByText?: string;
};
/** What the letter's reader finds for one person (lib/policies/person-cover-end.ts). */
type Ending = { memberId: string; on: string; passed: boolean; convertBy: string | null };

/** Puts the letter's date on this person's own list, and on no one else's. Pure; `ends` is keyed by the policy's document.
 * - A day that has passed takes the policy off their current cover (state "ended", with no page of the policy quoted, so
 *   nothing says the policy itself ended).
 * - A day to come is when their cover ends, unless the policy prints an earlier end of its own: then its dates stay, and
 *   the letter is only named.
 * Nothing changes on a document of several policies (which one the letter means is not sure), on a policy already ended or
 * answered for, or when two letters give two days. */
export function applyPersonEnds(dates: PolicyDate[], ends: ReadonlyMap<string, readonly Ending[]>, person: { id: string; name: string }, today: number): PolicyDate[] {
  return dates.map((p) => {
    if (p.severalPolicies || p.state === "ended" || p.state === "not_renewed") return p;
    const mine = [...new Map(p.documentIds.flatMap((id) => ends.get(id) ?? []).filter((e) => e.memberId === person.id).map((e) => [e.on, e])).values()];
    const day = mine.length === 1 ? dayOf(mine[0].on) : null;
    // A letter from before this cover began says nothing about it: the person is back on (Critic).
    if (day == null || (dayOf(p.startedOn) ?? day) > day) return p;
    const by = dayOf(mine[0].convertBy);
    // "ended on" a day is cover through it; "from" a day is not, and the reader says which. A day gone by has always passed.
    const passed = mine[0].passed || day < today;
    const personEnd: PersonEnd = { name: person.name, on: mine[0].on, onText: dayText(day), passed, ...(by != null && by >= today ? { convertByText: dayText(by) } : {}) };
    const { nextTerm: _next, lifeTerm: _life, renewsYearly: _yearly, lapsed: _lapsed, pagesOnFile: _pages, maturesOnEnd: _matures, ...own } = p;
    if (passed) return { ...own, state: "ended", personEnd, renewal: null, sooner: [] };
    const printed = p.state === "renewed" ? dayOf(p.renewal?.until ?? null) : p.state === "renewal_due" ? null : dayOf(p.nextTerm?.until ?? p.endsOn);
    if (printed != null && printed < day) return { ...p, personEnd };
    const daysLeft = day - today;
    return { ...own, state: daysLeft <= ENDS_SOON_DAYS ? "ends_soon" : "until", endsOn: mine[0].on, endsText: dayText(day), daysLeft, renewal: null,
      sooner: p.sooner.filter((s) => (dayOf(s.endsOn) ?? day) < day), personEnd };
  });
}

/** Under the policy on Home and Life stages. "ends then" when the line above already gives that date. */
export function personEndLine(e: PersonEnd, endsOn: string | null): string {
  const plan = e.convertByText ? ` The last day to change to a personal plan is ${e.convertByText}.` : "";
  if (e.passed) return `The insurer’s letter says ${e.name}’s cover on this policy ended on ${e.onText}, so it isn’t shown as current cover.${plan}`;
  return `The insurer’s letter says ${e.name}’s cover on this policy ends ${endsOn === e.on ? "then" : `on ${e.onText}`}.${plan}`;
}
/** Life stages names a policy it leaves out: this person's cover ended, not the policy. */
export function personEndNotShown(policy: string, e: PersonEnd): string {
  return `Not shown: ${policy}. The insurer’s letter says ${e.name}’s cover on it ended on ${e.onText}.${e.convertByText ? ` The last day to change to a personal plan is ${e.convertByText}.` : ""}`;
}
