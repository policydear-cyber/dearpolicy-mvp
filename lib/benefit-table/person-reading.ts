// A person whose only documents are still being read has no cover to show yet. Coverage says that, naming the document,
// instead of "no cover is shown" with an invitation to report a problem (TE2 new-household round 22, 15 Dec).

/** A document whose reading is under way. A stalled reading, one on hold, or one whose benefits were not read in is not:
 * there something may need doing, so the card keeps its usual wording and its "Tell us". */
export const STILL_READING = new Set(["waiting"]);

type Doc = { id: string; name: string; state: string };
type Link = { doc: string; member: string };

/** The names of the documents linked to or uploaded for this person that are still being read, in document order. */
export function readingFor(personId: string, documents: Doc[], links: Link[]): string[] {
  const mine = new Set(links.filter((l) => l.member === personId).map((l) => l.doc));
  return documents.filter((d) => STILL_READING.has(d.state) && mine.has(d.id)).map((d) => d.name);
}

/** The line on a person's empty Coverage card while their documents are read, or null when none is. */
export function stillReadingLine(name: string, documents: string[]): string | null {
  if (!documents.length) return null;
  if (documents.length === 1) return name + "’s " + documents[0] + " is still being read. Its cover shows here when DearPolicy has finished.";
  return documents.length + " of " + name + "’s documents are still being read. Their cover shows here when DearPolicy has finished.";
}
