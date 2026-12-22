/** Whether a document's own heading names it a policy wording, and its text without sentences that only point to the
 * schedule (TE2 round 62 #1: a wording titled "Policy Provisions 保單條款" whose clauses say "the person named in the Policy
 * Schedule" was filed as a second policy schedule). Pure and import-free, shared by the document-kind rules
 * (intelligence.ts) and the reader check (fact-check.ts). */

/** A sentence that points to another document: "forms part of", "read with", "subject to", "請連同 … 一併閱讀". */
export const POINTS_TO = /\b(?:forms?\s+(?:a\s+)?part\s+of|read\s+(?:it\s+)?(?:with|together|in\s+conjunction)|subject\s+to|refer\s+to|together\s+with|attached\s+to|according\s+to)\b|請|请|參閱|参阅|連同|连同|一併|一并/i;

/** The schedule named from inside a sentence ("named in the Policy Schedule", "as shown in your Schedule"): it names another
 * document, never this one. "Your Policy Schedule" and "Welcome to your Policy Schedule" are titles, so "to" is no pointer. */
export const withoutSchedulePointers = (text: string) =>
  text.replace(/\b(?:in|on|under|per|see|with|from|by)\s+(?:the|your|this|that|its)\s+(?:policy\s+)?schedule\b/gi, " ")
    // "This summary is not your policy schedule" says what the document is not (TE2 round 65: a PDS summary was filed as a policy).
    .replace(/\b(?:is|are)\s+not\s+(?:a|the|your|this|that|its)\s+(?:policy\s+)?schedule\b/gi, " ");

/** The heading lines of a title block: never a sentence (end punctuation or a pointer), nor the line a pointer sentence
 * wrapped onto ("…forms part of the" / "Policy Provisions"; Critic on PR 1107). */
export function headingLines(lines: string[]): string[] {
  const all = lines.map((l) => l.trim());
  return all.filter((l, i) => {
    const prev = i > 0 ? all[i - 1] : "";
    const wrapped = !!prev && !/[.。;；:：]\s*$/.test(prev) && (POINTS_TO.test(prev) || /\b(?:of|the|your|this|its|to|with|a|an|and|or|in|on|by|under|for)$/i.test(prev));
    return !!l && !wrapped && !/[.。;；]\s*$/.test(l) && !POINTS_TO.test(l);
  });
}

/** A heading that names a wording: "Policy Wording", "Policy Provisions", "Terms and Conditions", "保單條款". */
export const WORDING_HEADING = /\bpolicy\s+(?:wording|provisions)\b|\bterms\s+and\s+conditions\b|保單條款|保单条款/i;
/** A heading that names a personal document. */
const PERSONAL_HEADING = /\b(?:policy\s+)?schedule\b(?!\s+of\s+benefits)|\bcertificate\s+of\b|\bpolicy\s+(?:data|information)\s+page\b|資料頁|资料页|附表/i;

/** A heading line that ends on the wording's name ("Lifelong Guardian - Policy Provisions 保單條款", "POLICY WORDING"): a line
 * that goes on ("Terms and conditions apply") is not one. */
const ENDS_ON_WORDING = /(?:\bpolicy\s+(?:wording|provisions)|\bterms\s+and\s+conditions)(?:\s+\p{Script=Han}+)?\s*$|(?:保單條款|保单条款)\s*$/iu;

/** A page that fills in one policy's own fields ("Policy Number: W123456" with "Life Insured: Jo Tan" or "Sum Assured:
 * S$100,000") is that policy's, whatever its heading: a wording names those things only in sentences ("the Sum Assured
 * is …"; Critic on PR 1107). */
