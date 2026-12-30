/** Narrow fallback for one explicit personal schedule: a named native header
 * may govern a complete printed limit row below administrative fields.
 * No OCR, multi-person or arbitrary prose fallback. The caller already has
 * a fact-checked coverage row and retains the old exact-passage verifier. */
export type ScheduleEvidencePage = { page_number: number; text: string; extraction_method?: string | null };
export type ScheduleEvidenceArgs = { pages: ScheduleEvidencePage[]; sourcePage: number | null; quote: string | null; name: string; contractNumber: string; category: string; amount: number; currency: string | null };
export function singleNativeScheduleSpan(args: ScheduleEvidenceArgs): { start: number; end: number } | null {
  const key = (text: string) => text.normalize("NFKC").trim().replace(/[ \t]+/g, " ").toLowerCase();
  const expected = key(args.name);
  const knownContract = (value: string) => /^[A-Za-z0-9 ./_-]+$/.test(value) ? value.toUpperCase().replace(/[^A-Z0-9]/g,"") : "";
  const contract=knownContract(args.contractNumber);
  if (!contract || ["NA","NAN","NIL","NONE","UNKNOWN","UNCLASSIFIED","NOTAVAILABLE","NOTAPPLICABLE","NOTASSIGNED","NOTSTATED","PENDING","TB"+"D"].includes(contract)) return null;
  if (!/^[a-z]+(?:[ '-][a-z]+)+$/.test(expected) || args.currency !== "SGD" || !Number.isFinite(args.amount) || args.amount <= 0 ||
      !args.quote || /[\r\n]/.test(args.quote) || !args.sourcePage || !args.pages.length ||
      args.pages.some((p) => p.extraction_method !== "native" || !p.text.trim())) return null;
  const identity = /^(?:life assured|life insured|insured person|name of (?:life assured|insured person)|insured name)\s*[:\t]\s*(.+)$/i;
  // Every printed insured section must be explicit and singular; even one
  // additional or unsupported identity heading elsewhere holds the fallback.
  const possibleIdentity = /^(?:insured|life assured|life insured|name of (?:the )?insured|name of life assured|joint liv(?:es|e)|joint life|additional insured|dependants?|dependents?|spouse|child(?:ren)? cover|member name|employee name|policyholder|policy owner|proposer|payer|beneficiary)\b/i;
  const pages = args.pages.map((p) => ({...p, lines:p.text.split(/\r?\n/)}));
  if (pages.some((p,i) => p.page_number !== i+1)) return null;
  let header: { page: number; index: number } | null = null;
  let printedContractPage:number|null=null;
  const contractHeading=/^(?:policy|contract)\s*(?:number\b|no\b\.?|#)/i;
  const groupHeading=/^(?:group|master)\s+(?:policy|contract)\b/i;
  const possibleContractHeading=/^(?:policy|contract)\s*(?:number|no(?:\.|\s|$)|#)/i;
  for (const page of pages) for (let i=0;i<page.lines.length;i++) {
    const line=page.lines[i].trim(), m=identity.exec(line);
    const labelled=contractHeading.exec(line);
    if (groupHeading.test(line) || (!labelled && possibleContractHeading.test(line))) return null;
    if (labelled) {
      const raw=line.slice(labelled[0].length).replace(/^\s*(?::|-)?\s*/,"");
      if (printedContractPage!==null || knownContract(raw)!==contract) return null;
      printedContractPage=page.page_number;
    }
    if (m) {
      if (header || key(m[1]) !== expected) return null;
      header={page:page.page_number,index:i};
    } else if (possibleIdentity.test(line)) return null;
  }
  if (printedContractPage !== args.sourcePage || !header || header.page !== args.sourcePage) return null;
  const page=pages.find((p) => p.page_number===args.sourcePage);
  if (!page) return null;
  const candidates=page.lines.flatMap((line,i) => key(line)===key(args.quote!) ? [i] : []);
  if (candidates.length!==1) return null;
  const index=candidates[0], line=page.lines[index].trim();
  if (index<=header.index || index-header.index>10) return null;
  // Only known administrative fields/headings may intervene. Other benefit
  // rows, clauses or person sections are not inferred to share this header.
  const admin=/^(?:(?:policy (?:number|no\.?))\s*[:\t]\s*[A-Za-z0-9 ./_-]+|(?:policy (?:start date|expiry date)|effective date|date of issue|issue date|document date)\s*[:\t]\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2} [A-Za-z]{3,9} \d{4})|schedule of benefits)$/i;
  if (page.lines.slice(header.index+1,index).some((l) => l.trim() && !admin.test(l.trim()))) return null;
  // First closed-beta subset: one plainly stated SGD limit, optionally with
  // its complete same-line age qualification. No inferred amount/condition.
  const limit=/^(?:death(?: benefit| sum assured| sum insured| cover)?|life (?:cover|sum assured|sum insured)|critical illness(?: benefit| sum assured| sum insured| cover)?|personal accident(?: benefit| sum assured| sum insured| cover)?)\s*[:\t]\s*(?:S\$|SGD)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?:\s*,\s*until age \d{1,3})?\.?$/i.exec(line);
  if (!limit || Number(limit[1].replace(/,/g,"")+(limit[2]?"."+limit[2]:""))!==args.amount) return null;
  const topic=(s: string): "life"|"ci"|"accident"|null => /^(?:death|life (?:cover|sum))\b/i.test(s) ? "life" :
    /^critical illness\b/i.test(s) ? "ci" : /^personal accident\b/i.test(s) ? "accident" : null;
  const selectedTopic=topic(line);
  const categoryForTopic={life:"Death",ci:"Critical Illness",accident:"Personal Accident"} as const;
  if (!selectedTopic || args.category!==categoryForTopic[selectedTopic] || pages.some(p => p.lines.some((l,i) => (p.page_number!==page.page_number || i!==index) && topic(l.trim())===selectedTopic))) return null;
  const following=[...page.lines.slice(index+1),...pages.filter(p=>p.page_number>page.page_number).flatMap(p=>p.lines)]
    .map(l=>l.trim()).filter(l=>l && !/^page\s+\d+(?:\s+of\s+\d+)?$/i.test(l)).slice(0,3);
  if (following.some(next=>/^\s*(?:[(*†‡]|subject to\b|provided\b|only\b|if\b|until\b|before\b|after\b|unless\b|except\b|waiting period\b|maximum age\b|age limit\b|payable\b|(?:this|the|such|that)\s+(?:benefit|amount|cover|limit|payment)\b)/i.test(next))) return null;
  // Keep the exact original passage offset: header through full row, not a
  // generated quote. The caller separately checks the complete row itself.
  const raw=page.text.match(/[^\n]*(?:\n|$)/g) ?? [];
  const start=raw.slice(0,header.index).reduce((n,l)=>n+l.length,0);
  const end=raw.slice(0,index).reduce((n,l)=>n+l.length,0)+page.lines[index].trimEnd().length;
  return {start,end};
}
