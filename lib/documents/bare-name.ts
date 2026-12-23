/** A document name that says nothing about the document: documentName's last resort when a file has no product, no
 * insurer and a made-up file name ("Document", or "Document (document 1 of 2)" when two are listed together). A sentence
 * listing it reads as broken ("One PDF needs its password before it can be read. Document."; TE2 round 76 #4). */
export function isBareDocumentName(name: string | null | undefined): boolean {
  return /^\s*document(?:\s*\(document(?:\s+\d+\s+of\s+\d+)?\))?\s*$/i.test(String(name ?? ""));
}
/** The names a list of documents is given in a sentence, or null when any of them is bare: a list naming some documents and
 * not others would leave a reader unsure which one is meant, so the sentence then names none. Pure. */
export function namedList(names: readonly (string | null | undefined)[]): string | null {
  if (!names.length || names.some(isBareDocumentName)) return null;
  return names.map((n) => String(n).trim()).join(", ");
}
