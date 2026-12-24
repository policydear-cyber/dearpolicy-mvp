import { openingPerson } from "@/lib/family/opening-rule";
import { uploadedFor } from "@/lib/policies/uploaded-for";

/** Sales papers (a product brochure, a benefit illustration) describe a plan that may never have been bought, so Home never
 * asks whose they are: an answer would link sales material to a person as if it were their cover (TE2 on PR 1343). Documents
 * still offers "Choose" for them. */
export const SALES_PAPER_ROLES: ReadonlySet<string> = new Set(["brochure", "policy_illustration"]);
export function isSalesPaper(doc: { document_role?: string | null }): boolean {
  return !!doc.document_role && SALES_PAPER_ROLES.has(doc.document_role);
}

/** The unlinked documents Home is sent, at most `limit`: the ones it asks about first, newest first as given, then sales
 * papers. Home never asks about a sales paper, so a pile of brochures never pushes a real paper off the list
 * (Critic on #1345). */
export function unclaimedForHome<D extends { document_role?: string | null }>(docs: D[], limit = 12): D[] {
  return [...docs.filter((d) => !isSalesPaper(d)), ...docs.filter(isSalesPaper)].slice(0, limit);
}

/** Which documents nobody is linked to yet are asked about ("Whose document is this?") on the Home of the person shown.
 * Every one is asked on the Home the household opens on (the owner's, or the first person with a document), where the
 * owner lands; one chosen at upload for someone also on that person's Home (Critic #1155). Never the same question on every person's Home (TE2 round 70 #5: an
 * unreadable photo asked "Whose document is this?" on all five). A person with nothing on file yet is asked too, since it
 * may be theirs: their Home's "Choose whose it is" button leads here. Every such document stays on Documents. With no
 * person shown, all of them, except sales papers. */
export function unclaimedOnHome<D extends { upload_choice?: string | null; document_role?: string | null }, M extends { id: string; policy_count: number }>(
  docs: D[], family: M[], activeId: string | null | undefined, activeHasNothing = false,
): D[] {
  if (!activeId) return docs.filter((d) => !isSalesPaper(d));
  const opening = openingPerson(family)?.id ?? null;
  return docs.filter((d) => {
    if (isSalesPaper(d)) return false;
    const chosen = uploadedFor({ uploadChoice: d.upload_choice ?? null, linkedIds: [] }, family);
    return chosen ? chosen.id === activeId || activeId === opening : activeId === opening || activeHasNothing;
  });
}

/** The household's to-dos on Home (a PDF's password, a document that couldn't be read, names to confirm) are listed on the
 * Home the household opens on, where the owner lands, never again on every other person's Home (TE2 round 71 #5: "2 names
 * to confirm" on all four). A claim's to-do is listed there and on its own person's Home. With no person shown, or no
 * person yet, everywhere. Every one stays on Documents and Claims. */
export function householdTodosHere<M extends { id: string; policy_count: number }>(family: M[], activeId: string | null | undefined): boolean {
  if (!activeId) return true;
  const opening = openingPerson(family)?.id ?? null;
  return !opening || activeId === opening;
}

/** A document's own to-do (its password, or that it couldn't be read) is also listed on the Home of the person it was
 * uploaded for or is linked to, besides the opening Home: it is theirs to see first (TE2 round 72 #4: a locked file chosen
 * for Sarah showed only on Wiremu's opening Home). */
export function documentTodoHere(doc: { upload_choice?: string | null; linked_people?: { id: string }[] }, activeId: string | null | undefined): boolean {
  if (!activeId) return false;
  return doc.upload_choice === activeId || (doc.linked_people ?? []).some((l) => l.id === activeId);
}
