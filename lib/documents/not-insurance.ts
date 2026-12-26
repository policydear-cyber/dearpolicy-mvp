/** An everyday bill or statement uploaded by mistake. Home asked "Whose document is this? Until you do, it isn't shown as anyone's
 * cover" of an electricity bill, and Documents said "Insurer not known yet", so a new user would link it to a person (TE2 round
 * 187 #4). Only where the reading found no kind, insurer, policy number or policy type, a page prints that it is such a bill,
 * and no page prints a word of insurance. Anything else, another language included, is asked about as before. */
export const EVERYDAY_SQL = String.raw`\m(electricity|water|gas|utilit(y|ies)|telephone|phone|mobile|broadband|internet|cable|council\s+tax)\s+(bill|account|charges|supply|usage)\M|\mkwh\M|\mmeter\s+reading\M|\mbank\s+statement\M|\m(credit|debit)\s+card\s+statement\M|\mtenancy\s+agreement\M|\mpay\s?slip\M`;
export const INSURANCE_SQL = String.raw`insur|assur|takaful|\mpolic(y|ies)\M|\mcover(s|ed|age)?\M|premium|\mclaims?\M|\mbenefits?\M|beneficiar|underwrit|\mriders?\M|hospital|clinic|medical|patient|treatment|annuity|endowment|medisave|\mprotection\M|compensat|\mwe\s+(will|shall|can)\s+pay\M|\mrepairs?\M`;
/** For a policies row aliased `p`. */
export const NOT_INSURANCE_SQL = (p: string) => `(coalesce(${p}.document_role,'other')='other' AND nullif(btrim(coalesce(${p}.insurer,'')),'') IS NULL AND nullif(btrim(coalesce(${p}.policy_number,'')),'') IS NULL AND nullif(btrim(coalesce(${p}.policy_type,'')),'') IS NULL
  AND EXISTS(SELECT 1 FROM policy_pages ni WHERE ni.policy_id=${p}.id AND ni.account_id=${p}.account_id AND ni.text ~* '${EVERYDAY_SQL}')
  AND NOT EXISTS(SELECT 1 FROM policy_pages ni WHERE ni.policy_id=${p}.id AND ni.account_id=${p}.account_id AND ni.text ~* '${INSURANCE_SQL}'))`;
