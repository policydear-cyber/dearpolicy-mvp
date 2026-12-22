/** A courtesy title printed before a name ("Mr. Rohan Mehta", "Smt. Sushila Devi Mehta", "Master Ishaan Mehta") is not
 * part of the name: without it, the person's own name is not "matched by part" (TE2 round 69 #4). Only a leading title,
 * and only these; a name that is nothing but a title stays as printed. */
const LEADING = /^\s*(?:(?:mr|mrs|ms|miss|mdm|madam|master|mstr|smt|shri|shrimati|kumari|dr|encik|puan|cik|haji|hajjah|hj|hjh|datuk|datin|dato['’]?)(?![\p{L}])\.?|(?:en|pn)\.)\s+(?=\S)/iu;
export function withoutLeadingHonorific(name: string): string {
  return name.replace(LEADING, "");
}
