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
/** How the one premium is split between ways of paying it ("Payable in cash", "Payable by MediSave", "Premium payable
 * via CPF MediSave", "MediSave portion", "CPF component"): still only the cost (TE2 round 39 #3: a hospital plan's
 * S$660 cash and S$600 MediSave parts showed as benefits beside its limit). A closed list of payment means; nothing may
 * come before the payment words but "premium", so "Lump sum payable in cash" or "Amount payable by MediSave" stays. */
const MEANS = "(?:cash|medisave|cpf(?:\\s+(?:medisave|ordinary|oa|ma|special|sa))?(?:\\s+account)?|srs|giro|cheque|credit\\s+card|interbank\\s+giro)";
/** "Cash portion" / "Cash component" is also a benefit term (the cash part of a maturity or bonus payment), so only a CPF or
 * SRS means names a premium part this way (Critic, PR 982). */
const PART_MEANS = "(?:medisave|cpf(?:\\s+(?:medisave|ordinary|oa|ma|special|sa))?(?:\\s+account)?|srs)";
const SPLIT = new RegExp(`^(?:${TERM}\\s+)*(?:premiums?\\s+)?(?:(?:payable|paid|to\\s+be\\s+paid)\\s+(?:in|by|via|from|through|using|with)\\s+(?:the\\s+)?${MEANS}|${PART_MEANS}\\s+(?:portion|component))${PERIOD}$`, "i");
export function paymentOnlyRow(label: string | null | undefined): boolean {
  const text = (label ?? "").normalize("NFKC").replace(/\s+/g, " ").replace(/[\s:.\-–]+$/, "").trim();
  return text !== "" && (PAYMENT_ONLY.test(text) || SPLIT.test(text));
}
