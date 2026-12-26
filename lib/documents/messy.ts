/**
 * Round 10: reading the documents real families upload -- phone photos taken
 * sideways or upside down, scans with no text layer, three policies in one
 * PDF, pages out of order, the same schedule as a photo and as a PDF, insurer
 * letters, claim decisions, hospital bills, app screenshots and the family's
 * own notes. Plain code only (no I/O, no model): every rule here reads what is
 * printed, so the same upload is always read the same way.
 */
import type { PdfPage } from "./pdf";
import { maskDotGroupedFigures, maskPrefixLetterMisreads, thousandsStyle } from "./currency-misread";

// ---------------------------------------------------------------------------
// What kind of paper this is
// ---------------------------------------------------------------------------
/** Uploads that are not policies: they never create cover, benefits, ledger rows or premiums. */
export type CorrespondenceRole = "insurer_letter" | "claim_decision" | "medical_bill" | "app_screenshot" | "personal_notes";
export const NON_COVER_ROLES: ReadonlySet<string> = new Set<CorrespondenceRole>(["insurer_letter", "claim_decision", "medical_bill", "app_screenshot", "personal_notes"]);
/** Payment papers: they state premiums, not cover. */
export const PAYMENT_ROLES: ReadonlySet<string> = new Set(["premium_receipt", "renewal_statement", "annual_statement"]);
/** Roles intake never reads into the benefit table or the ledger (lib/rag/ingest.ts); Home does not wait for them. */
export const NO_COVER_READING_ROLES: readonly string[] = [...PAYMENT_ROLES, ...NON_COVER_ROLES];
/** An annual statement whose reading confirmed one person's own cover with its printed amount (a super fund's "Annual
 * Member Statement" printing Death and TPD cover of A$450,000) holds that cover as well as payments, and is read for it
 * like a schedule (TE2 round 59 #2: insurance held in super was lost, and it is often the only paper). Stored on its
 * reading (extracted_json) by intake, so a statement read before this rule changes only when it is read again. Never a
 * receipt or a renewal notice: those state what is paid, beside a schedule that holds the cover. */
export const HOLDS_COVER_KEY = "statementHoldsCover";
export function statementHoldsCover(e: { documentRole: string | null; personalCoverageConfirmed: boolean; insuredPeople: { coverages: { amount: number | null; category?: string | null }[] }[] }): boolean {
  return e.documentRole === "annual_statement" && e.personalCoverageConfirmed
    && e.insuredPeople.some((p) => p.coverages.some((c) => c.amount != null && !ACCOUNT_VALUE.test(c.category ?? "")));
}
/** A coverage category that is the account's or policy's worth, never cover (only the category: a plan's own name may
 * hold "Savings" and still pay a death benefit): a policy, cash, surrender, fund or account
 * value, a balance, bonuses or a maturity amount (Critic #1093 LOW: a value alone made a statement read for cover). */
const ACCOUNT_VALUE = /\b(?:(?:policy|cash|surrender|fund|account|unit|investment|maturity)\s+values?|balance|bonus(?:es)?|dividends?|maturity|savings|investments?)\b/i;
/** Whether intake skips reading a document for cover: a role in NO_COVER_READING_ROLES, unless it is a statement that holds cover. */
export function readsNoCover(role: string | null | undefined, holdsCover: boolean): boolean {
  return NO_COVER_READING_ROLES.includes(role ?? "") && !holdsCover;
}
/** The same in SQL, for a policies row `alias` and the roles parameter `param` (NO_COVER_READING_ROLES). */
export function noCoverReadingSql(alias: string, param: string): string {
  return `(coalesce(${alias}.document_role,'')=ANY(${param}::text[]) AND coalesce(${alias}.extracted_json->>'${HOLDS_COVER_KEY}','')<>'true')`;
}
/** In household words. */
export const ROLE_WORDS: Record<CorrespondenceRole, string> = {
  insurer_letter: "a letter from the insurer",
  claim_decision: "the insurer's decision on a claim",
  medical_bill: "a hospital or medical bill",
  app_screenshot: "a screenshot of the insurer's app",
  personal_notes: "your own notes",
};

const FURNITURE = /DPTEST-|^[A-Za-z0-9+/=]{40,}$|^:DPTEST/;
/** The page's printed lines, without blank lines or synthetic-test furniture. */
export function printedLines(text: string): string[] {
  return String(text ?? "").replace(/DPTEST-EXTRACTION:[\s\S]*?:DPTEST-END/g, "").split("\n").map((l) => l.trim()).filter((l) => l && !FURNITURE.test(l));
}
const TITLE = /\b(?:policy schedule|schedule of (?:insurance|benefits)|certificate of (?:group )?insurance|policy contract|renewal certificate|certificate of renewal|annual (?:policy )?statement|policy wording|product summary|benefit (?:illustration|summary)|policy information page)\b/i;

/** A title on a line of its own. "SCHEDULE PAGE" is one only here: a letter that says "your revised schedule page will
 * follow" is still a letter (TE #160 F3). */
const TITLE_LINE = new RegExp("^(?:" + TITLE.source + "|\\bschedule page\\b)(?:\\s*\\(continued\\))?$", "i");

/** The words a printed person's name is never made of: a value such as "Refer To Page 2", "To Be Advised" or "Plan Holder
 * And Spouse" names nobody. */
const NOT_A_NAME = /\b(?:and|or|of|the|to|be|see|refer|as|per|by|for|plan|holder|spouse|member|members|employee|employees|child|children|dependants?|name|insured|assured|owner|advised|page|schedule|policy|sample|specimen|any|all|each|every|who|whose|which|payable|amount|sum|ltd|limited|pte|plc|inc|bhd|berhad|sdn|llp|llc|company|co|corporation|union|association|society|trust|bank|insurance|date|birth|gender|sex|age|aged|signature|class|occupation|nric|id|identity|number|no|smoker|status|relationship|nationality|address|premium|benefit|benefits|cover|signed|main|joint|second|life|not|applicable|confirmed|self)\b/i;
/** A label that starts its line ("LIFE INSURED", "Policy Owner :", "Assured\t:") and the value beside it, up to the next
 * column. */
const PERSON_CELL = /^(?:life\s+insured|life\s+assured|insured(?:\s+person)?|assured|policy\s*owner|policy\s*holder|owner|name\s+of\s+(?:the\s+)?insured)\s*(?:[:：]\s*|\t+\s*:?\s*|\s{2,})([^\t]+?)(?:\t|\s{2,}|$)/i;
/** A person's name as printed: two to five words of letters, each starting with a capital letter, except the particles a
 * name may carry in between ("Siti Aminah binti Ahmad", "Kumar a/l Rajan", "Jan van Dijk"). */
