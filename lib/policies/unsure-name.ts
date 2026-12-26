/** The names a document prints that match nobody in Family, where it was kept with the person it was uploaded for
 * (lib/rag/ingest.ts writes them into review_reason). Documents asks who it is for; Home counted the cover as that person's
 * and said nothing (TE2 round 187 #1). An answer given on the card, "Yes" or another person, takes the name out. Pure. */
const PART = /The name on this document does not match a family profile, so it was linked to the profile it was uploaded to: (.*?)\. Check this is the right person/is;
const ENTRY = /(?:^|; )(.+?) \(linked to (.+?), the profile it was uploaded to\)/g;
const key = (n: string) => n.toLowerCase().replace(/\s+/g, " ").trim();

export type UnsureName = { name: string; memberId: string | null };
/** Those names, each with the person it is kept with. */
export function unsureNames(reason: string | null | undefined, detected: readonly { name: string; matchedFamilyMemberId: string | null }[]): UnsureName[] {
  const part = PART.exec(reason ?? "")?.[1];
  if (!part) return [];
  return [...part.matchAll(ENTRY)].map((m) => ({ name: m[1].trim(), memberId: detected.find((d) => key(d.name) === key(m[1]))?.matchedFamilyMemberId ?? null }));
}

/** The review reason once the household has said who that name is. Every other part, and every other name, stays. */
export function withoutAnsweredName(reason: string | null, name: string): string | null {
  const m = PART.exec(reason ?? "");
  if (!m) return reason;
  const left = [...m[1].matchAll(ENTRY)].filter((x) => key(x[1]) !== key(name)).map((x) => x[0].replace(/^; /, ""));
  if (left.length === [...m[1].matchAll(ENTRY)].length) return reason;
  const said = left.length ? m[0].replace(m[1], () => left.join("; ")) : "";
  return reason!.replace(m[0], () => said).split("; ").map((x) => x.trim()).filter(Boolean).join("; ") || null;
}
