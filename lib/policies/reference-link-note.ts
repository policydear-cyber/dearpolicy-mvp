/** How the Documents card names a document DearPolicy matched to a person by plan (a "scheme_reference_match" link).
 * Only reference material (a policy wording, product summary, benefit guide, brochure or illustration) is "the wording for
 * their plan". Any other kind, or one not known, says only whose plan it is used for: its kind is already in the card's
 * heading (TE2 round 54 #2: a premium receipt read "as the wording for their plan"; Critic on PR 1064: an allow-list, so a
 * letter, claim decision or bill is never called wording either). Pure. */
const WORDING = new Set(["policy_wording", "product_summary", "benefit_guide", "brochure", "policy_illustration"]);

export const isMatchedWording = (role: string | null | undefined) => !!role && WORDING.has(role);

/** The line inside the open picker naming whose plan the matched document is used for. */
export function referenceLinkLine(role: string | null | undefined, names: string[]): string {
  const who = names.join(", ");
  return isMatchedWording(role) ? `Also available as matching wording for ${who}.` : `Also used for ${who}.`;
}
