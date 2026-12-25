/**
 * Whether a letter prints another person as its insured ("Insured person: Omar Aziz"). A letter filed under one person, or
 * found by a policy number two people share, is then not about this one's cover or premium (Critic on #1499). "Dear X" is
 * no such line: it is often the policy's owner. Pure.
 */
const INSURED_ROW = /^(?:(?:policyholder|policy\s+owner|proposer)\s*(?:\/|&|and)\s*)?(?:insured(?:\s+person)?|person\s+insured|life\s+(?:assured|insured)|name\s+of\s+(?:insured|life\s+(?:assured|insured)))(?:\s*(?:\/|&|and)\s*(?:policyholder|policy\s+owner|proposer))?\s*[:\t]\s*(.+?)\.?$/iu;
const nameWords = (n: string) => n.replace(/[([][^)\]]*[\d*][^)\]]*[)\]]?\s*$/u, "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !/^(?:mr|mrs|ms|miss|mdm|madam|dr)$/.test(w));

export function printsAnotherInsured(pages: { text: string }[], name: string): boolean {
  const mine = nameWords(name);
  const printed = pages.flatMap((p) => p.text.split("\n").flatMap((l) => INSURED_ROW.exec(l.trim())?.[1] ?? [])).map(nameWords).filter((w) => w.length);
  // A household may know a person by part of the printed name ("Noor" for "Noor Aziz").
  const same = (w: string[]) => mine.every((x) => w.includes(x)) || w.every((x) => mine.includes(x));
  return mine.length > 0 && printed.length > 0 && !printed.some(same);
}
