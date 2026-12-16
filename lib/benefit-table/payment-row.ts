/** A row whose label is only what the policy costs, not something it pays: "Premium (monthly)", "Total Premium Payable",
 * "Annual Premium", "Total Distribution Cost". Coverage lists what a policy pays, so such a row is left off it (Live tester
 * 12 Dec: premium and cost lines read as benefits); Payments shows what is paid. The label must be nothing but the cost
 * words, so a benefit that names a premium ("Waiver of Premium", "Premium Refund", "Regular Premium: Sum Insured") stays.
 * Any insurer; no imports, so a page component may use it. */
const TERM = "(?:total|annual|annuali[sz]ed|yearly|half[\\s-]?yearly|quarterly|monthly|modal|regular|single|basic|first[\\s-]?year|instal(?:l)?ment)";
const COST = "(?:premiums?|distribution\\s+costs?)";
const TAIL = "(?:\\s+(?:payable|amount|due))*";
const PERIOD = "(?:\\s*\\(\\s*(?:monthly|annual(?:ly)?|yearly|half[\\s-]?yearly|quarterly|per\\s+(?:month|year|annum))\\s*\\))?";
/** Who the one premium is for, when the label says only that it covers every life on the policy ("Annual premium for all
 * insured persons", "Premium payable for the policy"): still only the cost (TE2 round 38 #2: such a row showed "no figure
 * printed" on each person's card). A closed list: a person's name, a benefit or a part of the cover keeps the row. */
const SCOPE = "(?:\\s+for\\s+(?:(?:all|each|every|both)\\s+(?:of\\s+)?)?(?:the\\s+)?(?:insured\\s+(?:persons?|members?|lives)|persons?\\s+insured|lives\\s+(?:insured|assured)|insureds|this\\s+policy|the\\s+policy|policy|family)(?:\\s+combined)?)?";
const PAYMENT_ONLY = new RegExp(`^(?:${TERM}\\s+)*${COST}${TAIL}${SCOPE}${PERIOD}$`, "i");
export function paymentOnlyRow(label: string | null | undefined): boolean {
  const text = (label ?? "").normalize("NFKC").replace(/\s+/g, " ").replace(/[\s:.\-–]+$/, "").trim();
  return text !== "" && PAYMENT_ONLY.test(text);
}
