/** How the Documents card names a document DearPolicy matched to a person by plan (a "scheme_reference_match" link).
 * Only reference material (wording, summary, guide, brochure or illustration, or a document whose kind is not known) is
 * "the wording for their plan". A premium receipt, a statement, a personal document, a claim form or a letter is not
 * wording: the card says only whose plan it is used for, and its kind is already in the card's heading (TE2 round 54
 * #2: a premium receipt read "as the wording for their plan"). Pure. */
const NOT_WORDING = new Set(["premium_receipt", "renewal_statement", "annual_statement", "personal_schedule", "certificate", "endorsement", "claim_form", "welcome_letter"]);

export const isMatchedWording = (role: string | null | undefined) => !(role && NOT_WORDING.has(role));

/** The line inside the open picker naming whose plan the matched document is used for. */
export function referenceLinkLine(role: string | null | undefined, names: string[]): string {
  const who = names.join(", ");
  return isMatchedWording(role) ? `Also available as matching wording for ${who}.` : `Also used for ${who}.`;
}
