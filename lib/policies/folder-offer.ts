import { documentRoleLabel } from "@/lib/policies/document-filter";

/** The folder's offer of a document that prints its policy number. A renewal notice or endorsement is usually titled with
 * the policy's own name, so "Bayleaf Shield Plus prints this policy's number" read as the folder's own schedule (TE2 round
 * 137 #2). Its kind leads when the title does not already say it: "The renewal notice for Bayleaf Shield Plus prints this
 * policy's number." Pure. */
const NAMED_KINDS = new Set(["personal_schedule", "schedule", "certificate", "renewal_statement", "renewal_notice", "endorsement"]);

export function folderOfferLine(name: string, role: string | null | undefined): string {
  const kind = documentRoleLabel(role);
  // Only the kinds a folder offers and a household names (lib/policies/folder-view.ts OFFERED_ROLES); never "The other
  // for …" (TE2 on #1330). A title holding the kind's last word ("Bayleaf Schedule") already says it (Critic on #1330).
  const last = kind.toLowerCase().split(" ").pop()!;
  const said = !role || !NAMED_KINDS.has(role) || new RegExp(`\\b${last}\\b`, "i").test(name);
  return said ? `${name} prints this policy’s number. Add it here?` : `The ${kind.toLowerCase()} for ${name} prints this policy’s number. Add it here?`;
}
