/** What the Benefits page says for a benefit stored with no amount it can use. "The amount on page 49 could not be read"
 * is only true when the passage read for it prints a figure DearPolicy could not use; a passage with no figure in it at
 * all ("The life insured will be covered for death and terminal illness", "Get one lump sum payment of the coverage
 * amount upon diagnosis") was read, and says the benefit in words. Runs in the browser: no database code here. */
/** Anything that may state an amount without an ASCII digit (TE pr206): a digit in any script ("５００"), a currency sign,
 * code or name ("S$ five hundred", "RM lima ratus"), a number word in English or Malay, a Chinese or Japanese numeral, or a
 * share or multiple ("fifty per cent", "Double the sum assured", "Half of the sum insured"). When any is there, the
 * passage is not called words-only. "One" alone is not counted: it names a count, not an amount. A fraction in words ("a
 * tenth of"), or a word that points to an amount printed elsewhere ("the Sum Assured as shown in the Policy Schedule",
 * "an amount equal to the annual premium"), also keeps "could not be read": the amount exists, it is just not in this
 * passage (Critic R400). */
import { shareOf } from "@/lib/format/share-of";

const MAY_STATE_AMOUNT = new RegExp([
  String.raw`\p{Nd}|\p{Sc}|[一二三四五六七八九十百千万萬亿億两兩零〇壹贰貳叁參肆伍陆陸柒捌玖拾佰仟]`,
  String.raw`\b(?:SGD|USD|MYR|RM|GBP|EUR|HKD|AUD|NZD|CAD|JPY|CNY|RMB|IDR|THB|INR|PHP|BND|TWD|NTD)\b`,
  String.raw`\b(?:dollars?|cents?|pounds?|sterling|ringgit|sen|euros?|yen|yuan|renminbi|rupees?|rupiah|baht|pesos?|francs?)\b`,
  String.raw`\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|lakhs?|crores?|dozens?)\b`,
  String.raw`\b(?:dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|sebelas|belas|puluh|seratus|ratus|seribu|ribu|sejuta|juta|separuh|setengah)\b`,
  String.raw`\b(?:\w+-)?(?:fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|twentieth|thirtieth|fortieth|fiftieth|sixtieth|seventieth|eightieth|ninetieth|hundredth|thousandth|millionth)s?\b`,
  String.raw`\bper(?:dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|seratus)\b|\bsuku\b`,
  String.raw`\b(?:amounts?|sums?|premiums?|schedules?|values?|limit(?:s|ed)?|maximum|minimum|cap(?:s|ped)?)\b`,
  String.raw`\b(?:half|halves|double[ds]?|twice|triple[ds]?|treble[ds]?|thrice|quarters?|thirds?|percent(?:age)?|per\s*cent(?:um)?|multiples?)\b|%`,
].join("|"), "iu");

/** Why a passage that was read has no fixed amount, for any policy (could-not-read audit, 31 Oct). Each is a kind of
 * wording, never one insurer's: a benefit that waives premiums pays nothing; one paid in advance from the death benefit
 * follows it; one that pays the whole sum insured in words needs the person's own schedule; one worked out from the
 * policy's value or the premiums paid has no figure until the claim. A reason is given only when, with the reason's own
 * words and harmless counts and durations taken out, nothing else in the passage may state an amount (TE pr230). */
