// Pure: no imports, so the Documents page (a client component) can use it.
/** How a policy ended, as its insurer's own page prints it (lib/policies/printed-ended.ts). */
export type EndedKind = "surrendered" | "lapsed" | "cancelled" | "matured" | "ended";
type EndedPrinted = { matured: boolean; cancelled?: boolean; surrendered?: boolean; lapsed?: boolean };

/** Which it was. A lapse is stored as a cancellation too, so it is asked first, as Home and Premiums do (TE2 round 155 #1:
 * a lapsed policy that may be reinstated read "was cancelled"). */
export function endedKindOf(printed: EndedPrinted): EndedKind {
  return printed.surrendered ? "surrendered" : printed.lapsed ? "lapsed" : printed.cancelled ? "cancelled" : printed.matured ? "matured" : "ended";
}

/** "was surrendered", "has lapsed": the verb each page uses after "the insurer's letter says". */
export function endedWords(kind: EndedKind): string {
  return kind === "surrendered" || kind === "cancelled" ? `was ${kind}` : `has ${kind}`;
}

/** Pure: each document of a policy the insurer's page says has ended, with how; never the page that says so itself (it
 * says it in its own words), and never a policy the household only said was not renewed. */
export function endedDocumentKinds(policies: readonly { state: string; documentIds: readonly string[]; endedPrinted?: EndedPrinted & { documentId: string } }[]): Map<string, EndedKind> {
  const out = new Map<string, EndedKind>();
  for (const p of policies) {
    if (p.state !== "ended" || !p.endedPrinted) continue;
    const kind = endedKindOf(p.endedPrinted);
    for (const id of p.documentIds) if (id !== p.endedPrinted.documentId) out.set(id, kind);
  }
  return out;
}

/** The line on a document's card on Documents (TE2 round 144 #2: a surrendered schedule's card said only "Ready"), in the
 * words Life stages and Premiums use for the same fact. */
export function endedCardLine(kind: EndedKind): string {
  return `The insurer’s letter says this policy ${endedWords(kind)}.`;
}
