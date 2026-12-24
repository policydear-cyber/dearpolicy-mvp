// Pure: no imports, so the Documents page (a client component) can use it.
/** How a policy ended, as its insurer's own page prints it (lib/policies/printed-ended.ts). */
export type EndedKind = "surrendered" | "cancelled" | "matured" | "ended";

/** Pure: each document of a policy the insurer's page says has ended, with how; never the page that says so itself (it
 * says it in its own words), and never a policy the household only said was not renewed. */
export function endedDocumentKinds(policies: readonly { state: string; documentIds: readonly string[]; endedPrinted?: { matured: boolean; cancelled?: boolean; surrendered?: boolean; documentId: string } }[]): Map<string, EndedKind> {
  const out = new Map<string, EndedKind>();
  for (const p of policies) {
    if (p.state !== "ended" || !p.endedPrinted) continue;
    const kind: EndedKind = p.endedPrinted.surrendered ? "surrendered" : p.endedPrinted.cancelled ? "cancelled" : p.endedPrinted.matured ? "matured" : "ended";
    for (const id of p.documentIds) if (id !== p.endedPrinted.documentId) out.set(id, kind);
  }
  return out;
}

/** The line on a document's card on Documents (TE2 round 144 #2: a surrendered schedule's card said only "Ready"), in the
 * words Life stages and Premiums use for the same fact. */
export function endedCardLine(kind: EndedKind): string {
  return kind === "surrendered" ? "The insurer’s letter says this policy was surrendered."
    : kind === "cancelled" ? "The insurer’s letter says this policy was cancelled."
    : kind === "matured" ? "The insurer’s letter says this policy has matured."
    : "The insurer’s letter says this policy has ended.";
}
