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
