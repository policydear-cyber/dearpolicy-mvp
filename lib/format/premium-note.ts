/** The note on what a total leaves out, one item per sentence so each left-out policy and its reason can be read on its
 * own (Live tester, 14 Dec: one dense block of long plan names). Every word of the server's note is kept, in order: the
 * names a sentence leaves out are only drawn bold. */
export function noteParts(note: string, elsewhere?: string | null): { lead: string; names: string; rest: string }[] {
  // The last sentence, "X: its premium is counted in Y's total." (TE2 round 82 #3), is split off as the server wrote it: its
  // names are drawn bold, and nothing else in the note is read as that sentence.
  if (elsewhere && (note === elsewhere || note.endsWith(" " + elsewhere))) {
    const m = /^(.+?)(: (?:its premium is|their premiums are) counted in .*)$/s.exec(elsewhere);
    const before = note.slice(0, note.length - elsewhere.length).trim();
    return [...(before ? noteParts(before) : []), m ? { lead: "", names: m[1], rest: m[2] } : { lead: elsewhere, names: "", rest: "" }];
  }
  return note.split(/(?<=\.)\s+(?=(?:The total|It also|The premiums? for)\b)/).map((sentence) => {
    const m = /^((?:The total (?:also )?|It also )leaves out )(.+?)(: .*)$/s.exec(sentence);
    return m ? { lead: m[1], names: m[2], rest: m[3] } : { lead: sentence, names: "", rest: "" };
  });
}
/** With no total shown, a part never points at one: "The total leaves out X: why" is drawn as "X: why" (Critic #1148). */
export function partsWithoutTotal(parts: { lead: string; names: string; rest: string }[]) {
  return parts.map((x) => x.names && /^(?:The total (?:also )?|It also )leaves out $/.test(x.lead) ? { lead: "", names: x.names, rest: x.rest } : x);
}
/** The next premium of a counted policy is said on that policy's row (lib/policies/next-premium-line.ts), so the note's
 * sentence for it is left out; the sentence after it then opens as the first one. Null when nothing else is said. */
export function noteWithoutNext(note: string | null, elsewhere?: string | null): string | null {
  if (!note) return note;
  const parts = noteParts(note, elsewhere);
  const kept = parts.filter((x) => !(x.names && /^: (?:it replaces the current premium|they replace the current premiums) from then\.$/.test(x.rest)));
  if (kept.length === parts.length) return note;
  return kept.map((x, i) => (i === 0 ? x.lead.replace(/^It also leaves out $/, "The total leaves out ") : x.lead) + x.names + x.rest).join(" ") || null;
}
