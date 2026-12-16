// Removing someone who is still on a document: the Family page names the document, links straight to its card, and says
// the step that is really there (the card's Change beside their name, or the tick under who it covers), not "untick them"
// on a page with no tick box in sight (TE2 new-household round 23, 15 Dec).

export type LinkedDocument = { id: string; name: string };

const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);

/** What the remove warning says for a person still on `count` documents, `documents` naming those that could be read. */
export function removeLinkedWarning(name: string, count: number, documents: LinkedDocument[]) {
  const named = documents.length === count && count > 0 && count <= 3;
  const lead = name + " is still on " + (named ? andList(documents.map((d) => d.name)) : count === 1 ? "a document" : count + " documents") + ".";
  const step = "To remove them, open " + (count === 1 ? "it" : "each one") + " on Documents and take them off: tap Change beside their name and choose who that name is, or untick them under who it covers. Then remove them here. Saved answers that used their cover are then marked out of date when reopened.";
  const first = documents[0];
  return { lead, step, href: first ? `/policies#doc-${encodeURIComponent(first.id)}` : "/policies", action: first && count === 1 ? "Open " + first.name : "Go to Documents" };
}
