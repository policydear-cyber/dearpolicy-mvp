// Removing someone who is still on a document: the Family page names the document, links straight to its card, and says
// the step that is really there (TE2 new-household rounds 23 and PR 910):
// - on a document others are on too: Change beside their name, or tap their name under who it covers;
// - on a document they are the only person on: it can't be left covering no one, so choose who it is for, or delete it.

/** `only`: this person is the only one the document is for (it can't simply be taken off them). */
export type LinkedDocument = { id: string; name: string; only?: boolean };

const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);
const OUTRO = " Then remove them here. Saved answers that used their cover are then marked out of date when reopened.";
const SHARED = "tap Change beside their name and choose who that name is, or tap their name under who it covers to take them off";
const ONLY = "choose who it is for instead, or delete it if it isn’t your family’s";

/** What the remove warning says for a person still on `count` documents, `documents` naming those that could be read. */
export function removeLinkedWarning(name: string, count: number, documents: LinkedDocument[]) {
  const known = documents.length === count && count > 0;
  const named = known && count <= 3;
  const what = named ? andList(documents.map((d) => d.name)) : count === 1 ? "a document" : count + " documents";
  const allOnly = known && documents.every((d) => d.only), noneOnly = known && documents.every((d) => !d.only);
  const one = count === 1;
  const lead = allOnly ? name + " is the only person on " + what + "." : name + " is still on " + what + ".";
  const step = allOnly
    ? "If " + (one ? "it isn’t" : "they aren’t") + " theirs, open " + (one ? "it" : "each one") + " on Documents and " + ONLY + "." + OUTRO
    : noneOnly
      ? "To remove them, open " + (one ? "it" : "each one") + " on Documents and take them off: " + SHARED + "." + OUTRO
      : named
        // A mix of named documents: say which is which, so the step fits the card it is for (TE2 LOW on PR 910).
        ? "To remove them, open each one on Documents. On " + andList(documents.filter((d) => !d.only).map((d) => d.name)) + ", others are on " + (documents.filter((d) => !d.only).length > 1 ? "them" : "it") + " too: " + SHARED + ". On " + andList(documents.filter((d) => d.only).map((d) => d.name)) + ", they are the only person: " + ONLY + "." + OUTRO
        : "To remove them, open " + (one ? "it" : "each one") + " on Documents. Where others are on it too, " + SHARED + ". Where they are the only person on it, " + ONLY + "." + OUTRO;
  const first = documents[0];
  return { lead, step, href: first ? `/policies#doc-${encodeURIComponent(first.id)}` : "/policies", action: first && one ? "Open " + first.name : "Go to Documents" };
}
