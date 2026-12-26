/** The names a document prints that match nobody in Family, where it was kept with the person it was uploaded for
 * (lib/rag/ingest.ts writes them into review_reason). Documents asks who it is for; Home counted the cover as that person's
 * and said nothing (TE2 round 187 #1). An answer given on the card, "Yes" or another person, takes the name out. Pure. */
import { normalizePersonName } from "@/lib/insurance";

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

type Person = { id: string; display_name?: string };
/** The names still to be answered, each with who it counts for. Not one since matched to that very person, nor where the document
 * was taken off them. `inFamily`: the person has been added to Family since, so "nobody has that name" is no longer true (Critic). */
export function stillUnsure(p: { review_reason?: string | null; detected_people: readonly { name: string; matchedFamilyMemberId: string | null }[]; linked_people?: readonly { id: string }[] }, family: readonly Person[]): { name: string; memberId: string; kept: string; inFamily: boolean }[] {
  const same = (a: string, b: string) => normalizePersonName(a) === normalizePersonName(b);
  return unsureNames(p.review_reason, p.detected_people).flatMap((u) => {
    const kept = family.find((m) => m.id === u.memberId);
    if (!kept?.display_name || same(kept.display_name, u.name) || (p.linked_people && !p.linked_people.some((l) => l.id === kept.id))) return [];
    return [{ name: u.name, memberId: kept.id, kept: kept.display_name, inFamily: family.some((m) => same(m.display_name ?? "", u.name)) }];
  });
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
