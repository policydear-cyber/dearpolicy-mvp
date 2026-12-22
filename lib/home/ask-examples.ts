/** Home's example questions under Ask DearPolicy. Worded for the person Home is showing: in the first person only when
 * that person is the one asking (the household owner on their own Home); for anyone else, by name, so a tap asks about
 * the person on screen and the chat never reads "I" as somebody else (new-household score round 20: on a parent's
 * Home, "What can I claim for a broken arm?" was answered for the owner). With no person shown, the first person.
 *
 * Drawn from the kinds of cover the person holds, so an example never asks about cover they don't have (value audit,
 * 16 Dec: a household with only critical illness cover was shown a broken arm, an overseas stay and a car accident). With
 * no cover known yet, the three general ones only with no person shown; a person shown with documents but no cover card yet
 * gets one question about their cover, never a car accident for a 9-year-old (TE2 round 69 #5). At most three. */
type Ask = [me: string, them: (who: string) => string];
const BY_KIND: Record<string, Ask> = {
  "Personal Accident": ["What can I claim for a broken arm?", (w) => `What can ${w} claim for a broken arm?`],
  Hospitalisation: ["Am I covered if I'm hospitalised overseas?", (w) => `Is ${w} covered if hospitalised overseas?`],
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
const GENERAL: Ask[] = [BY_KIND["Personal Accident"], BY_KIND.Hospitalisation, BY_KIND.Motor];
const ANY_COVER: Ask = ["What does my cover pay for?", (w) => `What does ${w}’s cover pay for?`];

export function askExamples(name: string | null | undefined, viewerIsPerson: boolean, kinds: string[] = []): string[] {
  const who = (name ?? "").trim();
  const held = [...new Map(kinds.map((k) => BY_KIND[k]).filter((a): a is Ask => !!a).map((a) => [a[0], a] as const)).values()];
  const asks = !kinds.length ? (who ? [ANY_COVER] : GENERAL) : held.length ? held.slice(0, 3) : [ANY_COVER];
  return asks.map(([me, them]) => (!who || viewerIsPerson ? me : them(who)));
}
