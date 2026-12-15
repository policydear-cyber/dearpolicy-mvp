import { sameName } from "@/lib/policies/document-name";
import { uploadOverrideLine } from "@/lib/policies/upload-override";

type Member = { id: string; display_name: string };
type Doc = { upload_choice?: string | null; linked_people: { id: string }[]; detected_people: { name: string; matchedFamilyMemberId?: string | null }[] };

/** A Documents card shows "For <people>" and "Named in it: <names> Change". When the names printed in it, matched to the
 * family, are exactly the people it is for, each printed just as that family member is called, and nothing was chosen
 * differently at upload, the two lines say the same thing: one "For" line with Change says both (declutter, DC 15 Dec).
 * A match from part of a name, a printed name that differs, an extra or missing person, or an upload choice the printed
 * names overrode keeps both lines, because that difference is what the household needs to see. */
export function namedAsFor(doc: Doc, family: Member[], forNames: string[]): boolean {
  if (!forNames.length) return false;
  const matched = doc.detected_people.filter((p) => p.matchedFamilyMemberId);
  if (!matched.length) return false;
  if (uploadOverrideLine({ uploadChoice: doc.upload_choice, linkedIds: doc.linked_people.map((l) => l.id),
    named: doc.detected_people.map((p) => ({ name: p.name, memberId: p.matchedFamilyMemberId ?? null })) }, family)) return false;
  const names: string[] = [];
  for (const p of matched) {
    const member = family.find((m) => m.id === p.matchedFamilyMemberId);
    if (!member || !sameName(member.display_name, p.name)) return false;
    names.push(member.display_name);
  }
  const key = (list: string[]) => [...new Set(list.map((n) => n.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).join(" ")))].sort().join("|");
  // Two members can share a display name: the people matched must also be as many as the people it is for, so one printed
  // "Ana" never stands for two different Anas (TE2 #895 LOW).
  if (new Set(matched.map((p) => p.matchedFamilyMemberId)).size !== forNames.length) return false;
  return key(names) === key(forNames);
}
