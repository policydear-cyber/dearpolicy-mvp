import { documentRoleLabel } from "@/lib/policies/document-filter";

/** The folder's offer of a document that prints its policy number. A renewal notice or endorsement is usually titled with
 * the policy's own name, so "Bayleaf Shield Plus prints this policy's number" read as the folder's own schedule (TE2 round
 * 137 #2). Its kind leads when the title does not already say it: "The renewal notice for Bayleaf Shield Plus prints this
 * policy's number." Pure. */
export function folderOfferLine(name: string, role: string | null | undefined): string {
  const kind = documentRoleLabel(role);
  const said = kind === "Document" || name.toLowerCase().includes(kind.toLowerCase());
  return said ? `${name} prints this policy’s number. Add it here?` : `The ${kind.toLowerCase()} for ${name} prints this policy’s number. Add it here?`;
}
