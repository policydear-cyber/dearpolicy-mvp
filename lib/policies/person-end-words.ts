// Pure: no imports, so Home and Life stages (client components) can use it (as ended-card-line.ts).
/** One person's cover on a policy that goes on for others: the insurer's letter says that child's or spouse's cover ends or
 * has ended (TE2 round 156 #1, #2: "Cover for Kiran Rao under this policy ends on 31/03/2027. Cover for your other
 * dependants continues."; Kiran's Home and Life stages were the same as the younger child's). */
export type PersonEnd = {
  /** Whose cover the letter ends, as Home names them. */ name: string;
  on: string; onText: string; passed: boolean;
  /** The letter dates the leaving of a job, not the end itself. */
  dayNotPrinted?: true;
  /** The last day to take up a personal plan instead, as the letter gives it; only while that day has not passed. */
  convertByText?: string;
  /** The policy's own paper ends it on a birthday, not a letter (own-days.ts, TE2 round 199 #1). */
  byAge?: { sentence: string; age: number };
};
/** A birthday the paper names that has already passed. */
export type PastBirthday = { sentence: string; age: number; name: string; onText: string };
export const pastBirthdayLine = (b: PastBirthday): string => `Also printed: “${b.sentence}” ${b.name} turned ${b.age} on ${b.onText}.`;

const ended = (e: PersonEnd) => (e.dayNotPrinted ? "has ended" : `ended on ${e.onText}`);
/** Under the policy on Home and Life stages. "ends then" when the line above already gives that date. */
export function personEndLine(e: PersonEnd, endsOn: string | null): string {
  if (e.byAge) return `Also printed: “${e.byAge.sentence}” ${e.name} turns ${e.byAge.age} ${endsOn === e.on ? "then" : `on ${e.onText}`}.`;
  const plan = e.convertByText ? ` The last day to change to a personal plan is ${e.convertByText}.` : "";
  if (e.passed) return `The insurer’s letter says ${e.name}’s cover on this policy ${ended(e)}, so it isn’t shown as current cover.${plan}`;
  return `The insurer’s letter says ${e.name}’s cover on this policy ends ${endsOn === e.on ? "then" : `on ${e.onText}`}.${plan}`;
}
/** Life stages names a policy it leaves out: this person's cover ended, not the policy. */
export function personEndNotShown(policy: string, e: PersonEnd): string {
  return `Not shown: ${policy}. The insurer’s letter says ${e.name}’s cover on it ${ended(e)}.${e.convertByText ? ` The last day to change to a personal plan is ${e.convertByText}.` : ""}`;
}
