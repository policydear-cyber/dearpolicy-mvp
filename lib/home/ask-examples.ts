/** Home's example questions under Ask DearPolicy. Worded for the person Home is showing: in the first person only when
 * that person is the one asking (the household owner on their own Home); for anyone else, by name, so a tap asks about
 * the person on screen and the chat never reads "I" as somebody else (new-household score round 20: on a parent's
 * Home, "What can I claim for a broken arm?" was answered for the owner). With no person shown, the first person.
 *
 * Drawn from the kinds of cover the person holds, so an example never asks about cover they don't have (value audit,
 * 16 Dec: a household with only critical illness cover was shown a broken arm, an overseas stay and a car accident). With
 * no cover known yet (documents on file whose cover Home can't place yet, such as a family floater's dependants), one
 * question about their cover: a general broken arm or car accident invites a "not found", and asked a 9-year-old about a car
 * accident (TE2 round 69 #5). At most three. */
type Ask = [me: string, them: (who: string) => string];
const BY_KIND: Record<string, Ask> = {
  // Not a broken arm: accident cover may be an extra sum on death by accident alone, which pays nothing for one (TE2 round 168 #4).
  "Personal Accident": ["What does my accident cover pay for?", (w) => `What does ${w}’s accident cover pay for?`],
  // Not "hospitalised overseas": many hospital plans cover only the home country, so a helper's, a baby's or a family
  // member abroad's example invited a "not found" (TE2 rounds 133-135 #2).
  Hospitalisation: ["What does my hospital cover pay for?", (w) => `What does ${w}’s hospital cover pay for?`],
  "Critical Illness": ["What do I get if I'm diagnosed with cancer?", (w) => `What does ${w} get if diagnosed with cancer?`],
  "Early Critical Illness": ["What do I get for an early-stage cancer?", (w) => `What does ${w} get for an early-stage cancer?`],
  Outpatient: ["Can I claim for a GP visit?", (w) => `Can ${w} claim for a GP visit?`],
  // Not a flight delay: a travel policy may not cover one, and the example would invite a "not found" (TE2 round 48 #8).
  Travel: ["What does my travel cover pay for?", (w) => `What does ${w}’s travel cover pay for?`],
  Motor: ["What do I do after a car accident?", (w) => `What should ${w} do after a car accident?`],
  // Not "life cover": death cover may come only from an accident plan (TE2 #934).
  Death: ["What does my cover pay on death?", (w) => `What does ${w}’s cover pay on death?`],
  "Total Permanent Disability": ["What do I get if I can't work again?", (w) => `What does ${w} get if unable to work again?`],
};
const ANY_COVER: Ask = ["What does my cover pay for?", (w) => `What does ${w}’s cover pay for?`];

/** Kinds never offered as an example for someone under 18 by their date of birth: a parent opening a 12-year-old's Home
 * is not helped by "What does Ethan's cover pay on death?" (TE2 round 132 #2). With no date of birth, nothing is held back. */
const NOT_FOR_A_CHILD = new Set(["Death", "Total Permanent Disability"]);

/** For someone a letter on file says has died, only what a family still asks: the death cover and the last hospital bill,
 * never "What does Omar get if diagnosed with cancer?" (TE2 round 158 #4). */
export function kindsStillAsked(kinds: string[], saidDied: boolean): string[] {
  return saidDied ? kinds.filter((k) => k === "Death" || k === "Hospitalisation") : kinds;
}

export function askExamples(name: string | null | undefined, viewerIsPerson: boolean, kinds: string[] = [], under18 = false): string[] {
  const who = (name ?? "").trim();
  const held = [...new Map(kinds.filter((k) => !(under18 && NOT_FOR_A_CHILD.has(k))).map((k) => BY_KIND[k]).filter((a): a is Ask => !!a).map((a) => [a[0], a] as const)).values()];
  const asks = held.length ? held.slice(0, 3) : [ANY_COVER];
  return asks.map(([me, them]) => (!who || viewerIsPerson ? me : them(who)));
}

/** Whose cover Home's ask box is about: "your" when the person shown is the one asking, as the examples beside it say
 * "my" (TE2 round 99 #3: "Ask about Ethan Lim Jia Le's cover" on the signed-in person's own Home). */
export function askWhose(name: string | null | undefined, viewerIsPerson: boolean): string {
  if (viewerIsPerson) return "your";
  return name ? `${name}’s` : "your family’s";
}
