/**
 * The person chosen at upload ("Who is this for?") for a document that is linked to nobody: a wording, brochure or
 * summary is never linked by that choice alone, because "for Ethan" is not proof that it covers him (reference wording
 * is not proof of cover; scripts/v1-ingestion-regressions.ts D1). The choice is still the household's own word, so the
 * question that follows offers that person as the one-tap answer instead of asking from nothing (TE2 round 60 #2).
 * Pure; any household, any names.
 */
export function uploadedFor<M extends { id: string }>(input: { uploadChoice?: string | null; linkedIds: string[] }, family: M[]): M | null {
  if (!input.uploadChoice || input.linkedIds.length) return null;
  return family.find((m) => m.id === input.uploadChoice) ?? null;
}

/** The name of the person a nameless document was uploaded for, on any Home: on that person's own Home too, since the Home
 * the household opens on lists every household to-do and a member viewing it can't otherwise tell the PDF is theirs (TE2
 * round 125 #1). Only the upload's own choice, never a guess; null when linked to anyone or the choice names nobody. */
export function uploadedForName(doc: { upload_choice?: string | null; linked_people?: readonly { id: string }[] },
  family: readonly { id: string; display_name?: string | null }[]): string | null {
  const who = uploadedFor({ uploadChoice: doc.upload_choice, linkedIds: (doc.linked_people ?? []).map((l) => l.id) }, [...family]);
  return who?.display_name?.trim() || null;
}

/** The name of the person a document was uploaded for, when that is someone other than the person whose page shows it (a
 * nameless locked PDF on the Home the household opens on: TE2 round 90 #4). Only the upload's own choice, never a guess;
 * null when it is this person's, linked to anyone, or the choice names nobody in the household. */
export function uploadedForSomeoneElse(doc: { upload_choice?: string | null; linked_people?: readonly { id: string }[] },
  family: readonly { id: string; display_name?: string | null }[], activeId: string | null | undefined): string | null {
  const who = uploadedFor({ uploadChoice: doc.upload_choice, linkedIds: (doc.linked_people ?? []).map((l) => l.id) }, [...family]);
  return who && who.id !== activeId ? who.display_name?.trim() || null : null;
}

/** A brochure or a benefit illustration is sales material for a plan that may never have been bought: Documents offers no
 * one-tap "Apply to <person>" for it (TE2 round 140 #4); "Choose" stays for a household that did buy the plan. */
export function offersOneTapApply(role: string | null | undefined): boolean {
  return role !== "brochure" && role !== "policy_illustration";
}
