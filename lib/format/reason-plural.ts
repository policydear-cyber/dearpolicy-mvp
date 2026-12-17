/** A reading-failure reason (lib/policies/read-failures.ts READ_FAILURE_REASON), said once after several documents' names
 * when they all stuck for it: "this document" becomes "these documents" (TE2 round 52 #5: four names, then "…tried to read
 * this document"). Pure, client-safe. */
export function reasonForMany(reason: string): string {
  return reason
    .replace(/\bThis document has\b/g, "These documents have")
    .replace(/\bthis document\b/g, "these documents")
    .replace(/\bThis document\b/g, "These documents");
}