const NAME_PARTICLE = /^(?:bin|binti|bte|bt|a\/l|a\/p|s\/o|d\/o|van|von|der|den|de|da|das|dos|del|della|di|du|le|la|al|el|ibn)$/i;
function nameShaped(value: string): boolean {
  const words = value.replace(/,/g, " ").split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.length <= 5 && /^[A-Z]/.test(words[0]) && /^[A-Z]/.test(words[words.length - 1])
    && words.every((w) => /^[A-Z][A-Za-z.'’-]*$/.test(w) || NAME_PARTICLE.test(w));
}

/** A page that is a policy's own schedule: a schedule title on one of its first four lines ("Policy Schedule",
 * "SCHEDULE PAGE"), the policy's own number beside its label, and a person's name in a cell that starts with a person
 * label ("LIFE INSURED  Lim Wei Jie"). A pack that sends the schedule behind a cover letter and before the contract
 * wording holds one. Default-safe (TE #160 F1, F2): a wording's "Schedule of Benefits", a value that is not a name
 * ("Refer to page 2", "Plan holder and spouse", "Sum Assured payable on death"), a company, a group or master policy, and
 * a specimen or sample page are not one. Returns its page number, or null. */
export function schedulePage(pages: Pick<PdfPage, "pageNumber" | "text">[]): number | null {
  const SCHEDULE_LINE = /^(?:policy schedule|schedule page|schedule of insurance)(?:\s*\(continued\))?(?:\s+[^\x00-\x7F].*)?$/i;
  const OWN_NUMBER = /\bpolicy\s+(?:number|no\.?)\s*[:#.]?\s*([A-Z0-9][A-Z0-9-]{5,})/i;
  const LONE_NUMBER = /^[A-Z0-9][A-Z0-9-]{5,}$/i;
  // A real number: four or more digits ("XXXXXXXX", "to be issued" and a blank are not one) (Critic R289 H1).
  const realNumber = (x: string) => (x.match(/\d/g) ?? []).length >= 4;
  // An endorsement that reissues the schedule page says so ("Endorsement No. 3", "this endorsement") on or before that
  // page: it stays an endorsement (Critic R289 M1). An endorsement attached after the schedule is part of the pack (TE G1).
  const ENDORSED = /\bendorsement\s+(?:no\.?|number)\s*\d|\bthis\s+endorsement\b/i;
  for (const p of [...pages].sort((a, b) => a.pageNumber - b.pageNumber)) {
    if (ENDORSED.test(p.text)) return null;
    const lines = printedLines(p.text);
    if (!lines.slice(0, 4).some((l) => SCHEDULE_LINE.test(l))) continue;
    if (/\b(?:specimen|sample|illustrat(?:ion|ive)|dummy|quotation)\b/i.test(p.text) || /\b(?:group|master)\b(?:\s+\w+){0,2}\s+polic(?:y|ies)\b/i.test(p.text)) continue;
    const numbered = lines.some((l, i) => {
      if (!/\bpolicy\s+(?:number|no\.?)\b/i.test(l)) return false;
      const own = OWN_NUMBER.exec(l)?.[1];
      if (own) return realNumber(own);
      // "2492015437" above or below a "POLICY NUMBER" line of its own.
      return /^policy\s+(?:number|no\.?)$/i.test(l) && [lines[i - 1], lines[i + 1]].some((x) => !!x && LONE_NUMBER.test(x) && realNumber(x));
    });
    if (!numbered) continue;
    const named = lines.some((l) => {
      const value = PERSON_CELL.exec(l)?.[1]?.trim();
      return !!value && nameShaped(value) && !NOT_A_NAME.test(value);
    });
    if (named) return p.pageNumber;
  }
  return null;
}

/** The label a bill or a claim paper prints its patient under, at the start of a line or of a column. */
const PATIENT_LABEL = /(?:^|\t|\s{2,})(?:patient(?:['’]?s)?(?:\s+(?:full\s+)?name)?|name\s+of\s+(?:the\s+)?patient)\s*(?:[:：]\s*|\t+\s*:?\s*|\s{2,}|$)/i;
/** What follows the name on the same line: another label, a number or a bracket. */
const AFTER_PATIENT = /\s*(?:[\t(\d:：|]|\s{2,}|\b(?:nric|fin|dob|d\.o\.b|mrn|hrn|passport|ward|visit|bill|invoice|doctor|dr|admitted|admission|discharged?|tel|phone|email|room|bed|date|age|sex|gender|id|payer|payor|guarantor|case|account|acct|company|employer|address|policy|insurer|attending|consultant|physician|specialist|surgeon|block|blk|unit|nationality|mobile|contact|registration|reference|ref|receipt|relationship|occupation|responsible)\b).*$/iu;
/** A patient's class or share of the bill, printed where a name could stand ("Patient: Private Paying"). */
const NOT_A_PATIENT = /\b(?:patients?|private|subsidi[sz]ed|resident|citizen|foreign(?:er)?|paying|pays?|paid|share|portion|responsibility|surgery|walk-?in|walk|new|existing|returning|cash|outpatient|inpatient|copy|details|information|particulars|account|total|charges?|clinic|hospital|polyclinic|medical|department|dept|emergency|centre|center|services?|laboratory|pharmacy|physician|doctor|referring|corporate|client|customer|records?|day\s+case|adult|male|female|thank|payer|guarantor)\b/i;
/** A bill's own item under an empty label ("Patient Name" / "Consultation Fee"): every word is one of these. One alone may be
 * a name ("Tan Fee Ling"). */
const BILL_ITEM = /^(?:fees?|charges?|costs?|consultations?|medicines?|medications?|drugs?|treatments?|procedures?|prescriptions?|injections?|vaccinations?|vaccines?|tablets?|capsules?|supplies|consumables|physiotherapy|dental|screening|x-?rays?|ultrasound|scans?|tests?|blood|panel|chest|wound|laboratory|diagnos\w*|therapy|dressings?|description|quantity|qty|unit|price|subtotal|sub-total|total|amounts?|gst|vat|discounts?|deposit|balance|items?|review|follow-?up|gp|specialist|doctor(?:'s)?|professional|admin(?:istration)?|registration|surcharges?|sessions?|physio|mri|ct|ecg|urine|pressure|check|health|stool|cough|antibiotics?|eye|ear|nasal|skin|pain|of|and|for|the|&)$/i;
/** A last word that no surname is: "Paracetamol Tablets", "Amoxicillin Syrup", "Lumbar X-Ray". "Fee", "Price" and "Test" may end a name. */
const ENDS_AS_ITEM = /\s(?:swabs?|jabs?|drops|packages?|tablets?|capsules?|syrup|ointment|lotion|cream|inhaler|injections?|x-?rays?|ultrasound|scans?|sessions?|consultations?|medications?|medicines?|vaccin(?:es?|ations?)|dressings?|physiotherapy|surcharges?|charges)$/i;
/** A vet's bill: its patient is an animal, often printed with its owner's family name ("Patient: Biscuit Tamsin"). */
const VET = /\b(?:veterinar(?:y|ian)|vet(?:s|\s+(?:clinic|hospital|practice|surgery|centre|center))|animal\s+(?:clinic|hospital|medical)|species|breed|microchip)\b/i;
const PATIENT_TITLE = /^(?:mr|mrs|ms|miss|mdm|madam|master|mstr|dr)\.?\s+/i;
/** The people a bill or claim paper prints as its patient ("Patient: Tara Selvam", "Patient Name" over the name on the
 * next line), each once. Two or more words shaped like a name, in letters of any language; anything else names nobody.
 * `known` are the people the reader found: a line that starts with one of them is theirs, whatever follows on it. */
export function patientsNamed(pages: Pick<PdfPage, "text">[], known: string[] = []): string[] {
  const found = new Map<string, string>();
  if (pages.some((p) => VET.test(p.text))) return [];
  for (const page of pages) {
    const lines = printedLines(page.text);
    lines.forEach((line, i) => {
      const label = PATIENT_LABEL.exec(line);
      if (!label) return;
      const beside = line.slice(label.index + label[0].length);
      const value = (beside.trim() ? beside : label.index === 0 ? lines[i + 1] ?? "" : "").trim().replace(PATIENT_TITLE, "");
      const plain = value.replace(/\s+/g, " ").toLowerCase();
      const read = known.find((k) => plain.startsWith(k.toLowerCase()) && !/^[\p{L}\p{M}'’-]/u.test(plain.slice(k.length)));
      if (read) { found.set(read.toLowerCase(), read); return; }
      const after = AFTER_PATIENT.exec(value);
      // Another label runs on after the name ("Oriel Tamsin Next Kin: ..."): where the name ends is not printed.
      if (after && /^\s*[:：]/.test(after[0])) return;
      const name = (after ? value.slice(0, after.index) : value).replace(/[\s,.;-]+$/, "");
      if ((name.match(/,/g) ?? []).length > 1) return;
      const words = name.replace(/,/g, " ").split(/\s+/).filter(Boolean);
      if (words.length < 2 || words.length > 7 || NOT_A_NAME.test(name) || NOT_A_PATIENT.test(name) || words.every((w) => BILL_ITEM.test(w)) || ENDS_AS_ITEM.test(name)) return;
      if (!words.every((w) => /^\p{Lu}[\p{L}\p{M}.'’-]*$/u.test(w) || NAME_PARTICLE.test(w)) || !words.some((w) => /\p{L}[\p{L}\p{M}]/u.test(w))) return;
      found.set(words.join(" ").toLowerCase(), words.join(" ") === name ? name : name.replace(/\s+/g, " "));
    });
  }
  return [...found.values()];
}

/** Letters, claim decisions, bills, app screenshots and notes, by what the page itself prints; null for anything else. */
/** A claim decision titled so on its first lines, with no letter salutation or amount (TE2 round 127 #2: "Claim Decision",
 * "Claim No.", "We regret that this claim is not payable." was filed as a plain letter). Only a title line: "how we make
 * a claim decision" in a guide is not one. */
const CLAIM_DECISION_TITLE = /^\s*(?:notice\s+of\s+)?(?:(?:your|the)\s+)?claims?\s+(?:decision|outcome|result|assessment\s+(?:result|outcome)|rejection|repudiation|declinature|settlement|approval)(?:\s+(?:letter|notice|advice))?\s*$|^\s*decision\s+on\s+(?:your\s+)?claim\s*$/i;
const CLAIM_NUMBER_VALUE = /\bclaim\s+(?:number|no\.?|reference|ref\.?)\s*[:#]?\s*[A-Z0-9][A-Z0-9\/-]{3,}/i;
const DECISION_PHRASE = /\b(?:unable to (?:admit|accept|pay)|regret|not (?:payable|admissible|covered)|declin(?:e|ed|ing)\b|reject(?:ed|ion)?\b|repudiat\w+|amount payable|we are pleased to|has been (?:approved|admitted|settled|paid))/i;
const WORDING_MARKER = /^\s*(?:contents|table of contents|definitions|exclusions|general (?:conditions|provisions)|terms and conditions|policy wording)\b|\bpolicy wording\b|\bterms and conditions\b/im;
/** The title route: "Claim Decision" as the first or second line of page 1, a claim number with its value and a decision
 * phrase within the next 12 lines, and no wording or brochure markers on the page (Critic, PR 1312: a contents list's
 * "Claim Settlement" line or a brochure's "Claim Approval" heading is no decision). */
function titledClaimDecision(page: string): boolean {
  const lines = printedLines(page);
  const at = lines.slice(0, 2).findIndex((l) => CLAIM_DECISION_TITLE.test(l));
  if (at < 0 || WORDING_MARKER.test(lines.join("\n"))) return false;
  const near = lines.slice(at + 1, at + 13).join("\n");
  return CLAIM_NUMBER_VALUE.test(near) && DECISION_PHRASE.test(near);
}
export function correspondenceRole(pages: Pick<PdfPage, "text" | "legibility">[]): CorrespondenceRole | null {
  const first = pages.slice(0, 6).map((p) => printedLines(p.text).join("\n")).join("\n");
  const head = printedLines(pages[0]?.text ?? "").slice(0, 12);
  const headText = head.join("\n");
  const titled = TITLE.test(headText);
  const letter = isLetter(first);
  // A decision on a claim: its claim number and what was decided.
  if (/\bclaim (?:number|no\.?|reference|ref\.?)\b/i.test(first)
    && /\b(?:unable to (?:admit|accept|pay)|regret|not (?:payable|admissible|covered)|declin(?:e|ed|ing)\b|reject(?:ed|ion)?\b|repudiat\w+|amount payable|we are pleased to|has been (?:approved|admitted|settled|paid))/i.test(first)
    && (letter || /\bamount (?:claimed|payable|approved)\b/i.test(first) || titledClaimDecision(pages[0]?.text ?? ""))) return "claim_decision";
  // A hospital or clinic bill: a bill or invoice number, or its title, and a patient.
  if ((/^(?:final bill|tax invoice|hospital bill|interim bill|final bill\s*\/\s*tax invoice|invoice)\b/im.test(headText) || /\b(?:bill|invoice) (?:number|no\.?)\b/i.test(first) || /\bamount payable by (?:the )?patient\b/i.test(first))
    && /\b(?:patient|admission|admitted|discharge|ward)\b/i.test(first) && !titled) return "medical_bill";
  // A phone screenshot of an insurer's app: the status bar (a clock, the battery) and the app's own navigation.
  if (pages.length === 1 && /^\d{1,2}:\d{2}\b/.test(head[0] ?? "") && /\b\d{1,3}\s?%/.test(head.slice(0, 2).join(" "))
    && /\b(?:my polic(?:y|ies)|view (?:policy|policies|policy documents)|home\s+polic(?:y|ies)\s+claims|in force)\b/i.test(first)) return "app_screenshot";
  // The family's own notes: typed ("my notes", "to do") or handwritten (the reader could only partly read it).
  if (!titled && (/\b(?:my|our) (?:own )?(?:insurance |policy |family )?notes\b|\bnotes? (?:for|to) (?:myself|self)\b|^\s*to[- ]do\b/im.test(headText) || /\bnot from the insurer/i.test(first))) return "personal_notes";
  if (!titled && pages.length <= 3 && pages.some((p) => p.legibility === "poor") && !/\b(?:policy|certificate) (?:no\.?|number)\b/i.test(first)) return "personal_notes";
  // A cover letter sent with the policy itself ("Your policy is now ready", then the policy schedule on page 3) is the
  // policy, not correspondence: a later page that opens with a line that IS a document title encloses that document.
  const enclosesDocument = pages.slice(1, 6).some((p) => printedLines(p.text).slice(0, 4).some((line) => TITLE_LINE.test(line)));
  // Any other letter -- unless it is a notice the policy's own status rests on (renewal, premium due, lapse, receipt).
  if (letter && !titled && !enclosesDocument && !/\b(?:renewal notice|premium notice|premium reminder|notice of lapse|lapsed|grace period|reinstate\w*|official receipt|premium receipt|certificate)\b/i.test(first)) return "insurer_letter";
  return null;
}

const isLetter = (text: string) => /^\s*dear\s+(?:mr|mrs|ms|mdm|madam|dr|sir|customer|policy\s?holder|valued)\b|^\s*dear\s+[A-Z][\p{L}'’-]+/imu.test(text)
  && /\byours (?:sincerely|faithfully|truly)\b|^\s*(?:best |kind |warm )?regards\b/im.test(text);
// The only ways a status notice may name a schedule or certificate: as a reference to the one the household already
// holds ("please refer to your policy schedule", "keep this with your certificate of insurance", "your policy schedule is
// unchanged", "Policy schedule: no change"). Allow-list (Critic R330 H1): any other mention ("REVISED POLICY SCHEDULE",
// "Policy Schedule No. 2", "your updated policy schedule is enclosed", "serves as your certificate") means the document
// may carry the schedule itself, and it keeps the old rules.
const DOC_NAME = String.raw`(?:policy schedule|schedule|certificate of insurance)`;
// A reference ends its sentence (at . ! ? or the end of the text, never at a wrapped line, ";" or ",": TE #184 round 5), or
// ends with a known tail: "see your policy schedule attached", "refer to the policy
// schedule enclosed" and "the changes in your policy schedule are as follows" point at an enclosed schedule (Critic R332 H1).
const REFERENCE_END = String.raw`(?:\s+(?:for\s+(?:full\s+|more\s+)?(?:details|information)|for\s+the\s+(?:benefits|cover)(?:\s+that\s+(?:has|have)\s+ended)?|(?:has\s+)?ended(?:\s+on\s+\d{1,2}\s+[A-Za-z]+\s+\d{4})?))?(?=\s*(?:[.!?]|$))`;
const REFERENCE_PHRASES = [
  new RegExp(String.raw`\b(?:refer(?:ring)?\s+to|keep\s+(?:this|it)\s+(?:together\s+)?with|as\s+(?:shown|stated|set\s+out)\s+in|see|check)\s+(?:your|the)\s+(?:existing\s+|current\s+)?` + DOC_NAME + String.raw`\b` + REFERENCE_END, "gi"),
  new RegExp(String.raw`\b(?:your|the)\s+` + DOC_NAME + String.raw`\s+(?:is\s+unchanged|remains\s+(?:valid|the\s+same|unchanged)|stays\s+the\s+same|no\s+longer\s+applies|is\s+no\s+longer\s+valid)` + REFERENCE_END, "gi"),
  new RegExp(String.raw`\bpolicy\s+schedule\s*:\s*no\s+change` + REFERENCE_END, "gi"),
  // An opening clause: "As shown in your policy schedule, premium S$99.00 was due on 1 March 2026."
  new RegExp(String.raw`\bas\s+(?:shown|stated|set\s+out)\s+in\s+(?:your|the)\s+` + DOC_NAME + String.raw`\s*,`, "gi"),
  // "The cover in your policy schedule ended on 1 March 2026."
  new RegExp(String.raw`\b(?:cover|benefits?)\s+(?:in|under)\s+(?:your|the)\s+` + DOC_NAME + REFERENCE_END, "gi"),
  // "Your cover continues on the terms of your policy schedule." (TE2 round 139 #1: a reinstatement letter was filed as
  // the schedule it points to.)
  new RegExp(String.raw`\b(?:on|under|in\s+accordance\s+with|subject\s+to)\s+the\s+(?:same\s+|existing\s+)?terms(?:\s+and\s+conditions)?\s+(?:of|in|set\s+out\s+in|shown\s+in)\s+(?:your|the)\s+(?:existing\s+|current\s+)?` + DOC_NAME + REFERENCE_END, "gi"),
];
const DOCUMENT_ITSELF = /\b(?:policy schedule|schedule of (?:insurance|benefits)|schedule page|certificate of (?:group )?insurance|certificate (?:no\.?|number)|insurance certificate|renewal certificate|certificate of renewal|policy certificate|policy contract|policy wording|policy information page|endorsement|serves as)\b|(?<!\b(?:payment|premium|instalment)\s)\bschedule\b/im;
const NOTICE_TITLE = String.raw`^(?:(?:final|first|second|overdue)\s+)?(?:notice of (?:policy\s+)?(?:lapse|reinstatement|renewal|termination)|(?:policy\s+)?lapse (?:notice|notification)|premium (?:reminder|notice|due notice)|(?:reminder\s*:\s*)?premium overdue|grace period (?:reminder|notice)|renewal notice|reinstatement(?: notice| of (?:your |the )?policy)?|notis peringatan premium|notis luput(?: polisi)?|official receipt|premium receipt|payment receipt|payment acknowledge?ment)`;
// "Confirmation of Reinstatement" heads a page the insurer prints about the policy's status (TE2 round 139 #1, on #1339: the
// headed page with the policy's fields and no greeting was filed as the schedule). Only a page that greets no one: a
// letter so headed ("Dear …") is left to the letter rules and the reader, as before (r7: the reader's "letter from the
// insurer" became a notice listed among the policies).
const UNGREETED_NOTICE_TITLE = /^(?:confirmation of (?:policy\s+)?reinstatement|(?:policy\s+)?reinstatement confirmation)(?:\s*[-–—:/]\s*(?:(?:policy\s+(?:no\.?|number)\s*:?\s*)?[A-Z0-9-]*\d{4}[A-Z0-9-]*|\d{1,2}[\s/-]\w+[\s/-]\d{2,4}))?$/i;
const NOTICE_TITLE_LINE = new RegExp(NOTICE_TITLE + String.raw`(?:\s*[-–—:/]\s*[^.;]{0,60})?$`, "i");
// Beside a page of policy particulars only a bare title, or one followed by a policy number or a date, is a title: a
// field line ("Premium Reminder - by email and SMS") is not (TE #184 S11). A bilingual title ("NOTIS PERINGATAN PREMIUM /
// PREMIUM REMINDER") is a title.
const NOTICE_TITLE_STRICT = new RegExp(NOTICE_TITLE + String.raw`(?:\s*[-–—:/]\s*(?:` + NOTICE_TITLE.slice(1) + "|" + String.raw`(?:policy\s+(?:no\.?|number)\s*:?\s*)?[A-Z0-9-]*\d{4}[A-Z0-9-]*|\d{1,2}[\s/-]\w+[\s/-]\d{2,4}))?$`, "i");
// What happened to this policy, never a term a schedule prints ("Grace period: 30 days", "a lapsed policy may be
// reinstated within 2 years") (Critic R331 H1): a letter without a notice title needs one of these.
const STATUS_EVENT = /\b(?:has|have|had)\s+(?:now\s+)?(?:lapsed|been\s+(?:reinstated|terminated|cancelled))\b|\blapsed\s+on\b|\bwas\s+(?:reinstated|terminated)\b|\breinstated\s+with\s+effect\b|\bnot\s+(?:been\s+)?(?:received|paid)\b|\bwas\s+due\s+on\b|\bis\s+(?:now\s+)?(?:in|within)\s+(?:the|its)\s+(?:\d+-day\s+)?grace\s+period\b|\bgrace\s+period\s+(?:ends|will\s+end|expires)\b|\boverdue\b|\bwe\s+have\s+received\s+(?:your\s+)?(?:premium|payment)\b/i;
// What happened to the policy outweighs the payment words a notice also prints ("the renewal premium was not received",
// "an official receipt will be sent once paid"): such a notice is never payment evidence (TE #184).
// Grace-period wording alone does not demote a renewal notice: many print theirs (TE #184 R1).
const LAPSE_OR_DUE = /\b(?:laps(?:e|ed|es|ing)|reminder|overdue|terminat\w+|reinstat\w*|luput|peringatan|not (?:been )?(?:received|paid))\b/i;
// A receipt that only promises one ("will be sent once paid") records no payment.
const NO_PAYMENT_YET = /\bnot\s+(?:been\s+)?(?:received|paid)\b|\bwill\s+be\s+(?:sent|issued)\b|\bonce\s+(?:paid|payment)\b|\bupon\s+payment\b/i;
// A sentence that records a payment: "Received with thanks S$88.20", "Amount received: RM 180.00", "S$99.00 received". A
// footnote ("premiums not received by the due date may lapse") or a promise ("a copy will be sent") does not undo it (TE #184 R4/R5).
// Lines and sentences; "No." and "Ref." are abbreviations, not sentence ends ("Your cheque no. 004512 ... was returned").
const SENTENCE_BREAK = /\n|(?<=[.!?])(?<!\b(?:[Nn][Oo]|[Rr]ef|[Aa]cc|[Aa]\/[Cc])\.)\s+/;
const PAID_AMOUNT = /(?:S\$|(?<![A-Za-z])(?:SGD|RM|MYR|GBP|USD)|£|US\$)\s?\d[\d,]*(?:\.\d{2})?/i;
const PAID_PHRASE = /\breceived\s+with\s+thanks\b|\b(?:amount|premium|payment|sum)\s+(?:received|paid)\b|\bwe\s+have\s+received\b|\b(?:has|have)\s+been\s+(?:received|paid)\b|\b(?:was|were)\s+(?:received|paid)\s+on\b|\breceived\s+on\s+\d|\breceived\s+from\b[^.]{0,80}\bthe\s+sum\s+of\b|\backnowledge\s+receipt\s+of\b|\bthank\s+you\s+for\s+your\s+payment\s+of\b/i;
// A payment undone undoes the receipt (TE #184 R23): only a sentence that says this payment was undone, never a
// standard footnote ("Cheques returned unpaid will incur a charge", "If your cheque is dishonoured", "Premiums are not
// refunded if you cancel") (TE #184 R24-R27).
const UNDONE_EVENT = /\b(?:this|your|the)\s+(?:payment|cheque|premium|giro\s+deduction|transaction)\b(?:[^.]|\.(?=\s?\d)){0,80}?\b(?:was|has\s+been|have\s+been|were)\s+(?:reversed|dishono(?:u)?red|returned|bounced|rejected|refunded|unsuccessful|cancelled)\b/i;
const CONDITIONAL = /\b(?:if|will|would|may|might|are\s+not|is\s+not|incurs?|charges?|fees?|unless|any)\b/i;
const undone = (text: string) => text.split(SENTENCE_BREAK).some((l) => UNDONE_EVENT.test(l) && !CONDITIONAL.test(l));
const positiveAmount = (l: string) => [...l.matchAll(new RegExp(PAID_AMOUNT.source, "gi"))].some((m) => Number(m[0].replace(/[^\d.]/g, "")) > 0);
const NOT_PAID = /\bnot\s+(?:been\s+)?(?:received|paid)\b|\b(?:once|when|if|upon)\s+(?:paid|payment|received)\b|\b(?:to\s+be|must\s+be|should\s+be|is\s+to\s+be)\s+paid\b|\bdishono(?:u)?red\b|\b(?:returned|reversed|bounced|rejected|unsuccessful)\b/i;
const recordsPayment = (text: string) => {
  if (undone(text)) return false;
  const lines = text.split("\n");
  const sentences = text.split(SENTENCE_BREAK);
  if (sentences.some((l) => positiveAmount(l) && PAID_PHRASE.test(l) && !NOT_PAID.test(l))) return true;
  // "Amount Received" above "S$88.20" (a label-above-value layout: TE #184 R14).
  return lines.some((l, i) => /^\s*(?:amount|premium|payment)\s+(?:received|paid)\s*:?\s*$/i.test(l) && positiveAmount(lines[i + 1] ?? "")) && !NOT_PAID.test(text.replace(/premiums?\s+not\s+received\s+by\s+the\s+due\s+date[^.]*\./gi, " "));
};
const RECEIPT_WORDS = /\b(?:(?:premium|official|payment) receipt|payment acknowledge?ment)\b/i;
const noticeLetter = (text: string) => /^\s*dear\s+\S|^\s*tuan\s*\/\s*puan\b/im.test(text)
  && /\byours (?:sincerely|faithfully|truly)\b|^\s*(?:best |kind |warm )?regards\b|^\s*(?:many thanks|thank you|sincerely|yang benar|yang ikhlas)\b|\bcomputer[- ]generated (?:letter|notice)\b/im.test(text);

/** A short notice about the policy's status (a lapse notice, a premium reminder, a reinstatement, a renewal notice, a
 * receipt) that only refers to the policy schedule ("please refer to your policy schedule"): it is not the schedule. It
 * is titled as a notice on a line of its own near its top, or it is a letter that says what happened to the policy.
 * Default-safe: a document of more than three pages, one that names a schedule, certificate, wording or endorsement in
 * any way other than a known reference phrase, or one holding a policy's own schedule page is never one. */
export function statusNotice(pages: Pick<PdfPage, "text">[]): boolean {
  if (!pages.length || pages.length > 3) return false;
  const lines = pages.flatMap((p) => printedLines(p.text));
  const text = lines.join("\n");
  if (DOCUMENT_ITSELF.test(REFERENCE_PHRASES.reduce((t, re) => t.replace(re, " "), text))) return false;
  if (schedulePage(pages.map((p, i) => ({ pageNumber: i + 1, text: p.text }))) != null) return false;
  // What the pages carry decides before any wording (Critic R334): a later page with a policy's own particulars is an
  // enclosed schedule, whatever the letter calls it, and on page 1 only a notice title outweighs them.
  if (pages.slice(1).some((p) => policyParticulars(p.text))) return false;
  // Whatever its layout ("Insured Name", "Coverage", a header row, a benefit table), a later page that adds a money figure
  // or a number page 1 does not print carries something of its own, unless it is a payment or notes page (Critic R335, R337).
  const own = new Set(figuresOf(pages[0].text));
  if (!pages.slice(1).every((p) => noticePage(p.text, own))) return false;
  const head = printedLines(pages[0].text).slice(0, 12);
  const ungreetedTitle = (l: string) => UNGREETED_NOTICE_TITLE.test(l) && !/^\s*dear\b/im.test(text);
  if (policyParticulars(pages[0].text)) return head.some((l) => NOTICE_TITLE_STRICT.test(l) || ungreetedTitle(l));
  if (head.some((l) => NOTICE_TITLE_LINE.test(l) || ungreetedTitle(l))) return true;
  // A letter without a notice title that sends something with it ("attached", "enclosed", "overleaf") may send the schedule.
  if (/\benclos\w*|\battach\w*|\boverleaf\b|\bherewith\b|\bfollows?\b|\bbelow\b/i.test(text)) return false;
  return noticeLetter(text) && STATUS_EVENT.test(text);
}

/** Every money figure (any currency amount, "200K") and every number or reference of five or more characters that holds
 * four digits in a row ("123-456789-0", "KL-55012345"); a bare four-digit year or hotline prefix is not one. */
function figuresOf(text: string): string[] {
  const out = moneyOf(text);
  for (const m of text.matchAll(/\b[A-Z0-9][A-Z0-9-]*\d{4,}[A-Z0-9-]*\b/gi)) out.push(m[0].toUpperCase());
  return out;
}
/** Every money figure a page prints, as a plain number ("S$200K" and "S$200,000" are both "200000"). */
function moneyOf(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:S\$|US\$|£|\$|(?<![A-Za-z])(?:SGD|RM|MYR|GBP|USD))\s?(\d[\d,]*(?:\.\d{1,2})?)\s*(k\b)?|\b(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?)\b/gi))
    out.push(String(Number((m[1] ?? m[3]).replace(/,/g, "")) * (m[2] ? 1000 : 1)));
  return out;
}
const COVER_LINE = /\b(?:sum\s+(?:assured|insured)|benefits?|cover(?:age)?|units?|per\s+day|daily|plan)\b/i;
const HAS_MONEY = /(?:S\$|US\$|£|\$|(?<![A-Za-z])(?:SGD|RM|MYR|GBP|USD))\s?\d|\b\d{1,3}(?:,\d{3})+\b/i;
const PAYMENT_MARK = /\b(?:payment\s+slip|remittance\s+advice|(?:how|ways?)\s+to\s+pay|payment\s+(?:instructions?|methods?|options?)|detach\w*|bank\s+(?:account|transfer)|account\s+(?:no\.?|number)|sort\s+code|biller\s+code|paynow|axs|giro|cheques?\s+(?:\w+\s+){0,3}payable\s+to)(?![\w])/i;
const PAYMENT_FIELD = /^\s*(?:payment|premium)\s+(?:mode|method|frequency|type|term)\s*(?:[:：]|\t|\s{2,})/i;
const SCHEDULE_ROW = /^\s*(?:plan|units?|riders?|benefits?|coverage|cover|ward)(?:\s+[\w()/-]+){0,4}?\s*(?:[:：]|\t|\s{2,})/i;
// A row label followed by a pointer to the schedule, not a value: "please refer to …", "see your policy schedule". Only
// addressing words: a cover row may open with any verb ("Is payable on accidental death only", "Covers you for …")
// (Critic R342-R343, TE rounds 20-21).
const ROW_SENTENCE = /^(?:please|kindly|see|refer|as\s+(?:shown|stated|set\s+out)\s+in)\b/i;
const PAY_TITLE = /\b(?:payment\s+slip|remittance\s+advice|(?:how|ways?)\s+to\s+pay|payment\s+(?:instructions?|methods?|options?)|giro|paynow)\b/i;
// What the household pays: a premium, a fee or charge, interest, arrears or an amount due (Critic R340). A slip's own
// "Amount:" or "Total amount payable:" line counts only on a payment page; a bare total, payable or paid never does.
const PAYMENT_LINE = /\b(?:premiums?|fees?|charge[sd]?|interest|arrears|amount\s+(?:due|owing)|outstanding)\b/i;
const SLIP_AMOUNT = /^\s*(?:(?:total\s+)?amount(?:\s+(?:due|payable))?|total(?:\s+(?:due|payable))?)\s*(?:\([^)]{0,30}\)\s*)?(?:[:：]|\t|\s{2,})/i;
// A premium row ("Rider premium: S$12.50", "Basic premium  S$75.70") is what the household pays, whatever it pays for.
const PREMIUM_ROW = /^\s*(?:(?!(?:waiver|benefits?|sum|cover(?:age)?|assured|insured)\b)[\w-]+\s+){0,3}premiums?\s*(?:\([^)]{0,30}\)\s*)?(?:[:：]|\t|\s{2,})\s*(?:S\$|US\$|£|\$|(?<![A-Za-z])(?:SGD|RM|MYR|GBP|USD))\s?\d/i;
// What a policy pays out, never what the household pays ("Amount payable on death", "Paid on diagnosis").
const PAYOUT_WORDS = /\b(?:death|die[sd]?|diagnos\w*|illness|tpd|disab\w*|hospital\w*|accident\w*|claims?|surgery|surgical|maturity|matures?|payout)\b/i;
// "The premium for your rider will be S$12.50": the figure is the premium itself (TE round 14).
const PREMIUM_FIGURE = /\bpremiums?\b(?:(?!\b(?:benefits?|sum|cover(?:age|ed)?|waiver|assured|insured)\b)[^.\d]){0,40}?\b(?:will\s+be|is|are|of|becomes?|amounts?\s+to)\s+(?:S\$|US\$|£|\$|(?<![A-Za-z])(?:SGD|RM|MYR|GBP|USD))\s?\d/i;
const NOT_PAYMENT_LINE = /\b(?:benefits?|riders?|cash|sum|cover(?:age|ed)?|waiver|assured|insured|units?|plan)\b/i;
const POLICY_NUMBER = /\b(?:policy|certificate|contract)\s+(?:no\.?|number)\s*[:#.]?\s*([A-Z0-9][A-Z0-9-]*\d{4,}[A-Z0-9-]*)/gi;
/** A later page a notice may carry (Critic R337): a payment page (a payment slip, how to pay, GIRO, PayNow) or a page
 * of notes, with no person cell and no cover line; or a page with neither a money figure nor a person cell. Any other
 * later page that adds a figure or number of its own, whatever its size, may be the schedule. */
function noticePage(text: string, own: Set<string>): boolean {
  const lines = printedLines(text);
  // A person label anywhere, a header row included ("Policy Number  Life Assured  Sum Assured").
  const person = lines.some((l) => PERSON_CELL.test(l) || /\b(?:insured\s+name|life\s+(?:assured|insured)|insured\s+person|policy\s*(?:owner|holder))\b/i.test(l));
  // A plan, units, rider, benefit, coverage or ward row with a value is a schedule's own field, whatever else the page
  // holds, digits or not ("Coverage : As charged", "Rider : Example Critical Illness Rider") (Critic R339 M2, R341). Only
  // a premium row, a label followed by a sentence ("Benefits: please refer to your policy schedule"), or a payment
  // page naming the plan it collects for ("Plan: Harbour Term 20", no count and no new money) is no such row (TE 14-16).
  const paymentPage = lines.some((l) => PAYMENT_MARK.test(l) && !PAYMENT_FIELD.test(l));
  // On a payment page a rider row whose figure, with the page's premium rows, adds up to the total to pay is that rider's
  // premium ("Basic premium: S$75.70", "Rider: CI Booster  S$12.50", "Total: S$88.20") (TE round 19).
  const cents = (f: string) => Math.round(Number(f) * 100);
  const premiumCents = lines.filter((l) => PREMIUM_ROW.test(l)).flatMap(moneyOf).reduce((a, f) => a + cents(f), 0);
  const totals = new Set([...own, ...lines.filter((l) => SLIP_AMOUNT.test(l)).flatMap(moneyOf)].map(cents));
  const riderPremium = (l: string) => paymentPage && /^\s*riders?\b/i.test(l) && moneyOf(l).length === 1
    && totals.has(premiumCents + cents(moneyOf(l)[0]));
  const payTitled = PAY_TITLE.test(lines.slice(0, 4).filter((l) => !PAYMENT_FIELD.test(l)).join("\n"));
  if (lines.some((l) => {
    const row = SCHEDULE_ROW.exec(l);
    if (!row || PREMIUM_ROW.test(l) || riderPremium(l)) return false;
    const value = l.slice(row[0].length).trim();
    if (!value || ROW_SENTENCE.test(value)) return false;
    if ((payTitled || paymentPage) && /^\s*plan\b/i.test(row[0]) && !/\b\d+(?:\.\d+)?\s*(?:units?|days?|%|per\s*cent|times)\b/i.test(value)
      && moneyOf(value).every((f) => own.has(f))) return false;
    return true;
  })) return false;
  // Another policy's number is another policy's page.
  if ([...text.matchAll(POLICY_NUMBER)].some((m) => !own.has(m[1].toUpperCase()))) return false;
  const titled = /\b(?:payment\s+slip|remittance\s+advice|how\s+to\s+pay|payment\s+(?:instructions?|methods?|options?)|giro|paynow|important\s+notes?|notes|terms\s+and\s+conditions)\b/i.test(lines.slice(0, 4).join("\n"));
  // On a payment or notes page a money figure page 1 lacks may only be a premium, a sum to pay or a fee ("Total amount
  // payable", "A charge of S$20 applies", "Your premium will be S$95.00"); a figure on any other line ("Hospital cash
  // S$200", "Critical Illness Rider  S$50,000", "Premium waiver benefit") may be cover (Critic R338, TE round 13).
  if (titled && !person && !lines.some((l) => COVER_LINE.test(l))
    && lines.every((l) => moneyOf(l).every((f) => own.has(f)) || (!PAYOUT_WORDS.test(l)
      && ((!NOT_PAYMENT_LINE.test(l) && (PAYMENT_LINE.test(l) || (paymentPage && SLIP_AMOUNT.test(l)))) || PREMIUM_FIGURE.test(l) || PREMIUM_ROW.test(l) || riderPremium(l))))) return true;
  // A payment page in any layout (a tear-off slip, "Ways to pay", biller codes, bank accounts) may add its own account
  // and reference numbers and address the payer, but no money figure of its own, no insured person and no cover line
  // holding a figure page 1 lacks, unless that line is itself a payment line (TE round 11).
  // A "Payment Mode : GIRO" field is a schedule's too; only instruction lines mark a payment page (Critic R339 M2).
  if (paymentPage
    && !lines.some((l) => /\b(?:insured|assured)\b/i.test(l) && (PERSON_CELL.test(l) || /\b(?:insured\s+name|life\s+(?:assured|insured)|insured\s+person)\b/i.test(l)))
    && !lines.some((l) => COVER_LINE.test(l) && !PAYMENT_MARK.test(l) && figuresOf(l).some((f) => !own.has(f)))
    && moneyOf(text).every((f) => own.has(f))) return true;
  if (!person && !HAS_MONEY.test(text) && figuresOf(text).every((f) => own.has(f))) return true;
  return figuresOf(text).every((f) => own.has(f));
}

/** A page that prints a policy's own particulars: its policy number, a person's name in a person cell ("Life Assured:
 * Ravi Kumar") and a sum assured, sum insured or benefit figure. */
function policyParticulars(text: string): boolean {
  const lines = printedLines(text);
  const numbered = lines.some((l) => /\bpolicy\s+(?:number|no\.?)\s*[:#.]?\s*[A-Z0-9-]*\d{4}/i.test(l));
  const named = lines.some((l) => { const v = PERSON_CELL.exec(l)?.[1]?.trim(); return !!v && nameShaped(v) && !NOT_A_NAME.test(v); });
  const sum = lines.some((l) => /\b(?:sum\s+(?:assured|insured)|benefit\s+amount|death\s+benefit|amount\s+(?:assured|insured|of\s+cover)|cover(?:age)?\s+amount)\b[^\n]*\d/i.test(l));
  return numbered && named && sum;
}

/** The role a status notice keeps, decided by its title first (Critic R330 M2): a receipt that records a payment is a
 * receipt; a lapse, reminder, termination or reinstatement notice is a notice ("other"), whatever payment words it prints;
 * a renewal notice is a renewal statement unless it says the premium is overdue or was not received. */
export function statusNoticeRole(pages: Pick<PdfPage, "text">[]): "other" | "renewal_statement" | "premium_receipt" {
  const text = pages.map((p) => printedLines(p.text).join("\n")).join("\n");
  const title = printedLines(pages[0]?.text ?? "").slice(0, 12).filter((l) => NOTICE_TITLE_LINE.test(l)).join("\n");
  // A receipt titled as one records a payment (for a reinstatement, or within the grace period: TE #184 R2/R3) unless it
  // only promises one.
  if (RECEIPT_WORDS.test(title) && (recordsPayment(text) || !(NO_PAYMENT_YET.test(text) || NOT_PAID.test(text) || undone(text)))) return "premium_receipt";
  if (title && LAPSE_OR_DUE.test(title)) return "other";
  if (/\brenewal notice\b/i.test(title)) return LAPSE_OR_DUE.test(text) ? "other" : "renewal_statement";
  if (LAPSE_OR_DUE.test(text) || NO_PAYMENT_YET.test(text) || ((NOT_PAID.test(text) || undone(text)) && !recordsPayment(text))) return "other";
  if (/\brenewal (?:notice|statement|premium)\b/i.test(text)) return "renewal_statement";
  return RECEIPT_WORDS.test(text) ? "premium_receipt" : "other";
}

// ---------------------------------------------------------------------------
// Figures a scan prints unclearly
// ---------------------------------------------------------------------------
const CONFUSABLE = /[OoIl|]/;
/** Appended to a money pattern's number: a figure immediately followed by a
 * letter a scan confuses with a digit (S$5O,000; S$2,l84) is not that figure. */
export const NOT_AN_OCR_FRAGMENT = String.raw`(?![,.]?[OoIl|])`;
export const NOT_AFTER_OCR_FRAGMENT = String.raw`(?<![\d][,.]?[OoIl|]+[,.]?)`;
export type UnclearFigure = { token: string; clean: string; value: number; page: number };
/** Money tokens on a page whose whole-number part carries a letter where a digit belongs. */
export function unclearFigures(text: string, page = 0): UnclearFigure[] {
  const out: UnclearFigure[] = [];
  for (const m of String(text ?? "").matchAll(/(S\$|SGD\s?|\$)\s?([0-9OoIl|][0-9OoIl|,]*(?:\.[0-9OoIl|]{1,2})?)(?![A-Za-z0-9])/g)) {
    const body = m[2];
    const whole = body.split(".")[0];
    if (!/\d/.test(body) || !CONFUSABLE.test(whole)) continue;
    const cleanBody = body.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
    if (!/^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$|^\d+(?:\.\d{1,2})?$/.test(cleanBody)) continue;
    out.push({ token: m[0], clean: m[0].replace(body, cleanBody), value: Number(cleanBody.replace(/,/g, "")), page });
  }
  return out;
}
const formatted = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
/** The value printed clearly as money somewhere in the text (any thousands grouping, optional cents). */
function printedClearly(text: string, value: number) {
  const whole = Math.trunc(value), cents = Math.round((value - whole) * 100);
  const digits = String(whole), groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(0, end - 3), end));
  const body = groups.join(",?") + (cents ? "\\." + String(cents).padStart(2, "0") : "(?:\\.00?)?");
  return new RegExp(String.raw`(?:S\$|SGD\s?|\$)\s?` + body + String.raw`(?![\d,.]*[\dOoIl|])`, "i").test(text);
}
/**
 * A transcribed page prints "S$5O,000". It is read as S$50,000 only when the
 * same document prints S$50,000 clearly somewhere else (the rule: the letter
 * O and the letters I/l/| become 0 and 1 inside a figure, and the document
 * must agree); the page text then carries the clean figure and a note says so.
 * Otherwise the figure is left exactly as transcribed -- every figure parser
 * refuses it (NOT_AN_OCR_FRAGMENT) -- and a note says it could not be read with
 * certainty. Only transcribed (OCR) pages are touched.
 */
export function settleOcrFigures(pages: PdfPage[]): { pages: PdfPage[]; notes: string[]; unclear: UnclearFigure[] } {
  const notes: string[] = [], unclear: UnclearFigure[] = [];
  const all = pages.map((p) => p.text).join("\n");
  const style = thousandsStyle(all);
  const out = pages.map((page) => {
    if (page.extractionMethod !== "ocr") return page;
    let text = page.text;
    for (const f of unclearFigures(page.text, page.pageNumber)) {
      const elsewhere = all.split(f.token).join(" ");
      if (printedClearly(elsewhere, f.value)) {
        text = text.split(f.token).join(f.clean);
        notes.push(`On page ${page.pageNumber} the scan prints “${f.token}”; DearPolicy read it as S$${formatted(f.value)} because the document prints the same figure clearly elsewhere.`);
      } else {
        unclear.push(f);
        notes.push(`On page ${page.pageNumber} the scan prints “${f.token}”, which can’t be read with certainty, so DearPolicy does not use it as a figure. Check it against the paper copy.`);
      }
    }
    // A currency letter a scan printed as a digit ("S$20,000" read as "$520,000"): marked as not checked, never repaired.
    const misread = maskPrefixLetterMisreads(text);
    if (misread.masked.length) {
      text = misread.text;
      notes.push(`On page ${page.pageNumber} the scan shows ${misread.masked.length === 1 ? "an amount" : `${misread.masked.length} amounts`} (${[...new Set(misread.masked)].slice(0, 3).map((t) => `“${t}”`).join(", ")}) whose first digit may be the currency’s letter misread, so DearPolicy does not use ${misread.masked.length === 1 ? "it" : "them"} as a figure. Check against the paper copy.`);
    }
    // A thousands comma a scan printed as a dot ("S$935,542" read as "S$935.542") in a comma-grouped document: marked
    // as not checked, never repaired.
    const dotted = maskDotGroupedFigures(text, style);
    if (dotted.masked.length) {
      text = dotted.text;
      notes.push(`On page ${page.pageNumber} the scan shows ${dotted.masked.length === 1 ? "an amount" : `${dotted.masked.length} amounts`} (${[...new Set(dotted.masked)].slice(0, 3).map((t) => `“${t}”`).join(", ")}) with a dot where this document puts a comma between thousands, so DearPolicy does not use ${dotted.masked.length === 1 ? "it" : "them"} as a figure. Check against the paper copy.`);
    }
    return text === page.text ? page : { ...page, text };
  });
  return { pages: out, notes: [...new Set(notes)], unclear };
}
/** A figure or year a scan printed unclearly, as shown to the household:
 * "up to S$12,5OO" becomes "up to an unclear amount (the scan shows “12,5OO”)"
 * and "1 July 2O18" becomes "1 July (the year is unclear on the scan: “2O18”)"
 * -- never a figure anything reads as money or a date. A reader's
 * "[illegible]" becomes "(illegible)". Idempotent. */
export function flagUnclearFigures(line: string): string {
  let out = String(line ?? "").replace(/\[illegible\]/gi, "(illegible)");
  // A reference number whose digits a scan confused with letters ("SSI-GY-77l0293") is shown as printed, said to be unclear.
  out = out.replace(/\b([A-Z]{2,}(?:-[A-Z0-9]{1,6})*-)([0-9OolI|]{5,})\b(?! \(some characters)/g, (whole, lead: string, tail: string) =>
    /\d/.test(tail) && /[OolI|]/.test(tail) ? whole + " (some characters are unclear on the scan)" : whole);
  for (const f of unclearFigures(out)) {
    const body = f.token.replace(/^(?:S\$|SGD\s?|\$)\s?/, "");
    out = out.split(f.token).join("an unclear amount (the scan shows “" + body + "”)");
  }
  // Only the cents unclear ("S$1,962.0O"): the dollars are printed clearly, the cents are said to be unclear.
  out = out.replace(/(S\$|SGD\s?)(\d{1,3}(?:,\d{3})*|\d+)\.([0-9OoIl|]{1,2})(?![A-Za-z0-9])/g, (whole, mark: string, dollars: string, cents: string) =>
    /[OoIl|]/.test(cents) ? mark + dollars + " (the cents are unclear on the scan: “" + dollars + "." + cents + "”)" : whole);
  return out.replace(/\b((?:\d{1,2}\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December))\s+([12][0-9OoIl|]{3})\b/g,
    (whole, lead: string, year: string) => /[OoIl|]/.test(year) ? lead + " (the year is unclear on the scan: “" + year + "”)" : whole);
}

/**
 * A transcribed table often comes back with its columns broken: a cell on a
 * line of its own ("Early stage cancer" / "25% of sum assured, up to" /
 * "S$12,5OO"), or two cells separated by spaces instead of a tab
 * ("Angioplasty (once only)  10% of sum assured"). Read line by line, the label
 * and its amount fall apart. On transcribed pages only, a short label line
 * followed by the lines of its value is joined back into one row (label TAB
 * value), and a run of two or more spaces between two cells becomes a TAB.
 * Nothing is added or reworded: only line breaks and spaces change.
 */
export function mendOcrRows(text: string): string {
  // A word with a digit a scan confused for a letter ("Ear1y", "Po1icy", "SilverShie1d") is that word:
  // only a 1 or 0 between letters, in a word of letters -- never a code, number or policy number.
  const words = (l: string) => l.replace(/\b([A-Za-z]{2,})([10])([a-z]{1,})\b/g, (_m, a: string, d: string, b: string) => a + (d === "1" ? "l" : "o") + b)
    .replace(/\b([A-Z][a-z]{1,})([10])([a-z]{1,})\b/g, (_m, a: string, d: string, b: string) => a + (d === "1" ? "l" : "o") + b);
  const lines = String(text ?? "").split("\n").map((l) => words(l).replace(/(\S) {2,}(?=\S)/g, "$1\t"));
  const out: string[] = [];
  const isLabel = (l: string) => !!l && !l.includes("\t") && l.length <= 48 && !/(?<![A-Za-z])\d/.test(l) && !/[.:;!?]$/.test(l) && /^[A-Z]/.test(l) && !/^[A-Z0-9 &'-]+$/.test(l);
  const startsValue = (l: string) => /^(?:\d|S\$|SGD|\$|up to\b|nil\b|as charged\b|not covered\b)/i.test(l);
  const continues = (l: string) => /(?:\bup to|\bof|,|\bper)$/i.test(l.trim());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isLabel(line) && i + 1 < lines.length && startsValue(lines[i + 1]) && !lines[i + 1].includes("\t")) {
      let value = lines[i + 1], j = i + 1;
      while (continues(value) && j + 1 < lines.length && startsValue(lines[j + 1]) && !lines[j + 1].includes("\t") && value.length < 120) { value += " " + lines[j + 1]; j++; }
      out.push(line + "\t" + value);
      i = j;
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Pages out of order, and several policies in one file
// ---------------------------------------------------------------------------
const PAGE_LABEL = /\bpage\s+(\d{1,3})\s+of\s+(\d{1,3})\b/i;
/** "Page X of N" as printed on each page (the last such label on the page), or null. */
export function printedPageLabel(text: string): { page: number; of: number } | null {
  const all = [...String(text ?? "").matchAll(new RegExp(PAGE_LABEL.source, "gi"))];
  const m = all.at(-1);
  return m ? { page: Number(m[1]), of: Number(m[2]) } : null;
}
/** When every page prints "Page X of N" for one N that covers the whole file, and the file's order
 * is not the printed order: the file's page numbers in printed order. Null when in order or unknown. */
export function printedOrder(pages: Pick<PdfPage, "pageNumber" | "text">[]): number[] | null {
  if (pages.length < 2) return null;
  const labels = pages.map((p) => printedPageLabel(p.text));
  if (labels.some((l) => !l) || new Set(labels.map((l) => l!.of)).size !== 1 || labels[0]!.of !== pages.length) return null;
  if (new Set(labels.map((l) => l!.page)).size !== pages.length) return null;
  const order = pages.map((p, i) => ({ n: p.pageNumber, printed: labels[i]!.page })).sort((a, b) => a.printed - b.printed).map((x) => x.n);
  return order.every((n, i) => n === pages[i].pageNumber) ? null : order;
}

const NUMBER_FIELD = /\b(?:policy|certificate|contract)\s+(?:no\.?|number)\s*[:#.]?\s*([A-Z0-9][A-Z0-9/-]{4,})/i;
/** One policy's pages inside a file that holds several. */
export type BundleSegment = { from: number; to: number; number: string; title: string };
/**
 * Several policies scanned or saved into one PDF: a new policy starts on a
 * page whose top prints a schedule or certificate title AND a policy or
 * certificate number different from the one before it (a page numbered "Page
 * 1 of N" confirms it). Null unless at least two policies with different
 * numbers are found. Pages before the first title stay with the first policy.
 */
export function bundleSegments(pages: Pick<PdfPage, "pageNumber" | "text">[]): BundleSegment[] | null {
  if (pages.length < 2) return null;
  const starts: { index: number; number: string; title: string }[] = [];
  for (const [index, page] of pages.entries()) {
    const lines = printedLines(page.text);
    const top = lines.slice(0, 8).join("\n");
    const titleLine = lines.slice(0, 8).find((l) => TITLE.test(l) && !/\b(?:policy wording|product summary)\b/i.test(l));
    const number = lines.slice(0, 16).join("\n").match(NUMBER_FIELD)?.[1]?.replace(/[.,;:]+$/, "");
    if (!titleLine || !number) continue;
    const label = printedPageLabel(page.text);
    if (label && label.page !== 1) continue;
    if (starts.length && starts[starts.length - 1].number.toUpperCase() === number.toUpperCase()) continue;
    if (!/\b(?:insured|life assured|policyholder|policy owner|insured person|name)\b/i.test(top + "\n" + lines.slice(0, 16).join("\n"))) continue;
    starts.push({ index, number, title: titleLine });
  }
  if (starts.length < 2 || new Set(starts.map((s) => s.number.toUpperCase())).size < 2) return null;
  return starts.map((s, i) => ({ from: pages[i === 0 ? 0 : s.index].pageNumber, to: pages[(starts[i + 1]?.index ?? pages.length) - 1].pageNumber, number: s.number, title: s.title }));
}

// ---------------------------------------------------------------------------
// The same policy uploaded twice (a photo and a PDF), or an older schedule of it
// ---------------------------------------------------------------------------
/** A policy number with the letters a scan confuses with digits read as digits, and punctuation dropped. */
export function policyNumberKey(value: string): string {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/O/g, "0").replace(/[IL|]/g, "1");
}
/** Does the text print this policy number (allowing a scan's O/0 and l/1 confusions)? */
export function printsPolicyNumber(text: string, number: string): boolean {
  const key = policyNumberKey(number);
  if (key.length < 6) return false;
  for (const m of String(text ?? "").matchAll(/[A-Za-z0-9|][A-Za-z0-9|/-]{4,}[A-Za-z0-9|]/g)) if (policyNumberKey(m[0]) === key) return true;
  return false;
}