export function printsParticulars(text: string): boolean {
  // Label and value: a colon, a pipe or tab of an OCR'd table, or a gap of two spaces (Critic on PR 1107: "Policy No. |
  // W123456", "Sum Assured  S$100,000").
  const SEP = String.raw`(?:[ \t]*[:：|\t][ \t|]*|[ \t]{2,}|[ \t]+)`;
  const ZH_NUMBER = "保單編號|保单编号|保單號碼|保单号码", ZH_INSURED = "受保人|被保險人|被保险人|保單持有人|保单持有人", ZH_SUM = "保額|保额|保險金額|保险金额";
  // A policy number is five or more letters, digits, "/" or "-" with a digit, and a sum or premium is money (a currency, a
  // thousands separator or five digits), so a wording's contents page ("Policy number 3", "Premium 5") or definitions
  // table ("Policy Number | 2.1 the number shown …") is not a filled-in page (Test engineer on PR 1107).
  const POLICY_NO = String.raw`(?=[A-Z0-9/-]*\d)[A-Z0-9/-]{5,}`;
  const MONEY = String.raw`(?:(?:[A-Z]{1,3}\$|[A-Z]{3}|RM|Rp|[$€£¥₱])[ \t]?\d|\d{1,3}(?:[,.]\d{3})+|\d{5,})`;
  const numbered = new RegExp(String.raw`^[ \t]*(?:(?:policy|certificate|contract)\s+(?:no\.?|number)[ \t]*[:：#.|]?[ \t|]*${POLICY_NO}|(?:${ZH_NUMBER})[ \t]*[:：|]?[ \t|]*${POLICY_NO})`, "im").test(text);
  // A filled name is a person's name: capitalised words to the end of the line ("Jo Tan", "LIM WEI JIE"), read case by
  // case (an "i" flag would let \p{Lu} take lower case), so a sentence that begins with the label ("Insured Person means
  // the person named …") is not one; a Chinese name follows a Chinese label.
  const PERSON = new RegExp(String.raw`^[ \t]*(?:(?:life\s+)?(?:insured|assured)(?:\s+person)?|person\s+insured|policy\s*(?:owner|holder)|policyholder)`, "i");
  const NAME = new RegExp(String.raw`^(?:[ \t]*[:：|\t][ \t|]*|[ \t]+)\p{Lu}[\p{L}'.-]*(?:[ \t]+\p{Lu}[\p{L}'.-]*)*[ \t]*$`, "u");
  const NOT_A_NAME = /\b(?:means|shall|is|are|will|named|shown|refers?)\b/i;
  const filled = text.split(/\n/).some((line) => {
    const label = PERSON.exec(line);
    if (!label) return false;
    const rest = line.slice(label[0].length);
    // One capitalised word after a colon is enough ("Insured: Madonna"); without a colon, two ("Insured Jo Tan").
    return NAME.test(rest) && !NOT_A_NAME.test(rest) && (/^[ \t]*[:：|\t]/.test(rest) || /\p{Lu}[\p{L}'.-]*[ \t]+\p{Lu}/u.test(rest));
  })
    || new RegExp(String.raw`^[ \t]*(?:${ZH_INSURED})[ \t]*[:：|]?[ \t|]*\p{Script=Han}{2,4}[ \t]*$`, "mu").test(text)
    || new RegExp(String.raw`^[ \t]*(?:(?:basic\s+)?sum\s+(?:assured|insured)|(?:annual|monthly|yearly|modal)?\s*premium|${ZH_SUM})${SEP}?${MONEY}`, "imu").test(text);
  return numbered && filled;
}

/** The opening heading names a wording, and no heading anywhere in the document names a personal one: a medical card
 * that opens on its "TERMS AND CONDITIONS" and prints its "POLICY SCHEDULE" on the last page is the schedule
 * (role-unchecked-pages-test 2a). */
export function wordingTitled(openingLines: string[], allLines: string[] = openingLines): boolean {
  if (!headingLines(openingLines).some((l) => ENDS_ON_WORDING.test(l))) return false;
  return !headingLines(allLines).some((l) => PERSONAL_HEADING.test(withoutSchedulePointers(l)));
}
