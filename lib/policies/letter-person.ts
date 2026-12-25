/**
 * Whether a letter prints another person as its insured ("Insured person: Omar Aziz"). A letter filed under one person, or
 * found by a policy number two people share, is then not about this one's cover or premium (Critic on #1499). "Dear X" is
 * no such line: it is often the policy's owner. Pure.
 */
const LABEL = String.raw`(?:(?:policyholder|policy\s+owner|proposer)\s*(?:\/|&|and)\s*)?(?:(?:name\s+of\s+(?:the\s+)?)?(?:insured(?:\s+(?:person|member))?|person\s+insured|life\s+(?:assured|insured))(?:['’]s)?(?:\s+name)?)(?:\s*(?:\/|&|and)\s*(?:policyholder|policy\s+owner|proposer))?`;
const INSURED_ROW = new RegExp(String.raw`^${LABEL}\s*[:\t]\s*(.+?)\.?$`, "iu"), LABEL_ALONE = new RegExp(String.raw`^${LABEL}\s*:?$`, "iu");
/** A printed name's words, without a title or an ID after it ("Noor Aziz (S****567A)"). A figure is no name ("Insured: S$100,000"). */
const nameWords = (n: string) => {
  const bare = n.replace(/\s*[([][^)\]]*[\d*][^)\]]*[)\]]?\s*$/u, "").replace(/\s+[^\s]*[\d*][^\s]*$/u, "");
  return /\d/.test(bare) ? [] : bare.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !/^(?:mr|mrs|ms|miss|mdm|madam|dr)$/.test(w));
};
const insuredNames = (pages: { text: string }[]) => pages.flatMap((p) => {
  const lines = p.text.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.flatMap((l, i) => INSURED_ROW.exec(l)?.[1] ?? (LABEL_ALONE.test(l) && lines[i + 1] && !lines[i + 1].includes(":") ? [lines[i + 1]] : []));
}).map(nameWords).filter((w) => w.length);
/** Whether a letter about a policy can be this person's: it prints no one else as insured, and where someone else in the
 * household holds a paper of that number it prints this person (Critic on #1496 and #1503). */
export const letterIsFor = (pages: { text: string }[], name: string, shared: boolean) => (shared ? printsInsured(pages, name) : !printsAnotherInsured(pages, name));
/** The policy numbers (as `key` gives them) that stand on another person's own paper. One schedule that covers two people,
 * a joint mortgage policy, is one paper: a letter about it is about both (TE2 on #1503). */
export function numbersOnOtherPapers<C extends { policyNumber: string | null; source: { documentId: string } }>(people: readonly { id: string; covers: readonly C[] }[], id: string, key: (n: string | null) => string | null): Set<string> {
  const own = new Set(people.filter((p) => p.id === id).flatMap((p) => p.covers.map((c) => c.source.documentId)));
  return new Set(people.filter((p) => p.id !== id).flatMap((p) => p.covers.filter((c) => !own.has(c.source.documentId)).map((c) => key(c.policyNumber) ?? "")).filter(Boolean));
}
/** The same person: the same words in any order, a shorter form of either, or more names after this one's. More names before
 * it are another person's, who carries this one's name ("Omar Noor Aziz" is not "Noor Aziz"). */
const samePerson = (mine: string[], printed: string[]) => printed.every((w) => mine.includes(w)) || (mine.length === 1 ? printed.includes(mine[0]) : mine.every((w, i) => printed[i] === w));

/** Whether a letter prints this person as an insured: needed where its policy number stands on two people's papers. Pure. */
export function printsInsured(pages: { text: string }[], name: string): boolean {
  const mine = nameWords(name);
  return mine.length > 0 && insuredNames(pages).some((w) => samePerson(mine, w));
}
export function printsAnotherInsured(pages: { text: string }[], name: string): boolean {
  const mine = nameWords(name), printed = insuredNames(pages);
  return mine.length > 0 && printed.length > 0 && !printed.some((w) => samePerson(mine, w));
}
