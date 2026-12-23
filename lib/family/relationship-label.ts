/** How a stored relationship reads to the household: "Me" (or "Household owner" to a member), "Spouse or partner",
 * "Domestic helper", else the stored word with a capital first letter ("Daughter-in-law"). Family, Home's person list and
 * the upload picker say the same thing (TE2 on #1273, #1276: "Daughter-In-Law" on Home, raw "helper" in the picker). */
export const relationshipLabel = (r: string, member = false) => r === "self" ? (member ? "Household owner" : "Me") : r === "spouse" ? "Spouse or partner" : r === "helper" ? "Domestic helper" : r.charAt(0).toUpperCase() + r.slice(1);
