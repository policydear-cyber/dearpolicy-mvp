import { isSalesPaper } from "@/lib/home/unclaimed-here";
import { uploadedFor } from "@/lib/policies/uploaded-for";

/** How many unlinked uploads a person's empty Home says are waiting for the owner to say whose they are. An upload made for
 * someone else in the family belongs on that person's page, never on another's (TE2 round 64 #4); one made for no one, or
 * for someone no longer in the family, could be anyone's and is counted on every page. A sales paper is never counted:
 * Home doesn't ask whose it is. */
export function waitingForPerson<M extends { id: string }>(unclaimed: { upload_choice?: string | null; document_role?: string | null }[], personId: string | null | undefined, family: M[]): number {
  return unclaimed.filter((doc) => {
    if (isSalesPaper(doc)) return false;
    const chosen = uploadedFor({ uploadChoice: doc.upload_choice ?? null, linkedIds: [] }, family);
    return !chosen || chosen.id === personId;
  }).length;
}
