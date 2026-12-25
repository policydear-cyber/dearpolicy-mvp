/** A person's covers and rows without those of the documents given: policies the household did not renew, or whose insurer's
 * own page says they were surrendered, cancelled, lapsed or ended (policy-dates-load.ts notRenewedDocumentIds). A row goes
 * with its cover only when no other document still gives that cover. One rule for Home and Coverage, so a policy Home no
 * longer counts is never "Covered" on Coverage. Pure. */
export function withoutDocuments<P extends { covers: { coverKey: string; source: { documentId: string } }[]; rows: { coverKey: string; source: { documentId: string } }[] }>(person: P, gone: ReadonlySet<string>): P {
  if (!gone.size) return person;
  const dropped = new Set(person.covers.filter((c) => gone.has(c.source.documentId)).map((c) => c.coverKey));
  for (const c of person.covers) if (!gone.has(c.source.documentId)) dropped.delete(c.coverKey);
  return { ...person, covers: person.covers.filter((c) => !gone.has(c.source.documentId)), rows: person.rows.filter((r) => !dropped.has(r.coverKey) && !gone.has(r.source.documentId)) };
}
