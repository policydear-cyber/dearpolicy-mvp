/**
 * The day a hospital or clinic bill on file asks to be paid by: "Balance due: S$4,614.00", "Please pay by 9 January 2027." It
 * was on no page, while the days in the insurers' letters about the same claim were (TE2 round 193 #2). Home gives the
 * day and the bill's own number, never its amount: what an insurer still pays towards it is not worked out here.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { nameWords } from "@/lib/family/name-words";
import { noticesAbout } from "@/lib/policies/lapse-warning";
import { letterSentences } from "@/lib/policies/letter-body";
import { DAY_MOVED } from "@/lib/policies/pay-asks";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

const SUM = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)?\s?\d[\d,]*(?:\.\d{1,2})?)`;
/** What is still owed on the bill. */
const OWED = String.raw`(?:(?:the|your|this|total|net|final|full)\s+)*(?:(?:remaining|outstanding|unpaid)\s+)?(?:balance|amount|sum|bill|invoice|payment|rest|share|portion)(?:\s+(?:due|payable|outstanding|owing|to\s+pay))?(?:\s+of\s+${SUM})?`;
const BY = String.raw`(?<before>by|before|on\s+or\s+before|no\s+later\s+than)\s+(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?`;
const WHERE = String.raw`(?:\s+(?:in\s+full|online|to\s+(?:us|the\s+(?:hospital|clinic))|at\s+(?:the|any)\s+[\p{L}\s]{3,30}))?`;
/** "... at any AXS machine", "... to avoid a late fee": how or why, never another day or a case. */
const TAIL = String.raw`(?:,?\s+(?:at|via|through|using|online|to\s+avoid|quoting)\b(?!.*\b(?:if|unless|when|or)\b)[^.\d]{0,70})?`;
const PLEASE = String.raw`(?:payment\s+terms?\s*:\s*)?(?:please|kindly|you\s+(?:must|should|(?:will\s+)?need\s+to|(?:will\s+)?have\s+to)|we\s+would\s+be\s+(?:grateful|thankful)\s+if\s+you\s+(?:could|would))`;
const ASKS = [
  String.raw`${PLEASE}\s+(?:pay|settle|make\s+(?:full\s+)?payment)(?:\s+(?:${OWED}|${SUM}))?${WHERE}\s+${BY}${PRINTED_DATE}${TAIL}`,
  String.raw`pay\s+online\s+${BY}${PRINTED_DATE}`,
  String.raw`(?:${OWED})\s+(?:must|should)\s+reach\s+us\s+${BY}${PRINTED_DATE}`,
  String.raw`${OWED}\s+(?:(?:is|must\s+be|should\s+be|to\s+be)\s+)?(?:(?:due|payable|paid|made|settled|received)\s+)?${BY}${PRINTED_DATE}(?:\s*:?\s*${SUM})?`,
  String.raw`${OWED}\s+(?:is\s+)?(?:due|payable)\s+on\s+${PRINTED_DATE}`,
  String.raw`(?:pay(?:able)?\s+by|to\s+be\s+paid\s+by|(?:payment|bill|balance|invoice)\s+due(?:\s+(?:date|by|on))?|last\s+(?:day|date)\s+(?:to\s+pay|for\s+payment)|(?<plain>due\s+(?:date|by)))\s*[:.]?\s*${PRINTED_DATE}`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** "Due date" alone on a maternity bill is the baby's. */
const BABY = /\b(?:pregnan\w*|baby|babies|matern\w*|ante-?natal|obstetric\w*|gestation\w*|expected|EDD)\b/iu;
/** Paid, nothing to pay, taken for them, or no bill at all. */
const STOP = /\b(?:paid\s+in\s+full|fully\s+paid|settled\s+in\s+full|fully\s+settled|(?:has|have)\s+been\s+(?:paid|settled)|(?:status|bill)\s*:?\s+paid|paid\s+(?:on|with\s+thanks)|thank\s+you\s+for\s+your\s+payment|payment\s+received\s+(?:with|on|in\s+full)|(?:do|does|need)\s+not\s+(?:need\s+to\s+)?pay|(?:don|needn)['’]t\s+(?:need\s+to\s+)?pay|no\s+(?:(?:further|other|more)\s+)?(?:payment|amount|balance)|nothing\s+(?:(?:more|further|else)\s+)?(?:to\s+pay|is\s+due)|not\s+(?:a|an|the\s+final)\s+(?:bill|invoice)|estimat\w*|quotation|pro[\s-]?forma|specimen|(?<!\bfor\s)example|credit\s+balance|(?:balance|amount|bill|payment|sum|it)\s+will\s+be\s+(?:deducted|debited|collected|charged|billed|sent|claimed|paid)|by\s+instal?ments?|(?<!\bnot\s)cancell?ed)\b/iu;
const PAID_STAMP = /^\W*(?:paid|void|(?:bill\s+)?(?:waived|on\s+hold)|written\s+off|official\s+receipt|(?:nil|zero)\s+balance)\W*$/iu;
/** The insurer has it, or has paid it: "We have billed your insurer directly.", "Kestrel Health has settled this bill directly
 * with us.", "Covered by your insurer in full.", "Kestrel Health will pay the full amount.", "Payment mode: GIRO". */
const WITH_INSURER = /\b(?:has|have)\s+(?:(?:now|already|directly)\s+)*(?:paid|settled)\s+(?:(?:this|the|your|whole|full|entire|hospital|clinic|medical)\s+)+(?:bill|invoice|balance|amount)\b|\b(?:billed|charged)\s+(?:to\s+)?(?:your|the)\s+(?:insurer|insurance|employer|company)\b|\b(?:bill|invoice)\s+(?:(?:is|was|now|already)\s+)*(?:paid|settled)\s+by\s+(?!(?:mon|tues|wednes|thurs|fri|satur|sun)day\b)[^\d]+$|\bbill\s+(?:has\s+been\s+|was\s+)?(?:sent|submitted|forwarded)\s+to\b|\bcovered\b[^.]*\bin\s+full\b|\bwill\s+(?:pay|settle|cover)\s+the\s+(?:full|whole|entire)\b|\b(?:account|card)\s+will\s+be\s+(?:debited|charged)\b|\bpayment\s+(?:mode|method)\s*:?\s*(?:inter-?bank\s+)?giro\b|\b(?:replaced|superseded)\s+by\b|\brefund\s+(?:due|payable|of)\b|\boverpa(?:id|yment)\b|\bdate\s+paid\b|^bill(?:ed)?\s+to\s*:?\s.*\b(?:insurance|insurer|assurance|health|life|takaful)\b/iu;
/** The person's own part is nothing, however the row names it: "Patient payable: S$0.00", "Payable by patient NIL", "You pay: 0". */
const OWN_ZERO = /^(?=[^\d]*\b(?:patient|you|your)\b)(?![^\d]*\b(?:previous|last|brought|insurer|insurance|medisave|deposit|discount)\b)[^\d]*\b(?:pay(?:s|able)?|due|share|balance|portion|owed?|owing)\b[^\d]{0,20}?(?:0(?:\.0+)?|nil|none)$/iu;
/** Money that came from anyone, with no row after it for what is left: "Settled by insurer: S$14,640.00", "MediSave: S$...". */
const FROM_OTHERS = /^(?=.*\b(?:insur\w*|medi(?:save|shield)|cashless|guarantee|received|settled|payment\s+by)\b).*(?:\p{Sc}\s?\d|\d\.\d{2}\b)/iu;
/** "If you have already paid, please ignore this." says nothing of this bill. */
const CONDITION = /\b(?:if|once|when|unless|until|should\s+you)\b/iu;
const CASE_ABOVE = /^(?:if|where|when|unless|for|in\s+case|should)\b.*[^.!?]$/iu;
/** The row that says what is left, and its figure; not one of an earlier bill. */
const LEFT = /^(?:(?:the|your|total|net|final|patient)\s+)*(?:(?:remaining|outstanding|unpaid)\s+)?(?:balance|amount|total|outstanding|payable|to\s+pay)(?:\s+(?:due|payable|outstanding|owing|(?:left\s+)?to\s+pay))?(?:\s+(?:by|from)\s+(?:you|patient|the\s+patient))?\s*(?:\(\s*[^()\d]{1,12}\))?\s*[:.]?\s*(?<sum>[-(]?\s*(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)?\s?-?\d[\d,]*(?:\.\d{1,2})?|nil|none|-)/iu;
const PAID_ROW = /^(?:(?:less|total|amount|your)\s*:?\s+)*(?:paid\b|payments?\s+(?:received|made)\b|payment\s*:).*\d/iu;
/** One part of what was paid: "Deposit paid S$300", "Instalment 1 paid S$950". By itself it says that the rest is still owed, so
 * it only ever counts towards a sum printed above it. */
const PART_PAID = /^(?:less\s*:?\s+)?(?:deposit|(?:(?:first|second|third|1st|2nd|3rd)\s+)?(?:instal?ment|part)(?:\s+(?:no\.?\s*)?\d{1,2})?)\s*:?\s+(?:paid\b|(?:payments?\s+)?received\b).*\d/iu;
/** The money a row prints, never a day or a reference: 1 when it prints none that can be told. */
const figure = (s: string) => Number((/\p{Sc}\s?(\d[\d,]*(?:\.\d{1,2})?)/u.exec(s)?.[1] ?? /\b(\d[\d,]*\.\d{2})\b(?!\.\d)/u.exec(s)?.[1] ?? "1").replace(/,/g, ""));
const isOwed = (sum: string) => !/^[-(]/.test(sum) && Number(sum.replace(/[^\d.]/g, "")) > 0;

const lines = (pages: { text: string }[]) => letterSentences(pages.map((p) => p.text.replace(/\b(bill|invoice)[^\S\n]+(no|ref)\.[^\S\n]*(?=[A-Z0-9])/gi, "$1 $2 ").replace(/\t|\||[^\S\n]{3,}/g, "\n").replace(/\s*\n[^\S\n]*(?=(?:nil|none)[^\S\n]*(?:\n|$))/gi, " ")).join("\n\n"));
/** Whether the bill says that nothing is left to pay, or that it is not one to pay. Pure. */
export function billSettled(pages: { text: string }[]): boolean {
  const said = lines(pages);
  if (said.some((s) => PAID_STAMP.test(s) || OWN_ZERO.test(s) || ((STOP.test(s) || WITH_INSURER.test(s)) && !CONDITION.test(s)))) return true;
  // The money rows in their order: a sum that the rows under it say was paid, by one of them or by all together, is not left to
  // pay. One paid in part still is, whatever the bill calls the rest ("You pay: S$300.00").
  const paid = said.map((s) => (PAID_ROW.test(s) || PART_PAID.test(s) || FROM_OTHERS.test(s)) && !ASKS.some((re) => re.test(s)) ? figure(s) : 0);
  const left = said.flatMap((s, i) => { const sum = LEFT.exec(s)?.groups?.sum; return sum ? [{ sum, i }] : []; });
  if (left.some((x) => !isOwed(x.sum))) return true;
  const stands = left.filter((x) => {
    const owed = Number(x.sum.replace(/[^\d.]/g, "")), under = paid.flatMap((p, j) => (j > x.i && p > 0 ? [{ p, whole: /^\W*total\b/i.test(said[j]) }] : []));
    return !under.some((u) => u.p === owed) && Math.round(under.reduce((t, u) => t + (u.whole ? 0 : u.p * 100), 0)) !== Math.round(owed * 100);
  });
  return paid.some((p, i) => p > 0 && (left.length > 0 || !PART_PAID.test(said[i]))) && !stands.length;
}

/** The one day still ahead that the bill asks to be paid by, or null: two different days are not chosen between. Pure. */
export function billAskOf(pages: { text: string }[], today: number): { day: number; before: boolean } | null {
  const said = lines(pages);
  if (billSettled(pages) || said.some((s) => DAY_MOVED.test(s))) return null;
  const baby = said.some((s) => BABY.test(s));
  const asks = said.flatMap((s, i) => {
    const m = ASKS.map((re) => re.exec(s)).find(Boolean);
    if (!m || CASE_ABOVE.test(said[i - 1] ?? "") || (m.groups?.plain && baby)) return [];
    const day = dayOf(m.slice(1).find((x) => x && x !== m.groups?.before && x !== m.groups?.plain));
    return day == null ? [] : [{ day, before: /^before/i.test(m.groups?.before ?? "") }];
  });
  if (!asks.length || asks.some((a) => a.day !== asks[0].day)) return null;
  const ask = { day: asks[0].day, before: asks.some((a) => a.before) };
  return ask.day >= today + (ask.before ? 1 : 0) ? ask : null;
}

const NUMBER = /\b(?:bill|invoice)(?:\s*(?:number|no\.?|ref(?:erence)?|#))?\s*[:.#]?\s*((?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{2,19})(?![\d.,]|\s+[A-Z][a-z]+\s+\d{4})\b/iu;
/** The bill's own number, as printed. Pure. */
export const billNumber = (pages: { text: string }[]) => lines(pages).map((s) => NUMBER.exec(s)?.[1]).find((x) => x && dayOf(x) == null && !/^(?:19|20)\d{2}$/.test(x)) ?? null;
/** "A hospital bill (88120) asks for payment by 9 Jan 2027." Pure. */
export const billAskLine = (pages: { text: string }[], ask: { day: number; before: boolean }) => {
  const top = lines(pages).slice(0, 6).join(" "), kind = /\bhospital\b/i.test(top) ? "hospital" : /\bclinic\b/i.test(top) ? "clinic" : "medical", number = billNumber(pages);
  return `A ${kind} bill${number ? ` (${number})` : ""} asks for payment ${ask.before ? "before" : "by"} ${dayText(ask.day)}.`;
};
const PATIENT = /^(?:name\s+of\s+patient|patient(?:['’]s)?(?:\s+name)?)\s*[:.]?\s+(?<name>\p{L}[\p{L}\s.'’,/-]+)$/iu;
/** Another person's bill: its patient's name shares no word with this one's. */
const anotherPatient = (pages: { text: string }[], name: string) => {
  const mine = nameWords(name), printed = lines(pages).flatMap((s) => PATIENT.exec(s)?.groups?.name ?? []).map(nameWords);
  return printed.length > 0 && !printed.some((p) => p.some((w) => mine.includes(w)));
};

/** The person's bills that ask to be paid by a day still ahead, until another paper with that bill's number says it is paid. */
export async function billAsksFor(accountId: string, person: { id: string; name: string }, today: number): Promise<string[]> {
  const bills = await noticesAbout(accountId, person.id, ["medical_bill"], "\\m(bill|invoice|pay|payment|due)\\M", 40);
  const asking = bills.filter((d) => !anotherPatient(d.pages, person.name)).flatMap((d) => { const ask = billAskOf(d.pages, today); return ask ? [{ d, ask, number: billNumber(d.pages) }] : []; });
  if (!asking.length) return [];
  const papers = [...bills, ...(await noticesAbout(accountId, person.id, ["claim_receipt", "premium_receipt", "claim_decision", "insurer_letter", "other"], "\\m(bill|invoice)\\M", 40))];
  const out = new Set<string>();
  for (const { d, ask, number } of asking) {
    if (number && papers.some((o) => o.id !== d.id && billNumber(o.pages) === number && billSettled(o.pages))) continue;
    out.add(billAskLine(d.pages, ask));
  }
  return [...out];
}
