/** A row whose label is only what the policy costs, not something it pays: "Premium (monthly)", "Total Premium Payable",
 * "Annual Premium", "Total Distribution Cost". Coverage lists what a policy pays, so such a row is left off it (Live tester
 * 12 Dec: premium and cost lines read as benefits); Payments shows what is paid. The label must be nothing but the cost
 * words, so a benefit that names a premium ("Waiver of Premium", "Premium Refund", "Regular Premium: Sum Insured") stays.
 * Any insurer; no imports, so a page component may use it. */
const TERM = "(?:total|annual|annuali[sz]ed|yearly|half[\\s-]?yearly|quarterly|monthly|modal|regular|single|basic|first[\\s-]?year|instal(?:l)?ment)";
const COST = "(?:premiums?|distribution\\s+costs?)";
const TAIL = "(?:\\s+(?:payable|amount|due))*";
const PERIOD = "(?:\\s*\\(\\s*(?:monthly|annual(?:ly)?|yearly|half[\\s-]?yearly|quarterly|per\\s+(?:month|year|annum))\\s*\\))?";
const PAYMENT_ONLY = new RegExp(`^(?:${TERM}\\s+)*${COST}${TAIL}${PERIOD}$`, "i");
export function paymentOnlyRow(label: string | null | undefined): boolean {
  const text = (label ?? "").normalize("NFKC").replace(/\s+/g, " ").replace(/[\s:.\-–]+$/, "").trim();
  return text !== "" && PAYMENT_ONLY.test(text);
}
