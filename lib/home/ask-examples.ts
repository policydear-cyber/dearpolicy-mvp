/** Home's example questions under Ask DearPolicy. Worded for the person Home is showing: in the first person only when
 * that person is the one asking (the household owner on their own Home); for anyone else, by name, so a tap asks about
 * the person on screen and the chat never reads "I" as somebody else (new-household score round 20: on a parent's
 * Home, "What can I claim for a broken arm?" was answered for the owner). With no person shown, the first-person three. */
export function askExamples(name: string | null | undefined, viewerIsPerson: boolean): string[] {
  const who = (name ?? "").trim();
  if (!who || viewerIsPerson) return ["What can I claim for a broken arm?", "Am I covered if I'm hospitalised overseas?", "What do I do after a car accident?"];
  return [`What can ${who} claim for a broken arm?`, `Is ${who} covered if hospitalised overseas?`, `What should ${who} do after a car accident?`];
}
