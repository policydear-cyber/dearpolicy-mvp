/**
 * The "not fully read" line (lib/policies/not-fully-read.ts) ends with the owner's step: "Documents shows which and what
 * to do." An invited member can look but not act, so on their screens the step names who acts instead (new-household
 * score round 8). Pure, so client pages can use it without the server module.
 */
const STEPS: [RegExp, string][] = [
  [/Documents shows which and what to do\./g, "The household owner can see which and what to do on Documents."],
  [/Documents shows which\./g, "The household owner can see which on Documents."],
];

export function stepForMember(text: string): string {
  return STEPS.reduce((t, [from, to]) => t.replace(from, to), text);
}

/** The line where an "Open Documents" link follows it: the owner's "Documents shows which…" only repeats the link, so it is
 * dropped; a member still gets who acts (TE2 round 30 #9). */
export function stepBesideLink(text: string, canManage: boolean): string {
  return canManage ? text.replace(/ ?Documents shows which(?: and what to do)?\./g, "").trim() : stepForMember(text);
}
