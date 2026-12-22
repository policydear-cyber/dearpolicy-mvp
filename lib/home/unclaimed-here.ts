import { openingPerson } from "@/lib/family/opening-rule";
import { uploadedFor } from "@/lib/policies/uploaded-for";

/** Which documents nobody is linked to yet are asked about ("Whose document is this?") on the Home of the person shown.
 * Every one is asked on the Home the household opens on (the owner's, or the first person with a document), where the
 * owner lands; one chosen at upload for someone also on that person's Home (Critic #1155). Never the same question on every person's Home (TE2 round 70 #5: an
 * unreadable photo asked "Whose document is this?" on all five). A person with nothing on file yet is asked too, since it
 * may be theirs: their Home's "Choose whose it is" button leads here. Every such document stays on Documents. With no
 * person shown, all of them. */
export function unclaimedOnHome<D extends { upload_choice?: string | null }, M extends { id: string; policy_count: number }>(
  docs: D[], family: M[], activeId: string | null | undefined, activeHasNothing = false,
): D[] {
  if (!activeId) return docs;
  const opening = openingPerson(family)?.id ?? null;
  return docs.filter((d) => {
    const chosen = uploadedFor({ uploadChoice: d.upload_choice ?? null, linkedIds: [] }, family);
    return chosen ? chosen.id === activeId || activeId === opening : activeId === opening || activeHasNothing;
  });
}