const WAIVES_PREMIUMS = /\bwaive[sd]?\s+(?:all\s+|any\s+)?(?:the\s+)?(?:future\s+|further\s+|subsequent\s+)?premiums?\b|\bwaiver\s+of\s+(?:future\s+)?premiums?\b|\bpremium\s+waiver\b|\bpremiums?(?:\s+under\s+this\s+(?:policy|plan))?\s+(?:will\s+be|shall\s+be|are|is)\s+waived\b|\b(?:not|no\s+longer)\s+(?:charge|collect)\s+(?:any\s+)?(?:further\s+|future\s+)?premiums?\b|\b(?:pengecualian|pembebasan|mengecualikan|membebaskan)\s+(?:semua\s+|sebarang\s+)?premi(?:um)?\b|\bpremi(?:um)?\s+(?:selanjutnya\s+)?(?:akan\s+)?dibebaskan\b/giu;
const ADVANCE_OF_DEATH_BENEFIT = /\b(?:an\s+)?(?:advance(?:ment)?|accelerat\w*)(?:\s+payment)?\s+(?:of|from|on)\s+(?:the\s+)?death\s+benefit\b|\bpay\s+(?:the\s+)?death\s+benefit\s+in\s+advance\b/giu;
const WHOLE_SUM_IN_WORDS = /\b(?:(?:one\s+)?lump\s+sum\s+(?:payment\s+)?of|pays?|payable\s+is|(?:pay(?:s|able)?\s+)?the\s+full)\s+the\s+(?:coverage\s+amount|sum\s+(?:assured|insured)|insured\s+amount|amount\s+of\s+cover)\b/giu;
const FROM_POLICY_VALUE = /\b(?:\d{1,3}(?:\.\d+)?\s*%\s+of\s+\(?\s*(?:the\s+)?)?(?:(?:policy|cash[\s-]?in|cash|surrender|account|fund|unit|investment|maturity)\s+values?\b|bid\s+price\b|nilai\s+(?:tunai|penyerahan|polisi)\b|(?:reversionary|accumulated|cash[\s-]?in|terminal)\s+bonus(?:es)?\b)|\b(?:\d{1,3}(?:\.\d+)?\s*%\s+of|of|return\w*|refund\w*|and|or)\s+\(?\s*(?:the\s+|all\s+)?(?:total\s+)?premiums?\s+paid\b(?:\s+on\s+the\s+[\p{L}\s]{1,20}?\b(?:plan|policy|benefit)\b)?(?:,?\s*(?:less|minus|excluding)\s+any\s+(?:[\p{L}-]+\s+){0,2}premiums?\b)?/giu;
/** Counts and durations that state no amount: "37 critical illnesses", "12 months", "age 65", "the 2nd year". */
const HARMLESS_FIGURES = /\b\p{Nd}{1,3}\s+(?:early\s+|covered\s+|specified\s+|major\s+)?(?:critical\s+)?(?:illnesses|conditions|diseases)\b|(?<!\b(?:for|over|selama)\s+)\b\p{Nd}{1,4}\s+(?:consecutive\s+|policy\s+|calendar\s+)?(?:hours?|days?|weeks?|months?|years?)\b|\b(?:age|aged)\s+\p{Nd}{1,3}\b|\b\p{Nd}{1,2}(?:st|nd|rd|th)\s+(?:policy\s+)?(?:year|month)\b/giu;
/** How it is paid, not how much: "in one lump sum". */
const IN_A_LUMP_SUM = /\b(?:in|as)\s+(?:a|one)\s+(?:single\s+)?lump[\s-]sum\b/giu;
/** Words that make the payout differ from the whole sum: "less any loan", "for each child", "in ten yearly instalments". */
export const CHANGES_THE_SUM = /\b(?:less|minus|deduct\w*|net|reduc\w*|loans?|debts?|offset|except|or|but|times|instead|after|plus|subject|each|per|every|instal\w*|yearly|annual\w*|monthly|parts?|only|base)\b/iu;
const NAMED_LIMIT = /\b(?:(?:will\s+)?not\s+(?:be\s+)?more\s+than|no\s+more\s+than|within|up\s+to|subject\s+to)\s+the\s+[\p{L}/()\s-]{0,40}?\blimits?\b/giu;
/** What else a waiver, an advance or a whole-sum passage may say (allow-list, Critic R466): who, what event, when, and
 * the plan's own words. A word of paying, adding, refunding or adjusting ("and pay the sum insured", "together with an
 * extra payment", "adjusted for inflation", "otherwise we refund") is not here, so the passage keeps "could not be read".
 * Short capitalised abbreviations ("TPD", "CI") count as the benefit's own name. */
const FILLER = new Set(("a an the this that these those it its we will shall would may be is are was were been being has have had "
  + "of in on at to by for from with as under within during upon if when where while before until any all one and however "
  + "you your our his her their life insured assured person policy policyholder policyowner owner plan basic main rider contract "
  + "benefit due date beginning starting diagnosis diagnosed death dies die dying terminal terminally illness illnesses critical "
  + "early major disease diseases condition conditions covered total totally permanent permanently disability disabled "
  + "accident accidental injury hospital get receive continues continue cover force future further remaining first stated shown specified set out applies apply until anniversary payor payer next attached riders ends end suffers suffer or stage accelerated reaches").split(" "));
/** A value passage may also say how the value is taken: "pay … being the Policy Value as at the relevant Valuation Day",
 * "the higher of (a) … or (b) …", "choose to fully or partially withdraw". Adding to it ("plus a bonus", "together with
 * interest", "otherwise we refund") is not here. */
const VALUE_FILLER = new Set(("pay pays paid payable return returns refund refunds being higher greater of or following alive maturity "
  + "relevant valuation day determined reference prevailing immediately choose either fully partially withdraw withdrawn surrender "
  + "surrendered term dies policy guaranteed declared accumulated which depends depend performance funds fund date death at").split(" "));
/** Fees and charges taken from a value leave it a value: "(less applicable fees and charges, if any)". */
const LESS_FEES = /\(?\s*less\s+(?:any\s+)?(?:applicable\s+)?(?:fees|charges)(?:\s+and\s+(?:fees|charges))?(?:,?\s*if\s+any)?\s*\)?/giu;
/** "we will pay the TI benefit as …", "is paid as …": the reason itself, said with a verb of paying. */
const PAID_AS = /\b(?:(?:we\s+(?:will\s+|shall\s+)?)?pay(?:s|able)?\s+(?:the\s+|this\s+)?(?:[\p{L}/]+\s+){0,3}?benefit\s+as|(?:is|are|will\s+be|shall\s+be)\s+paid\s+as|(?:\bit|\bthis(?:\s+benefit)?|\band)\s+(?:is|will\s+be|shall\s+be)\s+paid(?=\s+(?:within|on|upon|to|when|if)\b)|payable\s+once|once\s+it\s+is\s+paid)\b/giu;
function onlyFiller(rest: string, extra?: Set<string>, paidAs = true): boolean {
  // A waiver pays nothing, so "it is paid as the TPD Benefit" after it is another payout, never the waiver said again (Critic R469).
  const words = (paidAs ? rest.replace(PAID_AS, " ") : rest).split(/[^\p{L}\p{N}%]+/u).filter(Boolean);
  const plain = (w: string | undefined) => !!w && w !== "or" && (FILLER.has(w.toLowerCase()) || !!extra?.has(w.toLowerCase()) || /^\p{Ll}$/u.test(w));
  return words.every((w, i) => {
    // "or" joins two filler words ("payor or policyowner"), never an alternative benefit ("or the TPD Benefit", Critic R468).
    if (w.toLowerCase() === "or") return plain(words[i - 1]) && plain(words[i + 1]) 
      // "or (b) …" lists another payout, except in a value passage's "the higher of (a) … or (b) …".
      && (!!extra || !(words[i + 1].length === 1 && rest.includes("(" + words[i + 1] + ")")))
      && !words.slice(i + 1, i + 6).some((n) => /^(?:benefits?|manfaat)$/iu.test(n));
    return plain(w) || /^\p{Lu}{2,4}$/u.test(w) || /^\p{Ll}$/u.test(w);
  });
}
const NEGATED = /\b(?:not|never|no|bukan|tidak)\b/iu;
/** The first match of a reason that no earlier word of its own sentence denies ("is not an advance of the death benefit"). */
function says(passage: string, reason: RegExp): boolean {
  for (const m of passage.matchAll(reason)) if (!NEGATED.test(passage.slice(0, m.index).split(/[.;:!?]\s/u).at(-1) ?? "")) return true;
  return false;
}

/** A passage that ends on the words leading into a cap, with the cap itself missing. */
const STOPS_AT_ITS_CAP = /(?:\b(?:up\s+to(?:\s+(?:a|the))?(?:\s+(?:maximum|max\.?))?|(?:subject\s+to\s+)?(?:a\s+|the\s+)?(?:maximum|max\.?)|limited\s+to|not\s+exceeding|capped\s+at|maksimum|sehingga|hingga)(?:\s+(?:of|amount|sebanyak))?|\blimit\s+of)\s*[,:]?$/iu;

/** One percentage printed as a yearly rate: "3% per annum", "2.5% p.a.", "4 % a year", "3% yearly". */
const YEARLY_RATE = /\b(\d{1,2}(?:\.\d+)?\s?%)\s*(?:per\s+annum|p\.\s?a\.?|pa\b|a\s+year|per\s+year|each\s+year|yearly|annually)(?:\s+compound(?:ed)?)?/iu;
/** Words that make the rate about another figure (a sum that decreases, a fund's charge, interest on premiums): those keep
 * "could not be read", as the rate alone does not say the benefit. */
const RATE_OF_SOMETHING_ELSE = /\b(?:pay|pays|paid|payable|sum|insured|assured|amount|decreas\w*|reduc\w*|fund|fees?|charges?|interest|premiums?|values?|surrender|cash|dividends?|coupons?)\b/iu;

/** Whether a passage read for a benefit pays the whole sum insured in words and nothing else that may change it ("Get one
 * lump sum payment of the coverage amount upon diagnosis"): the same test the line below uses for its whole-sum reason. */
export function paysWholeSum(quote: string | null | undefined): boolean {
  const passage = (quote ?? "").normalize("NFKC").trim();
  if (!(passage.length > 0 && passage.length < 255) || !says(passage, WHOLE_SUM_IN_WORDS)) return false;
  const rest = passage.replace(HARMLESS_FIGURES, " ").replace(IN_A_LUMP_SUM, " ").replace(WHOLE_SUM_IN_WORDS, " ");
  return !MAY_STATE_AMOUNT.test(rest) && onlyFiller(rest) && !CHANGES_THE_SUM.test(rest);
}

/** benefitName: the benefit's own name, which may be printed before its share ("Keyhole surgery: 20% of the Sum Assured"). */
export function unreadAmountLine(sourcePage: number | null, quote: string | null | undefined, benefitName?: string | null): string {
  const where = sourcePage ? `page ${sourcePage}` : "the page";
  const passage = (quote ?? "").normalize("NFKC").trim();
  // A stored quote is cut at 260 characters, so a long one may have lost its figure at the cut.
  const whole = passage.length > 0 && passage.length < 255;
  // Each reason takes out only its own words: "waive future premiums and pay the sum insured" keeps "pay the sum insured".
  const base = passage.replace(HARMLESS_FIGURES, " ").replace(IN_A_LUMP_SUM, " ");
  const without = (reason: RegExp) => base.replace(reason, " ");
  const fits = (reason: RegExp, rest: string, extra?: Set<string>, paidAs = true) => whole && says(passage, reason) && !MAY_STATE_AMOUNT.test(rest) && onlyFiller(rest, extra, paidAs);
  if (fits(WAIVES_PREMIUMS, without(WAIVES_PREMIUMS), undefined, false)) return `The passage on ${where} waives future premiums. This benefit pays no amount itself.`;
  // An advance may name, without a figure, the limit the policy sets for it ("not more than the TI/CI limit").
  if (fits(ADVANCE_OF_DEATH_BENEFIT, without(ADVANCE_OF_DEATH_BENEFIT).replace(NAMED_LIMIT, " ")))
    return `The passage on ${where} pays this in advance from the death benefit, so its amount follows the death benefit, within any limit the policy sets.`;
  if (fits(WHOLE_SUM_IN_WORDS, without(WHOLE_SUM_IN_WORDS)) && !CHANGES_THE_SUM.test(without(WHOLE_SUM_IN_WORDS)))
    return `The passage on ${where} pays the whole sum insured, which this document does not print for you. Your amount is on your own policy schedule or certificate.`;
  // One value with another ("the maturity value together with any reversionary bonus") is still a value.
  const valueRest = base.replace(FROM_POLICY_VALUE, " \u0000 ").replace(/\b(?:together\s+with|and)\s+(?:any\s+|all\s+)?(?=\u0000)/gu, " ").replace(LESS_FEES, " ");
  if (fits(FROM_POLICY_VALUE, valueRest, VALUE_FILLER))
    return `The passage on ${where} works this out from the policy's value or the premiums paid at the time, so the document prints no fixed amount for it.`;
  // A table line that stops at its cap ("10% of Prevailing Insured Amount, up to maximum"): the figure wrapped onto the
  // next printed line, which was not read with it.
  // The share it pays is printed in full and is kept, in the row's own words ("10% of Prevailing Insured Amount"); only the
  // maximum is missing, so no amount is worked out from the share.
  if (STOPS_AT_ITS_CAP.test(passage)) {
    const share = shareOf(passage, { name: benefitName });
    if (share) return `Pays ${share.percent}% of ${share.of}, up to a maximum that was not captured from ${where}, so no amount is worked out. The maximum is printed further down ${where}.`;
    return `The passage on ${where} stops before the maximum it pays up to, so no amount is used for it. The maximum is printed further down ${where}.`;
  }
  if (whole && !MAY_STATE_AMOUNT.test(passage)) return `The passage on ${where} describes this in words, with no amount in it.`;
  // A yearly rate and nothing else to pay ("Escalation benefits 3% per annum"): the figure was read; it is a rate, not an
  // amount (live 14 Dec: "could not be read" said of a printed 3%).
  const rate = whole ? YEARLY_RATE.exec(passage) : null;
  const rateRest = rate ? passage.replace(rate[0], " ") : "";
  if (rate && !/\d/.test(rateRest) && !RATE_OF_SOMETHING_ELSE.test(rateRest) && !MAY_STATE_AMOUNT.test(rateRest)) return `The passage on ${where} prints this as a yearly rate (${rate[1].replace(/\s+/g, "")} a year), not an amount, so no amount is worked out from it.`;
  return `The amount on ${where} could not be read.`;
}

/** The benefit's own printed line, with one amount after its name: "Accidental death: S$100,000", "Surgery: up to S$20,000
 * each policy year". It was read, so the Benefits page quotes what follows the name, word for word, and works nothing out
 * from it (TE2 round 157: "could not be read" was said right above such a line). A label that says more than the name
 * ("Death of a child: S$5,000") is quoted with it, so no word that changes the meaning is lost. Null for a passage of more
 * than one line, a table row, a label that doesn't hold the whole name, no amount with a currency sign or code, more
 * than two of them, or a line about a cost, or cover the person doesn't have (Critic on #1463). */
const COST_OR_NO_COVER = /\b(?:deductibles?|excess|co-?(?:pay(?:ment)?s?|insurance)|premiums?|fees?|charges?|levy|tax|gst|discounts?|rebates?|you(?:r\s+share)?\s+(?:must\s+|will\s+|shall\s+)?(?:pay|bear)|(?:paid|payable|borne)\s+by\s+(?:you|the\s+(?:insured|policy\s*holder|patient|member))|not|no|nil|never|without|except|exclu\w+|optional|lapsed?|ended|expired|cancell?ed|terminated|removed|withdrawn|surrendered|previous(?:ly)?|formerly|proposed|examples?|e\.g|illustrat\w+|sample|used|claimed|paid\s+(?:on|to|out))\b/iu;
/** Whose fees a policy pays back, by the name of what is billed: "Surgical fees", "Doctor's consultation charges", "Legal
 * fees", "Course fees if you cannot finish the term" (TE2 round 181). "Policy fee" and "Admin charge" are the household's own cost (TE2 round 176), and so may be a
 * course's: that one needs "up to" before its amount (Critic on #1541). */
const PROVIDER_FEES = /^(?:in-?hospital\s+|daily\s+|pre-?\s?hospital\s+|post-?\s?hospital\s+|specialist\s+)*(?:surgical|surgery|surgeons?(?:['’]s?)?|doctors?(?:['’]s?)?|physicians?(?:['’]s?)?|specialists?(?:['’]s?)?|an(?:a)?esthetists?(?:['’]s?)?|dentists?(?:['’]s?)?|hospital|ward|room(?:\s+(?:and|&)\s+board)?|operating\s+theatre|intensive\s+care|consultation|medical|treatment|laboratory|x-?ray|ambulance|nursing|physiotherapy|legal|funeral|vet(?:erinary)?|(?<theirs>course|tuition|school|college|university|exam(?:ination)?|tournament|race|kennel|cattery|childcare|nursery|camp|class|lesson))(?:\s+(?:consultation|visit|treatment|professional))?\s+(?:fees?|charges?)(?=$|\s+(?:if|when|after|because)\b)/iu;
/** A bill already made out, not a benefit: "Hospital charges: S$8,200 billed on 04/10/2026". */
const THEIR_BILL = /\b(?:your|share|billed|invoice\w*|due|outstanding|owed?|balance|total|on\s+\d)\b/iu;
const MARKED_AMOUNT = /(?:\p{Sc}|\b[A-Z]{1,3}\p{Sc}|\b(?:SGD|USD|MYR|RM|GBP|EUR|HKD|AUD|NZD|CAD|JPY|CNY|IDR|THB|INR|PHP|BND|TWD)\b)\s?\p{Nd}[\p{Nd},.]*\p{Nd}|(?:\p{Sc}|\bRM)\s?\p{Nd}\b/gu;
const EACH_ITS_OWN = /\b(?:less|own\s+share|individuals?|couples?|family|essential|deluxe|under\s+\d|over\s+\d|plans?|options?|tiers?|class(?:es)?|levels?|silver|gold|platinum|basic|standard|premier|adults?|child(?:ren)?|spouse|dependants?|employees?|aged?|death|tpd|disab\w*|illness)\b/iu;
export function printedAmountLine(sourcePage: number | null, quote: string | null | undefined, benefitName: string | null | undefined): string | null {
  const passage = (quote ?? "").trim();
  if (!passage || passage.length >= 200 || /[\n\t|]/.test(passage)) return null;
  // "Arlo Renner - hospital and surgical bills: up to S$100,000 a year": the line opens with who it is for, and is quoted whole.
  const lead = /^\p{Lu}[\p{L}.'\u2019-]*(?:\s+\p{Lu}[\p{L}.'\u2019-]*){1,4}\s*[-\u2013\u2014:]\s+/u.exec(passage)?.[0] ?? null;
  if (lead && !COST_OR_NO_COVER.test(lead) && !EACH_ITS_OWN.test(lead) && printedAmountLine(sourcePage, passage.slice(lead.length), benefitName) && !passage.toLowerCase().startsWith((benefitName ?? "").trim().toLowerCase()))
    return `${sourcePage ? `Page ${sourcePage}` : "The page"} prints \u201c${passage.replace(/[.;,]+$/, "")}\u201d.`;
  const at = /^([^:\p{Nd}]{3,90}?)(?:\s*:\s*|\s+[-–—]\s+)(\S.*)$/u.exec(passage);
  if (!at) return null;
  const words = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const label = words(at[1]), name = words(benefitName ?? "");
  // What is said after the fee's name ("Course fees if you cannot finish the term: up to S$20,000"), read for a cost or a bill.
  const billed = PROVIDER_FEES.exec(at[1].trim()), limit = !billed?.groups?.theirs || /^(?:up\s+to|max(?:imum|\.)?(?:\s+of)?)\s/iu.test(at[2]);
  const fees = billed && limit && name.length >= words(billed[0]).length ? billed[0] : null, rest = fees ? `${at[1].trim().slice(fees.length)} ${at[2]}` : passage;
  if (!name || !(label === name || label.startsWith(name + " ")) || COST_OR_NO_COVER.test(rest) || (fees && THEIR_BILL.test(rest))) return null;
  const printed = at[2].trim().replace(/[.;,]+$/, "");
  if (/:/.test(printed) || /[.;]\s/.test(printed)) return null;
  // Two amounts of the one benefit ("up to US$1,500, and US$300 for any one item") are quoted together, with its name. Never
  // bare columns ("S$10,000 S$20,000") or one amount for each plan, age or person, or less the person's own share (TE2 round 183).
  const amounts = [...printed.matchAll(MARKED_AMOUNT)];
  if (!amounts.length || amounts.length > 2) return null;
  if (amounts.length === 2 && (EACH_ITS_OWN.test(passage) || !/\p{L}{2,}|^\s*\($/u.test(printed.slice(amounts[0].index + amounts[0][0].length, amounts[1].index).trimEnd()))) return null;
  return `${sourcePage ? `Page ${sourcePage}` : "The page"} prints “${label === name && amounts.length === 1 ? printed : passage.replace(/[.;,]+$/, "")}”.`;
}
