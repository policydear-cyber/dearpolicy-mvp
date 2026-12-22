/** The note on what a total leaves out, one item per sentence so each left-out policy and its reason can be read on its
 * own (Live tester, 14 Dec: one dense block of long plan names). Every word of the server's note is kept, in order: the
 * names a sentence leaves out are only drawn bold. */
export function noteParts(note: string): { lead: string; names: string; rest: string }[] {
  return note.split(/(?<=\.)\s+(?=(?:The total|It also|The premiums? for)\b)/).map((sentence) => {
    const m = /^((?:The total (?:also )?|It also )leaves out )(.+?)(: .*)$/s.exec(sentence);
    return m ? { lead: m[1], names: m[2], rest: m[3] } : { lead: sentence, names: "", rest: "" };
  });
}
/** With no total shown, a part never points at one: "The total leaves out X: why" is drawn as "X: why" (Critic #1148). */
export function partsWithoutTotal(parts: { lead: string; names: string; rest: string }[]) {
  return parts.map((x) => x.names && /^(?:The total (?:also )?|It also )leaves out $/.test(x.lead) ? { lead: "", names: x.names, rest: x.rest } : x);
}
